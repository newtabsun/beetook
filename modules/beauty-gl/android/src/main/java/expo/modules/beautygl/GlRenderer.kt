package expo.modules.beautygl

import android.graphics.Bitmap
import android.graphics.Matrix
import android.graphics.SurfaceTexture
import android.opengl.EGL14
import android.opengl.EGLExt
import android.opengl.EGLSurface
import android.opengl.GLES11Ext
import android.opengl.GLES20
import android.os.Handler
import android.os.HandlerThread
import android.util.Log
import android.view.Surface
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * Zero-copy pipeline on ONE GL thread: camera → SurfaceTexture(OES) → BeautyProgram → TextureView EGL surface
 * (+ MediaCodec input surface while recording, + FBO readback only for a photo).
 * Frame time is measured every frame; when the moving average exceeds ~30 ms the shader drops to 8 taps
 * (same rule on every phone, beauty stays on).
 */
class GlRenderer(private val listener: Listener) {
  interface Listener {
    fun onInputReady(surface: Surface)
    fun onFirstFrame()
    fun onRecordStart()
    fun onError(message: String)
  }

  private val thread = HandlerThread("beauty-gl").also { it.start() }
  private val h = Handler(thread.looper)
  private var egl: Egl? = null
  private var win: EGLSurface = EGL14.EGL_NO_SURFACE
  private var program: BeautyProgram? = null
  private var oes = 0
  private var st: SurfaceTexture? = null
  private var input: Surface? = null
  private val m = FloatArray(16)
  private val stm = FloatArray(16)
  private val orient = FloatArray(16)
  private var vw = 1; private var vh = 1
  private var cw = 720; private var ch = 1280
  private var px = 1f / 1280; private var py = 1f / 720
  private var tsOffset = 0L
  @Volatile private var smooth = 0f
  @Volatile private var white = 0f
  private var quality = 1f
  private var ema = 16f
  private var fastFrames = 0
  private var first = true
  private var encoder: Encoder? = null
  private var encSurface: EGLSurface = EGL14.EGL_NO_SURFACE
  private var encStarted = false
  private var photo: ((Bitmap?) -> Unit)? = null

