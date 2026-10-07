package expo.modules.beautycamera

import android.graphics.Bitmap
import android.graphics.Matrix
import android.graphics.SurfaceTexture
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaFormat
import android.media.MediaMuxer
import android.media.MediaRecorder
import android.net.Uri
import android.opengl.EGL14
import android.opengl.EGLConfig
import android.opengl.EGLExt
import android.opengl.EGLSurface
import android.opengl.GLES11Ext
import android.opengl.GLES20
import android.opengl.GLSurfaceView
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.FloatBuffer
import javax.microedition.khronos.egl.EGL10
import javax.microedition.khronos.egl.EGLDisplay
import javax.microedition.khronos.opengles.GL10

/** EGL config with EGL_RECORDABLE_ANDROID so the same context can draw into a MediaCodec surface. */
class RecordableConfigChooser : GLSurfaceView.EGLConfigChooser {
  override fun chooseConfig(egl: EGL10, display: EGLDisplay): javax.microedition.khronos.egl.EGLConfig {
    val base = intArrayOf(EGL10.EGL_RED_SIZE, 8, EGL10.EGL_GREEN_SIZE, 8, EGL10.EGL_BLUE_SIZE, 8, EGL10.EGL_ALPHA_SIZE, 8,
      EGL10.EGL_RENDERABLE_TYPE, 4)
    for (attrs in listOf(base + intArrayOf(0x3142, 1, EGL10.EGL_NONE), base + intArrayOf(EGL10.EGL_NONE))) {
      val out = arrayOfNulls<javax.microedition.khronos.egl.EGLConfig>(1); val n = IntArray(1)
      if (egl.eglChooseConfig(display, attrs, out, 1, n) && n[0] > 0) return out[0]!!
    }
    throw IllegalStateException("No EGL config")
  }
}

class BeautyRenderer(private val view: BeautyCameraView, lowEnd: Boolean) : GLSurfaceView.Renderer {
  var target: GLSurfaceView? = null
  @Volatile var beauty = 0f
  @Volatile var rotation = 0
  @Volatile var mirror = false
  @Volatile private var firstFrame = false
  @Volatile private var bufW = 1920
  @Volatile private var bufH = 1080
  @Volatile private var grade = floatArrayOf(0f, 1f, 1f, 1f, 1f, 1f, 0f) // brightness, contrast, saturation, r, g, b, warmth
  @Volatile private var skinFx = floatArrayOf(0f, 0f, 0f) // skinWarm, skinLift, clarity (filter, shader-side)
  private val taps = if (lowEnd || Runtime.getRuntime().availableProcessors() < 6) 1 else 2
  private var prog = 0; private var tex = 0
  private var st: SurfaceTexture? = null
  private val stMatrix = FloatArray(16)
  private var viewW = 1; private var viewH = 1
  private val quad: FloatBuffer = ByteBuffer.allocateDirect(32).order(ByteOrder.nativeOrder()).asFloatBuffer()
    .apply { put(floatArrayOf(-1f, -1f, 1f, -1f, -1f, 1f, 1f, 1f)); position(0) }
  @Volatile private var photoCb: ((Bitmap?) -> Unit)? = null
  private var rec: Recorder? = null

  fun setBuffer(w: Int, h: Int) { bufW = w; bufH = h }
  fun setGrade(m: Map<String, Any?>?) {
    fun f(k: String, d: Float) = (m?.get(k) as? Number)?.toFloat() ?: d
    grade = floatArrayOf(f("brightness", 0f), f("contrast", 1f), f("saturation", 1f), f("r", 1f), f("g", 1f), f("b", 1f), f("warmth", 0f))
    skinFx = floatArrayOf(f("skinWarm", 0f), f("skinLift", 0f), f("clarity", 0f))
  }
  fun requestPhoto(cb: (Bitmap?) -> Unit) { photoCb = cb }

