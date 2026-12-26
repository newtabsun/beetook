package expo.modules.alphavideo

import android.content.Context
import android.graphics.SurfaceTexture
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.opengl.EGL14
import android.opengl.EGLConfig
import android.opengl.EGLContext
import android.opengl.EGLDisplay
import android.opengl.EGLSurface
import android.opengl.GLES11Ext
import android.opengl.GLES20
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import android.util.Log
import android.view.Surface
import android.view.TextureView
import android.view.ViewGroup
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import java.nio.ByteBuffer
import java.nio.ByteOrder

/**
 * Plays one gift video once. The file is an ordinary H.264 video of 1088x1280: the picture (colours weighted by opacity) in the
 * left 720 columns, its transparency at half size at the top right. The phone's video chip decodes it, a small shader puts both
 * together on a see-through TextureView. No audio focus is taken, so the voices of a live go on.
 */
class AlphaVideoView(context: Context, appContext: AppContext) : ExpoView(context, appContext), TextureView.SurfaceTextureListener {
  private val onStart by EventDispatcher()
  private val onNearEnd by EventDispatcher()
  private val onEnd by EventDispatcher()
  private val onFail by EventDispatcher()

  private val main = Handler(Looper.getMainLooper())
  private val screen = TextureView(context).apply { isOpaque = false }
  private var path: String? = null
  private var volume = 0f
  private var player: MediaPlayer? = null
  private var painter: Painter? = null
  private var over = false

  init {
    screen.surfaceTextureListener = this
    addView(screen, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
  }

  // Fabric does not lay out native children: size the picture ourselves.
  override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
    super.onSizeChanged(w, h, oldw, oldh)
    screen.measure(MeasureSpec.makeMeasureSpec(w, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(h, MeasureSpec.EXACTLY))
    screen.layout(0, 0, w, h)
  }

  fun setPath(v: String) { if (path == null) { path = v.removePrefix("file://"); begin() } }
  fun setVolume(v: Float) { volume = v; try { player?.setVolume(v, v) } catch (_: Throwable) { } }

  override fun onSurfaceTextureAvailable(st: SurfaceTexture, w: Int, h: Int) = begin()
  override fun onSurfaceTextureSizeChanged(st: SurfaceTexture, w: Int, h: Int) { painter?.resize(w, h) }
  override fun onSurfaceTextureUpdated(st: SurfaceTexture) {}
  // The painter still draws on its own thread: it lets go of the surface itself after its last picture.
  override fun onSurfaceTextureDestroyed(st: SurfaceTexture): Boolean { val p = painter; close(); if (p == null) return true; p.after { st.release() }; return false }

  override fun onDetachedFromWindow() { close(); super.onDetachedFromWindow() }

  private fun fail(why: String) = main.post { if (!over) { close(); onFail(mapOf("message" to why)) } }

  /** Tells the page shortly before the end, by the player's own clock, so a phone that stutters never loses the end of a gift. */
  private fun watch() {
    if (over) return
    val left = try { player?.let { it.duration - it.currentPosition } ?: return } catch (_: Throwable) { return }
    if (left <= 580) { Log.i("AlphaVideo", "near the end, $left ms left"); onNearEnd(mapOf<String, Any>()) } else main.postDelayed({ watch() }, minOf(100L, left - 580L).coerceAtLeast(10L))
  }

  private fun begin() {
    val file = path ?: return
    val st = screen.surfaceTexture ?: return
    if (over || painter != null) return
    painter = Painter(st, screen.width, screen.height, { fail(it) }, { main.post { if (!over) { Log.i("AlphaVideo", "first picture"); onStart(mapOf<String, Any>()); watch() } } }) { input ->
      main.post {
        if (over) { input.release(); return@post }
        try {
          player = MediaPlayer().apply {
            setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MOVIE).build())
            setDataSource(file); setSurface(input); setVolume(this@AlphaVideoView.volume, this@AlphaVideoView.volume)
            setOnPreparedListener { it.start() }
            setOnCompletionListener { main.post { if (!over) { close(); onEnd(mapOf<String, Any>()) } } }
            setOnErrorListener { _, what, extra -> fail("player $what/$extra"); true }
            prepareAsync()
          }
        } catch (t: Throwable) { fail("player: ${t.message}") } finally { input.release() }
      }
    }
  }

  fun close() {
    if (over) return
    over = true
    val p = player; player = null
    try { p?.setSurface(null) } catch (_: Throwable) { }
    try { p?.release() } catch (_: Throwable) { }
    painter?.close(); painter = null
  }
}