  /** [contentW]x[contentH] = upright size after the SurfaceTexture transform; [tsOffsetNs] maps camera time → CLOCK_MONOTONIC. */
  fun start(window: SurfaceTexture, viewW: Int, viewH: Int, streamW: Int, streamH: Int, contentW: Int, contentH: Int, tsOffsetNs: Long, orient: FloatArray) {
    System.arraycopy(orient, 0, this.orient, 0, 16)
    h.post {
      try {
        vw = maxOf(1, viewW); vh = maxOf(1, viewH)
        cw = contentW; ch = contentH
        px = 1f / streamW; py = 1f / streamH
        tsOffset = tsOffsetNs
        val e = Egl(); egl = e
        win = e.window(window)
        e.makeCurrent(win)
        program = BeautyProgram()
        val t = IntArray(1)
        GLES20.glGenTextures(1, t, 0)
        oes = t[0]
        GLES20.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, oes)
        GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_LINEAR)
        GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES20.GL_TEXTURE_MAG_FILTER, GLES20.GL_LINEAR)
        GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES20.GL_TEXTURE_WRAP_S, GLES20.GL_CLAMP_TO_EDGE)
        GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES20.GL_TEXTURE_WRAP_T, GLES20.GL_CLAMP_TO_EDGE)
        val s = SurfaceTexture(oes)
        s.setDefaultBufferSize(streamW, streamH)
        s.setOnFrameAvailableListener({ draw() }, h)
        st = s
        val surface = Surface(s)
        input = surface
        listener.onInputReady(surface)
      } catch (t: Throwable) {
        listener.onError("GL init: ${t.message}")
      }
    }
  }

  fun setViewSize(w: Int, h2: Int) { h.post { vw = maxOf(1, w); vh = maxOf(1, h2) } }

  fun levels(sm: Float, wh: Float) { smooth = sm.coerceIn(0f, 1f); white = wh.coerceIn(0f, 1f) }

  fun capture(cb: (Bitmap?) -> Unit) { h.post { photo = cb } }

  fun startRecording(enc: Encoder) {
    h.post {
      try {
        val e = egl ?: throw IllegalStateException("GL not ready")
        encSurface = e.window(enc.surface)
        encoder = enc; encStarted = false
      } catch (t: Throwable) { listener.onError("Recorder surface: ${t.message}") }
    }
  }

  /** Detaches the encoder surface on the GL thread, then returns. */
  fun stopRecording() = runBlocking {
    encoder = null
    egl?.destroy(encSurface)
    encSurface = EGL14.EGL_NO_SURFACE
  }

  private fun draw() {
    val e = egl ?: return
    val s = st ?: return
    val p = program ?: return
    try {
      e.makeCurrent(win)
      s.updateTexImage()
      s.getTransformMatrix(stm)
      android.opengl.Matrix.multiplyMM(m, 0, stm, 0, orient, 0)
      val t0 = System.nanoTime()
      val sm = smooth; val wh = white
      val va = vw.toFloat() / vh; val ca = cw.toFloat() / ch
      val sx = if (ca > va) ca / va else 1f
      val sy = if (ca > va) 1f else va / ca
      p.draw(oes, m, sx, sy, vw, vh, px, py, sm, wh, quality)
      e.swap(win)
      adapt((System.nanoTime() - t0) / 1_000_000f)

      if (encoder != null && encSurface != EGL14.EGL_NO_SURFACE) {
        e.makeCurrent(encSurface)
        p.draw(oes, m, 1f, 1f, cw and 1.inv(), ch and 1.inv(), px, py, sm, wh, quality)
        EGLExt.eglPresentationTimeANDROID(e.display, encSurface, s.timestamp + tsOffset)
        e.swap(encSurface)
        if (!encStarted) { encStarted = true; listener.onRecordStart() }
        e.makeCurrent(win)
      }
      photo?.let { cb -> photo = null; cb(readback(p, sm, wh)) }
      if (first) { first = false; listener.onFirstFrame() }
    } catch (t: Throwable) {
      listener.onError("Render: ${t.message}")
    }
  }

  /** Same rule for every phone: slow average → 8 taps; sustained fast frames → 16 taps again. */
  private fun adapt(ms: Float) {
    ema = ema * 0.9f + ms * 0.1f
    if (quality > 0.5f && ema > 30f) { quality = 0f; Log.i(TAG, "frame ${"%.1f".format(ema)}ms → 8 taps") }
    else if (quality < 0.5f) {
      fastFrames = if (ema < 16f) fastFrames + 1 else 0
      if (fastFrames > 90) { quality = 1f; fastFrames = 0 }
    }
  }

  private fun readback(p: BeautyProgram, sm: Float, wh: Float): Bitmap? = try {
    val w = cw; val hh = ch
    val fb = IntArray(1); val tx = IntArray(1)
    GLES20.glGenTextures(1, tx, 0)
    GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, tx[0])
    GLES20.glTexImage2D(GLES20.GL_TEXTURE_2D, 0, GLES20.GL_RGBA, w, hh, 0, GLES20.GL_RGBA, GLES20.GL_UNSIGNED_BYTE, null)
    GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_LINEAR)
    GLES20.glGenFramebuffers(1, fb, 0)
    GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, fb[0])
    GLES20.glFramebufferTexture2D(GLES20.GL_FRAMEBUFFER, GLES20.GL_COLOR_ATTACHMENT0, GLES20.GL_TEXTURE_2D, tx[0], 0)
    p.draw(oes, m, 1f, 1f, w, hh, px, py, sm, wh, 1f)
    val buf = ByteBuffer.allocateDirect(w * hh * 4).order(ByteOrder.nativeOrder())
    GLES20.glReadPixels(0, 0, w, hh, GLES20.GL_RGBA, GLES20.GL_UNSIGNED_BYTE, buf)
    GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, 0)
    GLES20.glDeleteFramebuffers(1, fb, 0)
    GLES20.glDeleteTextures(1, tx, 0)
    val raw = Bitmap.createBitmap(w, hh, Bitmap.Config.ARGB_8888)
    buf.rewind()
    raw.copyPixelsFromBuffer(buf)
    val upright = Bitmap.createBitmap(raw, 0, 0, w, hh, Matrix().apply { preScale(1f, -1f) }, false)
    raw.recycle()
    upright
  } catch (t: Throwable) { Log.w(TAG, "photo readback", t); null }

  /** Releases every GL/SurfaceTexture resource on the GL thread and stops it (blocking, ≤1.5 s). */
  fun release() {
    runBlocking {
      try {
        encoder = null
        egl?.destroy(encSurface); encSurface = EGL14.EGL_NO_SURFACE
        st?.setOnFrameAvailableListener(null)
        st?.release(); input?.release()
        program?.release()
        if (oes != 0) GLES20.glDeleteTextures(1, intArrayOf(oes), 0)
        egl?.destroy(win); win = EGL14.EGL_NO_SURFACE
        egl?.release()
      } catch (t: Throwable) { Log.w(TAG, "release", t) }
      st = null; input = null; program = null; egl = null; oes = 0
    }
    thread.quitSafely()
  }

  private fun runBlocking(block: () -> Unit) {
    val latch = CountDownLatch(1)
    if (!h.post { try { block() } finally { latch.countDown() } }) return
    latch.await(1500, TimeUnit.MILLISECONDS)
  }

  companion object { const val TAG = "BeautyGl" }
}