  override fun onSurfaceCreated(gl: GL10?, config: javax.microedition.khronos.egl.EGLConfig?) {
    try {
      prog = link(VS, fs(taps))
      val t = IntArray(1); GLES20.glGenTextures(1, t, 0); tex = t[0]
      GLES20.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, tex)
      GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_LINEAR)
      GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES20.GL_TEXTURE_MAG_FILTER, GLES20.GL_LINEAR)
      GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES20.GL_TEXTURE_WRAP_S, GLES20.GL_CLAMP_TO_EDGE)
      GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES20.GL_TEXTURE_WRAP_T, GLES20.GL_CLAMP_TO_EDGE)
      st?.release()
      val s = SurfaceTexture(tex)
      s.setOnFrameAvailableListener { target?.requestRender() }
      st = s
      view.onGlReady(s)
    } catch (t: Throwable) { view.fail("Shader setup failed: ${t.message}") }
  }

  override fun onSurfaceChanged(gl: GL10?, w: Int, h: Int) { viewW = w; viewH = h }

  @Volatile var crop: android.graphics.Rect? = null
  private var lastDiag = ""

  /** Displayed content size = buffer rotated by rotationDegrees (90/270 swap w↔h).
   *  T29 root cause: T28 returned landscape for rotation 90 (the normal back-camera value) → only ~25% of the
   *  width was sampled (≈4x zoom on the face) and the aspect was wrong. Verified by scripts/camera-transform-sim.mjs. */
  private fun content(): Pair<Int, Int> = if (rotation % 180 != 0) bufH to bufW else bufW to bufH

  private fun draw(w: Int, h: Int) {
    val (cw, ch) = content()
    val ca = cw.toFloat() / ch; val va = w.toFloat() / h
    // Minimal aspect-fill (centre-crop) of the full sensor FOV; no extra zoom.
    val sx = if (ca > va) va / ca else 1f; val sy = if (ca > va) 1f else ca / va
    if (w == viewW && h == viewH) {
      val d = "rot=$rotation buf=${bufW}x$bufH view=${w}x$h crop=${crop?.flattenToString() ?: "-"} mirror=$mirror scale=${"%.2f".format(sx)}x${"%.2f".format(sy)}"
      if (d != lastDiag) { lastDiag = d; view.diag(d) }
    }
    GLES20.glViewport(0, 0, w, h)
    GLES20.glUseProgram(prog)
    GLES20.glActiveTexture(GLES20.GL_TEXTURE0)
    GLES20.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, tex)
    GLES20.glUniform1i(GLES20.glGetUniformLocation(prog, "uTex"), 0)
    GLES20.glUniformMatrix4fv(GLES20.glGetUniformLocation(prog, "uST"), 1, false, stMatrix, 0)
    GLES20.glUniform4f(GLES20.glGetUniformLocation(prog, "uXf"), sx, sy, rotation.toFloat(), if (mirror) -1f else 1f)
    // Blur radius in texels of the camera buffer; downscaled sampling keeps it cheap.
    val k = maxOf(1f, minOf(bufW, bufH) / 1080f)
    GLES20.glUniform2f(GLES20.glGetUniformLocation(prog, "uPx"), k / bufW, k / bufH)
    GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uBeauty"), beauty)
    val fx = skinFx
    GLES20.glUniform3f(GLES20.glGetUniformLocation(prog, "uFx"), fx[0], fx[1], fx[2])
    val g = grade
    GLES20.glUniform3f(GLES20.glGetUniformLocation(prog, "uBCS"), g[0], g[1], g[2])
    GLES20.glUniform4f(GLES20.glGetUniformLocation(prog, "uTint"), g[3], g[4], g[5], g[6])
    val a = GLES20.glGetAttribLocation(prog, "aPos")
    GLES20.glEnableVertexAttribArray(a)
    GLES20.glVertexAttribPointer(a, 2, GLES20.GL_FLOAT, false, 8, quad)
    GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, 0, 4)
    GLES20.glDisableVertexAttribArray(a)
  }

  override fun onDrawFrame(gl: GL10?) {
    val s = st ?: return
    try {
      s.updateTexImage(); s.getTransformMatrix(stMatrix)
      GLES20.glClearColor(0f, 0f, 0f, 1f); GLES20.glClear(GLES20.GL_COLOR_BUFFER_BIT)
      rec?.let { r ->
        if (!r.frame(s.timestamp) { w, h -> draw(w, h) }) rec = null
      }
      draw(viewW, viewH)
      if (!firstFrame) { firstFrame = true; view.frameShown() }
      photoCb?.let { cb -> photoCb = null; cb(readPhoto()) }
    } catch (t: Throwable) {
      view.fail("Render failed: ${t.message}")
    }
  }

  /** Renders one full-resolution frame offscreen and reads it back (filtered + beauty). */
  private fun readPhoto(): Bitmap? = try {
    val (cw, ch) = content()
    val scale = minOf(1f, 4096f / maxOf(cw, ch))
    val w = (cw * scale).toInt(); val h = (ch * scale).toInt()
    val fb = IntArray(1); val rt = IntArray(1)
    GLES20.glGenFramebuffers(1, fb, 0); GLES20.glGenTextures(1, rt, 0)
    GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, rt[0])
    GLES20.glTexImage2D(GLES20.GL_TEXTURE_2D, 0, GLES20.GL_RGBA, w, h, 0, GLES20.GL_RGBA, GLES20.GL_UNSIGNED_BYTE, null)
    GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, fb[0])
    GLES20.glFramebufferTexture2D(GLES20.GL_FRAMEBUFFER, GLES20.GL_COLOR_ATTACHMENT0, GLES20.GL_TEXTURE_2D, rt[0], 0)
    draw(w, h)
    val buf = ByteBuffer.allocateDirect(w * h * 4).order(ByteOrder.nativeOrder())
    GLES20.glReadPixels(0, 0, w, h, GLES20.GL_RGBA, GLES20.GL_UNSIGNED_BYTE, buf)
    GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, 0)
    GLES20.glDeleteFramebuffers(1, fb, 0); GLES20.glDeleteTextures(1, rt, 0)
    val raw = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888).apply { copyPixelsFromBuffer(buf) }
    Bitmap.createBitmap(raw, 0, 0, w, h, Matrix().apply { preScale(1f, -1f) }, false).also { raw.recycle() }
  } catch (_: Throwable) { null }

  fun startRecording(file: File, mute: Boolean, maxMs: Long, done: (String?, String?) -> Unit) {
    if (rec != null) return done(null, "Already recording")
    try {
      val (cw, ch) = content()
      val scale = minOf(1f, 1080f / minOf(cw, ch))
      rec = Recorder(file, (cw * scale).toInt() and 1.inv(), (ch * scale).toInt() and 1.inv(), mute, maxMs, done)
    } catch (t: Throwable) { done(null, t.message ?: "Encoder failed") }
  }

  fun stopRecording() { target?.queueEvent { rec?.stop(); rec = null } }

  /** Video: GL → MediaCodec input surface. Audio: AudioRecord → AAC. Both muxed on one clock (System.nanoTime). */
  private class Recorder(private val file: File, val w: Int, val h: Int, mute: Boolean, private val maxMs: Long,
                         private val done: (String?, String?) -> Unit) {
    private val venc = MediaCodec.createEncoderByType("video/avc")
    private val muxer = MediaMuxer(file.path, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
    private val eglDisplay = EGL14.eglGetCurrentDisplay()
    private val eglSurface: EGLSurface
    private var vTrack = -1; private var aTrack = -1
    @Volatile private var started = false
    private val lock = Object()
    private val audio: AudioThread?
    private var t0 = -1L
    private var stopped = false
    private val pending = ArrayList<Triple<Boolean, ByteBuffer, MediaCodec.BufferInfo>>()

    init {
      val fmt = MediaFormat.createVideoFormat("video/avc", w, h).apply {
        setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface)
        setInteger(MediaFormat.KEY_BIT_RATE, 8_000_000); setInteger(MediaFormat.KEY_FRAME_RATE, 30)
        setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 1)
      }
      venc.configure(fmt, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
      val input = venc.createInputSurface()
      venc.start()
      val cfgs = arrayOfNulls<EGLConfig>(1); val n = IntArray(1)
      EGL14.eglChooseConfig(eglDisplay, intArrayOf(EGL14.EGL_RED_SIZE, 8, EGL14.EGL_GREEN_SIZE, 8, EGL14.EGL_BLUE_SIZE, 8,
        EGL14.EGL_RENDERABLE_TYPE, EGL14.EGL_OPENGL_ES2_BIT, EGLExt.EGL_RECORDABLE_ANDROID, 1, EGL14.EGL_NONE), 0, cfgs, 0, 1, n, 0)
      eglSurface = EGL14.eglCreateWindowSurface(eglDisplay, cfgs[0], input, intArrayOf(EGL14.EGL_NONE), 0)
      if (eglSurface == EGL14.EGL_NO_SURFACE) throw IllegalStateException("Encoder surface failed")
      audio = if (mute) null else AudioThread(this).also { it.start() }
    }

    fun frame(tsNs: Long, render: (Int, Int) -> Unit): Boolean {
      if (stopped) return false
      val now = System.nanoTime()
      if (t0 < 0) t0 = now
      if ((now - t0) / 1_000_000 >= maxMs) { stop(); return false }
      val ctx = EGL14.eglGetCurrentContext()
      val draw = EGL14.eglGetCurrentSurface(EGL14.EGL_DRAW); val read = EGL14.eglGetCurrentSurface(EGL14.EGL_READ)
      EGL14.eglMakeCurrent(eglDisplay, eglSurface, eglSurface, ctx)
      render(w, h)
      EGLExt.eglPresentationTimeANDROID(eglDisplay, eglSurface, now)
      EGL14.eglSwapBuffers(eglDisplay, eglSurface)
      EGL14.eglMakeCurrent(eglDisplay, draw, read, ctx)
      drain(venc, true, false)
      return true
    }

    fun ptsUs(nanos: Long) = if (t0 < 0) -1L else (nanos - t0) / 1000

    /** Thread-safe drain; muxer starts once both tracks are known. */
    fun drain(codec: MediaCodec, video: Boolean, eos: Boolean) {
      val info = MediaCodec.BufferInfo()
      while (true) {
        val i = codec.dequeueOutputBuffer(info, if (eos) 10_000 else 0)
        if (i == MediaCodec.INFO_TRY_AGAIN_LATER) { if (!eos) return else continue }
        if (i == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
          synchronized(lock) {
            if (video) vTrack = muxer.addTrack(codec.outputFormat) else aTrack = muxer.addTrack(codec.outputFormat)
            if (vTrack >= 0 && (audio == null || aTrack >= 0) && !started) {
              muxer.start(); started = true
              pending.forEach { (v, b, inf) -> muxer.writeSampleData(if (v) vTrack else aTrack, b, inf) }; pending.clear()
            }
          }
          continue
        }
        if (i < 0) continue
        val out = codec.getOutputBuffer(i)!!
        if (info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG == 0 && info.size > 0 && info.presentationTimeUs >= 0) {
          synchronized(lock) {
            if (started) muxer.writeSampleData(if (video) vTrack else aTrack, out, info)
            else {
              val copy = ByteBuffer.allocateDirect(info.size); out.position(info.offset); out.limit(info.offset + info.size)
              copy.put(out); copy.flip()
              pending.add(Triple(video, copy, MediaCodec.BufferInfo().apply { set(0, info.size, info.presentationTimeUs, info.flags) }))
            }
          }
        }
        codec.releaseOutputBuffer(i, false)
        if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) return
      }
    }

    fun stop() {
      if (stopped) return
      stopped = true
      var err: String? = null
      try {
        audio?.finish()
        venc.signalEndOfInputStream(); drain(venc, true, true)
      } catch (t: Throwable) { err = t.message }
      try { venc.stop() } catch (_: Throwable) { }
      venc.release()
      EGL14.eglDestroySurface(eglDisplay, eglSurface)
      val ok = try { if (started) { muxer.stop(); true } else false } catch (t: Throwable) { err = t.message; false }
      try { muxer.release() } catch (_: Throwable) { }
      if (ok && file.length() > 0) done(Uri.fromFile(file).toString(), null) else { file.delete(); done(null, err ?: "Recording too short") }
    }
  }

  private class AudioThread(private val r: Recorder) : Thread("beauty-audio") {
    private val rate = 44100
    private val enc = MediaCodec.createEncoderByType("audio/mp4a-latm").apply {
      configure(MediaFormat.createAudioFormat("audio/mp4a-latm", rate, 1).apply {
        setInteger(MediaFormat.KEY_AAC_PROFILE, MediaCodecInfo.CodecProfileLevel.AACObjectLC)
        setInteger(MediaFormat.KEY_BIT_RATE, 128_000)
      }, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
      start()
    }
    @Volatile private var running = true

    @android.annotation.SuppressLint("MissingPermission")
    override fun run() {
      val min = AudioRecord.getMinBufferSize(rate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
      val ar = AudioRecord(MediaRecorder.AudioSource.CAMCORDER, rate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, maxOf(min, 8192) * 2)
      try {
        ar.startRecording()
        while (true) {
          val i = enc.dequeueInputBuffer(10_000)
          if (i >= 0) {
            val buf = enc.getInputBuffer(i)!!; buf.clear()
            val n = ar.read(buf, minOf(buf.capacity(), 4096))
            // Timestamp = capture start of this chunk on the shared clock.
            val pts = r.ptsUs(System.nanoTime() - (maxOf(n, 0) / 2) * 1_000_000_000L / rate)
            val last = !running
            enc.queueInputBuffer(i, 0, maxOf(n, 0), maxOf(pts, 0), if (last) MediaCodec.BUFFER_FLAG_END_OF_STREAM else 0)
            if (last) break
          }
          r.drain(enc, false, false)
        }
        r.drain(enc, false, true)
      } catch (_: Throwable) {
      } finally {
        try { ar.stop() } catch (_: Throwable) { }
        ar.release()
        try { enc.stop() } catch (_: Throwable) { }
        enc.release()
      }
    }

    fun finish() { running = false; join(3000) }
  }

  companion object {
    /**
     * Beauty core (GLSL ES 2). Needs `vec3 tx(vec2)`. s = perceptual strength 0..1.
     * Wide YCbCr+hue skin mask (works for dark/brown skin), 1–2 ring edge-preserving smoothing with
     * range sigma in luma, blemish/under-eye lift, glow, clarity on non-skin, vibrance, soft tone curve.
     */
    fun beautyGlsl(rings: Int) = BEAUTY_V3.replace("RINGS", rings.toString())

    /**
     * Beauty v3 — single-pass self-guided filter + frequency separation (keep 28% texture), skin mask from the
     * local mean (soft edges, no halo), dark-skin aware; skin-only shadow lift, natural rosy/amber warmth,
     * ashy/green cleanup, subsurface glow; clarity on non-skin only; shadow lift + highlight shoulder.
     * fx = filter skin params (skinWarm, skinLift, clarity). Identical copy in media-compress BeautyEffect.kt.
     */
    const val BEAUTY_V3 = """
float luma(vec3 c){ return dot(c, vec3(0.299, 0.587, 0.114)); }
float skinMask(vec3 c){
  float y = luma(c);
  float cb = dot(c, vec3(-0.168736, -0.331264, 0.5));
  float cr = dot(c, vec3(0.5, -0.418688, -0.081312));
  float lo = 1.0 - smoothstep(0.08, 0.30, y);
  float m = smoothstep(0.0 - 0.012 * lo, 0.03, cr) * (1.0 - smoothstep(0.21, 0.29, cr))
          * smoothstep(-0.27, -0.18, cb) * (1.0 - smoothstep(0.03 + 0.03 * lo, 0.09 + 0.03 * lo, cb));
  float hue = smoothstep(-0.03, 0.03, c.r - c.g) * smoothstep(-0.07, 0.0, c.g - c.b);
  return m * mix(0.5, 1.0, hue) * smoothstep(0.02, 0.07, y) * (1.0 - smoothstep(0.94, 1.0, y));
}
vec3 beauty(vec3 c, vec2 uv, vec2 px, float s, vec3 fx){
  float yc = luma(c);
  vec3 m1 = c; vec3 m2 = c * c; float n = 1.0; vec3 near = vec3(0.0);
  for (int r = 1; r <= RINGS; r++) {
    float rad = float(r) * (3.0 + 9.0 * s);
    for (int i = 0; i < 8; i++) {
      float a = (float(i) + 0.5 * float(r - 1)) * 0.7853982;
      vec3 q = tx(uv + vec2(cos(a), sin(a)) * px * rad);
      if (r == 1) near += q;
      m1 += q; m2 += q * q; n += 1.0;
    }
  }
  vec3 mean = m1 / n; near *= 0.125;
  vec3 vr = max(m2 / n - mean * mean, 0.0);
  float eps = mix(0.001, 0.03, s);
  vec3 base = mean + (vr / (vr + eps)) * (c - mean);
  float sk = skinMask(mean) * smoothstep(0.0, 0.25, skinMask(c) + 0.1);
  float k = sk * s;
  float kt = sk * clamp(s + fx.x + fx.y, 0.0, 1.0);
  vec3 o = mix(c, base + (c - base) * mix(0.35, 0.15, s), k);
  o += k * max(luma(mean) - yc, 0.0) * 1.1;
  float y = luma(o);
  o += kt * (0.16 + fx.y) * (1.0 - y) * (1.0 - y) * smoothstep(0.02, 0.2, y) * 1.4;
  float w = kt * (0.55 + fx.x);
  o = mix(o, o * vec3(1.09, 1.0, 0.92), w);
  o.r += w * 0.02 * (1.0 - o.r);
  o.g -= w * 0.008;
  float sat = max(o.r, max(o.g, o.b)) - min(o.r, min(o.g, o.b));
  o = mix(vec3(luma(o)), o, 1.0 + kt * 0.25 * (1.0 - smoothstep(0.05, 0.25, sat)));
  o = mix(o, 1.0 - (1.0 - o) * (1.0 - mean * 0.32), kt * 0.35);
  o += (c - near) * (s * 0.9 + fx.z) * (1.0 - sk);
  o = clamp(o, 0.0, 1.0);
  o += 0.04 * s * (1.0 - o) * (1.0 - o);
  o = o * (1.0 + 0.06 * s) / (1.0 + 0.06 * s * o);
  return clamp(o, 0.0, 1.0);
}"""

    /** Slider 0..1 → perceptual strength (low values still visible). */
    fun curve(v: Float) = if (v <= 0f) 0f else Math.pow(v.coerceIn(0f, 1f).toDouble(), 0.6).toFloat()

    private const val VS = """
attribute vec2 aPos; uniform mat4 uST; uniform vec4 uXf; varying vec2 vUv;
void main(){
  gl_Position = vec4(aPos, 0.0, 1.0);
  // Display uv: centre-crop + mirror (TransformationInfo.isMirroring), then rotate display→buffer by
  // -rotationDegrees exactly once. uST only flips/crops (CameraX does not put rotation in it).
  vec2 uv = vec2(aPos.x * uXf.x * uXf.w, aPos.y * uXf.y) * 0.5;
  float a = radians(-uXf.z); float c = cos(a); float s = sin(a);
  uv = vec2(c * uv.x - s * uv.y, s * uv.x + c * uv.y) + 0.5;
  vUv = (uST * vec4(uv, 0.0, 1.0)).xy;
}"""

    /** Beauty (shared with media-compress BeautyEffect) + color grade. */
    private fun fs(rings: Int) = """
#extension GL_OES_EGL_image_external : require
precision mediump float;
uniform samplerExternalOES uTex; uniform vec2 uPx; uniform float uBeauty; uniform vec3 uBCS; uniform vec4 uTint; uniform vec3 uFx;
varying vec2 vUv;
vec3 tx(vec2 p){ return texture2D(uTex, p).rgb; }
${beautyGlsl(rings)}
void main(){
  vec3 c = tx(vUv);
  vec3 o = (uBeauty > 0.001 || dot(uFx, vec3(1.0)) > 0.001) ? beauty(c, vUv, uPx, uBeauty, uFx) : c;
  o += uBCS.x;
  o = (o - 0.5) * uBCS.y + 0.5;
  o = mix(vec3(luma(o)), o, uBCS.z);
  o *= uTint.rgb;
  o.r += uTint.a * 0.06; o.b -= uTint.a * 0.06;
  gl_FragColor = vec4(clamp(o, 0.0, 1.0), 1.0);
}"""

    private fun shader(type: Int, src: String): Int {
      val s = GLES20.glCreateShader(type); GLES20.glShaderSource(s, src); GLES20.glCompileShader(s)
      val ok = IntArray(1); GLES20.glGetShaderiv(s, GLES20.GL_COMPILE_STATUS, ok, 0)
      if (ok[0] == 0) throw IllegalStateException(GLES20.glGetShaderInfoLog(s))
      return s
    }

    private fun link(vs: String, fs: String): Int {
      val p = GLES20.glCreateProgram()
      GLES20.glAttachShader(p, shader(GLES20.GL_VERTEX_SHADER, vs)); GLES20.glAttachShader(p, shader(GLES20.GL_FRAGMENT_SHADER, fs))
      GLES20.glLinkProgram(p)
      val ok = IntArray(1); GLES20.glGetProgramiv(p, GLES20.GL_LINK_STATUS, ok, 0)
      if (ok[0] == 0) throw IllegalStateException(GLES20.glGetProgramInfoLog(p))
      return p
    }
  }
}