/** Owns the drawing thread: decoded frames come in through a SurfaceTexture, each one is drawn once onto the see-through view. */
private class Painter(
  private val target: SurfaceTexture, @Volatile private var w: Int, @Volatile private var h: Int,
  private val fail: (String) -> Unit, private val first: () -> Unit, private val ready: (Surface) -> Unit,
) : SurfaceTexture.OnFrameAvailableListener {
  private val thread = HandlerThread("gift-video").apply { start() }
  private val handler = Handler(thread.looper)
  private var display: EGLDisplay = EGL14.EGL_NO_DISPLAY
  private var context: EGLContext = EGL14.EGL_NO_CONTEXT
  private var surface: EGLSurface = EGL14.EGL_NO_SURFACE
  private var window: Surface? = null
  private var input: SurfaceTexture? = null
  private var prog = 0
  private var tex = 0
  private var shown = false
  @Volatile private var closed = false
  private val st = FloatArray(16)
  private val quad = ByteBuffer.allocateDirect(32).order(ByteOrder.nativeOrder()).asFloatBuffer().apply { put(floatArrayOf(0f, 0f, 1f, 0f, 0f, 1f, 1f, 1f)); position(0) }

  init { handler.post { try { open() } catch (t: Throwable) { fail("open: ${t.message}") } } }

  private fun open() {
    display = EGL14.eglGetDisplay(EGL14.EGL_DEFAULT_DISPLAY); val v = IntArray(2)
    check(EGL14.eglInitialize(display, v, 0, v, 1)) { "eglInitialize" }
    val attrs = intArrayOf(EGL14.EGL_RED_SIZE, 8, EGL14.EGL_GREEN_SIZE, 8, EGL14.EGL_BLUE_SIZE, 8, EGL14.EGL_ALPHA_SIZE, 8,
      EGL14.EGL_RENDERABLE_TYPE, EGL14.EGL_OPENGL_ES2_BIT, EGL14.EGL_SURFACE_TYPE, EGL14.EGL_WINDOW_BIT, EGL14.EGL_NONE)
    val cfg = arrayOfNulls<EGLConfig>(1); val n = IntArray(1)
    check(EGL14.eglChooseConfig(display, attrs, 0, cfg, 0, 1, n, 0) && n[0] > 0) { "eglChooseConfig" }
    context = EGL14.eglCreateContext(display, cfg[0], EGL14.EGL_NO_CONTEXT, intArrayOf(EGL14.EGL_CONTEXT_CLIENT_VERSION, 2, EGL14.EGL_NONE), 0)
    check(context != EGL14.EGL_NO_CONTEXT) { "eglCreateContext" }
    window = Surface(target); surface = EGL14.eglCreateWindowSurface(display, cfg[0], window, intArrayOf(EGL14.EGL_NONE), 0)
    check(surface != EGL14.EGL_NO_SURFACE && EGL14.eglMakeCurrent(display, surface, surface, context)) { "eglMakeCurrent" }
    prog = GLES20.glCreateProgram()
    for ((type, src) in listOf(GLES20.GL_VERTEX_SHADER to VS, GLES20.GL_FRAGMENT_SHADER to FS)) {
      val s = GLES20.glCreateShader(type); GLES20.glShaderSource(s, src); GLES20.glCompileShader(s); GLES20.glAttachShader(prog, s)
    }
    GLES20.glLinkProgram(prog); val ok = IntArray(1); GLES20.glGetProgramiv(prog, GLES20.GL_LINK_STATUS, ok, 0)
    check(ok[0] == GLES20.GL_TRUE) { "shader ${GLES20.glGetProgramInfoLog(prog)}" }
    val t = IntArray(1); GLES20.glGenTextures(1, t, 0); tex = t[0]
    GLES20.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, tex)
    for (f in intArrayOf(GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_TEXTURE_MAG_FILTER)) GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, f, GLES20.GL_LINEAR)
    for (f in intArrayOf(GLES20.GL_TEXTURE_WRAP_S, GLES20.GL_TEXTURE_WRAP_T)) GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, f, GLES20.GL_CLAMP_TO_EDGE)
    GLES20.glClearColor(0f, 0f, 0f, 0f); GLES20.glClear(GLES20.GL_COLOR_BUFFER_BIT); EGL14.eglSwapBuffers(display, surface)
    val i = SurfaceTexture(tex); i.setOnFrameAvailableListener(this, handler); input = i
    ready(Surface(i))
  }

  override fun onFrameAvailable(s: SurfaceTexture) {
    if (closed) return
    try {
      s.updateTexImage(); s.getTransformMatrix(st)
      GLES20.glViewport(0, 0, w, h); GLES20.glClear(GLES20.GL_COLOR_BUFFER_BIT); GLES20.glUseProgram(prog)
      GLES20.glUniformMatrix4fv(GLES20.glGetUniformLocation(prog, "uST"), 1, false, st, 0)
      val a = GLES20.glGetAttribLocation(prog, "p"); GLES20.glEnableVertexAttribArray(a); GLES20.glVertexAttribPointer(a, 2, GLES20.GL_FLOAT, false, 0, quad)
      GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, 0, 4)
      EGL14.eglSwapBuffers(display, surface)
      if (!shown) { shown = true; first() }
    } catch (t: Throwable) { fail("draw: ${t.message}") }
  }

  fun resize(nw: Int, nh: Int) { w = nw; h = nh }
  fun after(f: () -> Unit) { if (!Handler(thread.looper).post(f)) f() }

  fun close() {
    closed = true
    handler.post {
      try { input?.setOnFrameAvailableListener(null); input?.release() } catch (_: Throwable) { }
      if (display != EGL14.EGL_NO_DISPLAY) {
        EGL14.eglMakeCurrent(display, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_CONTEXT)
        if (surface != EGL14.EGL_NO_SURFACE) EGL14.eglDestroySurface(display, surface)
        if (context != EGL14.EGL_NO_CONTEXT) EGL14.eglDestroyContext(display, context)
        EGL14.eglReleaseThread()
      }
      window?.release()
      handler.postDelayed({ thread.quitSafely() }, 300)
    }
  }

  private companion object {
    // y grows upwards here; the transparency is the upper half of the right part.
    const val VS = """
      attribute vec2 p; uniform mat4 uST; varying vec2 vC; varying vec2 vA;
      void main() {
        gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
        vC = (uST * vec4((0.5 + p.x * 719.0) / 1088.0, p.y, 0.0, 1.0)).xy;
        vA = (uST * vec4((728.5 + p.x * 359.0) / 1088.0, 0.5 + (0.5 + p.y * 639.0) / 1280.0, 0.0, 1.0)).xy;
      }"""
    const val FS = """
      #extension GL_OES_EGL_image_external : require
      precision mediump float; uniform samplerExternalOES t; varying highp vec2 vC; varying highp vec2 vA;
      void main() {
        float a = clamp((texture2D(t, vA).r - 0.02) / 0.96, 0.0, 1.0);
        gl_FragColor = vec4(min(texture2D(t, vC).rgb, vec3(a)), a);
      }"""
  }
}
