package expo.modules.gpupixelcamera

import android.graphics.Matrix
import android.opengl.EGL14
import android.opengl.EGLContext
import android.opengl.GLES11Ext
import android.opengl.GLES20
import android.util.Log
import com.oney.WebRTCModule.videoEffects.VideoFrameProcessor
import livekit.org.webrtc.RendererCommon
import livekit.org.webrtc.SurfaceTextureHelper
import livekit.org.webrtc.TextureBufferImpl
import livekit.org.webrtc.VideoFrame
import livekit.org.webrtc.YuvConverter
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.FloatBuffer
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * Beauty for the LiveKit camera track ("gpupixel-beauty"). Everything stays on the graphics chip: the camera texture is
 * filtered into another texture that goes straight to the video encoder and the host's own view. No pixel is ever copied to
 * the processor (the old version converted every pixel twice in Kotlin: that was the lag, and on most phones the filter gave
 * up and showed the plain camera).
 *
 * The four passes are the same as modules/gpupixel-camera/webShader.ts (keep both in step).
 *
 * It runs on WebRTC's own capture thread (never the UI or the encoder thread). The camera hands over one frame at a time: while
 * one is in work the camera drops the others, so nothing can queue up. Every frame keeps its capture time.
 *
 * It can never hold the live up: the time of every frame is measured, a slow or hot phone gets a cheaper blur, then brightening
 * only, and at last the untouched camera. Any failure also forwards the untouched camera frame.
 */
class LiveBeautyProcessor : VideoFrameProcessor {
  private var sm = 0f
  private var wh = 0f

  override fun process(frame: VideoFrame, helper: SurfaceTextureHelper?): VideoFrame? {
    val ts = GpuPixelCameraView.liveS; val tw = GpuPixelCameraView.liveW
    if (helper == null || (ts <= 0f && tw <= 0f)) { sm = 0f; wh = 0f; return null }
    // Glide to a new level over a few frames, so moving a slider or switching a look never flashes.
    sm += (ts - sm) * 0.25f; wh += (tw - wh) * 0.25f
    return try { synchronized(lock) { render(frame, helper) } } catch (t: Throwable) {
      failures++
      null
    }
  }

  private fun render(frame: VideoFrame, helper: SurfaceTextureHelper): VideoFrame? {
    if (failures > 5 || level() >= OFF) return null
    val context = EGL14.eglGetCurrentContext()
    if (context == null || context == EGL14.EGL_NO_CONTEXT) return null
    val input = frame.buffer
    val w = input.width; val h = input.height
    if (w < 16 || h < 16) return null
    var g = gl
    if (g == null || g.context != context) {
      // The camera was reopened (start, flip): a new capture thread with its own context. Textures are shared between them.
      val old = g?.slots
      g = Gl(context)
      gl = g
      old?.forEach { if (!it.busy.get()) GLES20.glDeleteTextures(1, intArrayOf(it.tex), 0) }
    }
    val slot = g.slots.firstOrNull { !it.busy.get() } ?: return null
    val t0 = System.nanoTime()
    val lv = level()
    g.load(input)
    val blurred = lv < SHORT.size && sm > 0.01f
    val short = SHORT[min(lv, SHORT.size - 1)]
    g.draw(slot, w, h, if (blurred) sm else 0f, wh, short, if (lv == 0) 2 else 1)
    val err = GLES20.glGetError()
    if (err != GLES20.GL_NO_ERROR) throw IllegalStateException("gl $err")
    // The encoder and the screen read this texture from other threads: the drawing must be complete before it is handed over.
    GLES20.glFinish()
    measure((System.nanoTime() - t0) / 1e6f, t0 - frame.timestampNs, w, h)

    // The camera frame is kept until the filtered one is done with: the camera paces itself exactly as without a filter, and
    // its thread cannot be shut down while somebody still needs it.
    input.retain()
    slot.busy.set(true)
    val out = try {
      TextureBufferImpl(w, h, VideoFrame.TextureBuffer.Type.RGB, slot.tex, NO_TRANSFORM, helper.handler, g.yuv) {
        slot.busy.set(false)
        input.release()
      }
    } catch (t: Throwable) { slot.busy.set(false); input.release(); throw t }
    return VideoFrame(out, frame.rotation, frame.timestampNs)
  }

  private fun measure(ms: Float, ageNs: Long, w: Int, h: Int) {
    frames++
    // Waiting time from the camera to the filter. Cameras use different clocks, so the smallest value seen counts as zero.
    if (ageNs < minAge) minAge = ageNs
    val wait = (ageNs - minAge) / 1e6f
    val now = System.nanoTime()
    if (winStart == 0L) winStart = now
    winFrames++; winMs += ms; winWait += wait; winMax = max(winMax, ms)
    if (verbose) Log.d(TAG, "frame capture-wait=${"%.1f".format(wait)}ms beauty=${"%.1f".format(ms)}ms level=${level()} ${w}x$h")
    val dt = (now - winStart) / 1e9f
    if (dt >= 2f) {
      stats = floatArrayOf(winFrames / dt, winWait / winFrames, winMs / winFrames, winMax, level().toFloat(), w.toFloat(), h.toFloat(), thermal.toFloat())
      winStart = now; winFrames = 0; winMs = 0f; winWait = 0f; winMax = 0f
    }
    if (frames < 8) return // the first frames compile the shaders
    ema = if (ema == 0f) ms else ema * 0.85f + ms * 0.15f
    if (frames >= 24 && ema > BUDGET_MS) lower("over time budget")
  }

  private class Slot(val tex: Int) { val busy = AtomicBoolean(false); var w = 0; var h = 0 }

  private class Prog(vs: String, fs: String) {
    val id: Int = GLES20.glCreateProgram()
    init {
      for ((k, src) in listOf(GLES20.GL_VERTEX_SHADER to vs, GLES20.GL_FRAGMENT_SHADER to fs)) {
        val o = GLES20.glCreateShader(k)
        GLES20.glShaderSource(o, src); GLES20.glCompileShader(o); GLES20.glAttachShader(id, o); GLES20.glDeleteShader(o)
      }
      GLES20.glBindAttribLocation(id, 0, "p")
      GLES20.glLinkProgram(id)
      val ok = IntArray(1); GLES20.glGetProgramiv(id, GLES20.GL_LINK_STATUS, ok, 0)
      check(ok[0] == GLES20.GL_TRUE) { "beauty shader: " + GLES20.glGetProgramInfoLog(id) }
    }
    // Asked once per name, not once per frame.
    private val at = HashMap<String, Int>()
    fun u(n: String): Int = at[n] ?: GLES20.glGetUniformLocation(id, n).also { at[n] = it }
  }

  /** Programs, textures and buffers of one capture thread. */
  private class Gl(val context: EGLContext) {
    val yuv = YuvConverter()
    val slots = List(3) { Slot(texture(GLES20.GL_TEXTURE_2D)) }
    private val a = texture(GLES20.GL_TEXTURE_2D)
    private val b = texture(GLES20.GL_TEXTURE_2D)
    private val pad = arrayOfNulls<ByteBuffer>(3)
    private val planes = IntArray(3) { texture(GLES20.GL_TEXTURE_2D) }
    private val fbo = IntArray(1).also { GLES20.glGenFramebuffers(1, it, 0) }[0]
    private val blur by lazy { Prog(VS, FS_BLUR) }
    private val scale = HashMap<Int, Prog>()
    private val out = HashMap<Int, Prog>()
    private var sw = 0
    private var sh = 0
    // Where this frame's picture comes from.
    private var kind = OES
    private var tex = 0
    private var matrix = IDENTITY
    private var yuvScale = floatArrayOf(1f, 1f)

    fun load(buffer: VideoFrame.Buffer) {
      if (buffer is VideoFrame.TextureBuffer) {
        kind = if (buffer.type == VideoFrame.TextureBuffer.Type.OES) OES else RGB
        tex = buffer.textureId
        matrix = RendererCommon.convertMatrixFromAndroidGraphicsMatrix(buffer.transformMatrix)
        return
      }
      // Old phones (Camera1) deliver plain memory frames: upload the three planes as they are.
      val i420 = buffer.toI420() ?: throw IllegalStateException("no frame data")
      try {
        kind = YUV
        matrix = FLIP
        GLES20.glPixelStorei(GLES20.GL_UNPACK_ALIGNMENT, 1)
        plane(0, i420.dataY, i420.strideY, i420.height)
        plane(1, i420.dataU, i420.strideU, (i420.height + 1) / 2)
        plane(2, i420.dataV, i420.strideV, (i420.height + 1) / 2)
        yuvScale = floatArrayOf(i420.width.toFloat() / i420.strideY, ((i420.width + 1) / 2).toFloat() / i420.strideU)
      } finally {
        i420.release()
      }
    }

    private fun plane(i: Int, data: ByteBuffer, stride: Int, rows: Int) {
      GLES20.glActiveTexture(GLES20.GL_TEXTURE0)
      GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, planes[i])
      if (data.remaining() < stride * rows) {
        // The last row may be shorter than the stride: pad it.
        val full = pad[i]?.takeIf { it.capacity() == stride * rows } ?: ByteBuffer.allocateDirect(stride * rows).also { pad[i] = it }
        full.clear(); full.put(data.duplicate()); full.position(0)
        GLES20.glTexImage2D(GLES20.GL_TEXTURE_2D, 0, GLES20.GL_LUMINANCE, stride, rows, 0, GLES20.GL_LUMINANCE, GLES20.GL_UNSIGNED_BYTE, full)
      } else {
        GLES20.glTexImage2D(GLES20.GL_TEXTURE_2D, 0, GLES20.GL_LUMINANCE, stride, rows, 0, GLES20.GL_LUMINANCE, GLES20.GL_UNSIGNED_BYTE, data)
      }
    }

    private fun source(p: Prog) {
      GLES20.glUniformMatrix4fv(p.u("m"), 1, false, matrix, 0)
      if (kind == YUV) {
        for (i in 0..2) {
          GLES20.glActiveTexture(GLES20.GL_TEXTURE0 + i)
          GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, planes[i])
          GLES20.glUniform1i(p.u(PLANES[i]), i)
        }
        GLES20.glUniform2f(p.u("ys"), yuvScale[0], yuvScale[1])
      } else {
        GLES20.glActiveTexture(GLES20.GL_TEXTURE0)
        GLES20.glBindTexture(if (kind == OES) GLES11Ext.GL_TEXTURE_EXTERNAL_OES else GLES20.GL_TEXTURE_2D, tex)
        GLES20.glUniform1i(p.u("t"), 0)
      }
    }

    private fun size(t: Int, w: Int, h: Int) {
      GLES20.glActiveTexture(GLES20.GL_TEXTURE0)
      GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, t)
      GLES20.glTexImage2D(GLES20.GL_TEXTURE_2D, 0, GLES20.GL_RGBA, w, h, 0, GLES20.GL_RGBA, GLES20.GL_UNSIGNED_BYTE, null)
    }

    private fun quad(target: Int, w: Int, h: Int) {
      GLES20.glFramebufferTexture2D(GLES20.GL_FRAMEBUFFER, GLES20.GL_COLOR_ATTACHMENT0, GLES20.GL_TEXTURE_2D, target, 0)
      GLES20.glViewport(0, 0, w, h)
      GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, 0, 4)
    }

    fun draw(slot: Slot, w: Int, h: Int, sm: Float, wh: Float, short: Int, rounds: Int) {
      while (GLES20.glGetError() != GLES20.GL_NO_ERROR) { /* somebody else's old error is not ours */ }
      if (slot.w != w || slot.h != h) { size(slot.tex, w, h); slot.w = w; slot.h = h }
      val k = min(1f, short.toFloat() / min(w, h))
      val nw = max(2, (w * k).roundToInt()); val nh = max(2, (h * k).roundToInt())
      if (nw != sw || nh != sh) { sw = nw; sh = nh; size(a, sw, sh); size(b, sw, sh) }
      GLES20.glDisable(GLES20.GL_BLEND); GLES20.glDisable(GLES20.GL_SCISSOR_TEST); GLES20.glDisable(GLES20.GL_DEPTH_TEST)
      GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, fbo)
      GLES20.glBindBuffer(GLES20.GL_ARRAY_BUFFER, 0)
      GLES20.glEnableVertexAttribArray(0)
      GLES20.glVertexAttribPointer(0, 2, GLES20.GL_FLOAT, false, 0, QUAD)

      val s = scale.getOrPut(kind) { Prog(VS, head(kind) + "void main(){gl_FragColor=vec4(src(),1.);}") }
      GLES20.glUseProgram(s.id); source(s); quad(a, sw, sh)
      GLES20.glActiveTexture(GLES20.GL_TEXTURE0)
      if (sm > 0f) {
        val step = min(sw, sh) / 360f * 1.9f
        GLES20.glUseProgram(blur.id)
        GLES20.glUniformMatrix4fv(blur.u("m"), 1, false, IDENTITY, 0)
        GLES20.glUniform1i(blur.u("t"), 0)
        // The second round (finer steps) evens out what the first one left: soft skin without a plastic edge.
        for (i in 0 until rounds) {
          val d = if (i == 0) step else step * 0.6f
          GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, a); GLES20.glUniform2f(blur.u("d"), d / sw, 0f); quad(b, sw, sh)
          GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, b); GLES20.glUniform2f(blur.u("d"), 0f, d / sh); quad(a, sw, sh)
        }
      }
      val o = out.getOrPut(kind) {
        Prog(VS, head(kind) + "uniform sampler2D u;uniform float sm;uniform float wh;" + BODY + "void main(){gl_FragColor=vec4(beauty(src(),texture2D(u,q).rgb,sm,wh),1.);}")
      }
      GLES20.glUseProgram(o.id); source(o)
      GLES20.glActiveTexture(GLES20.GL_TEXTURE3); GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, a); GLES20.glUniform1i(o.u("u"), 3)
      GLES20.glUniform1f(o.u("sm"), sm); GLES20.glUniform1f(o.u("wh"), wh)
      quad(slot.tex, w, h)

      // Leave the capture thread's state the way WebRTC expects it.
      GLES20.glFramebufferTexture2D(GLES20.GL_FRAMEBUFFER, GLES20.GL_COLOR_ATTACHMENT0, GLES20.GL_TEXTURE_2D, 0, 0)
      GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, 0)
      for (i in 3 downTo 0) { GLES20.glActiveTexture(GLES20.GL_TEXTURE0 + i); GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, 0) }
      GLES20.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, 0)
      GLES20.glDisableVertexAttribArray(0)
      GLES20.glUseProgram(0)
    }

    private fun texture(target: Int): Int {
      val t = IntArray(1); GLES20.glGenTextures(1, t, 0)
      GLES20.glBindTexture(target, t[0])
      GLES20.glTexParameteri(target, GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_LINEAR)
      GLES20.glTexParameteri(target, GLES20.GL_TEXTURE_MAG_FILTER, GLES20.GL_LINEAR)
      GLES20.glTexParameteri(target, GLES20.GL_TEXTURE_WRAP_S, GLES20.GL_CLAMP_TO_EDGE)
      GLES20.glTexParameteri(target, GLES20.GL_TEXTURE_WRAP_T, GLES20.GL_CLAMP_TO_EDGE)
      return t[0]
    }
  }

  companion object {
    private const val OES = 0
    private const val RGB = 1
    private const val YUV = 2
    /** A frame may take this long on average (24 fps = 42 ms per frame); above it the next cheaper quality is used. */
    private const val BUDGET_MS = 14f
    /** Short side of the blur's working image per quality step; after the last one: brightening only, then no filter. */
    private val SHORT = intArrayOf(360, 270, 200)

    /** SHORT.size = brightening only; this one = the untouched camera. */
    private val OFF = SHORT.size + 1
    private const val TAG = "BeeBeauty"
    private val PLANES = arrayOf("ty", "tu", "tv")
    private val NO_TRANSFORM = Matrix()

    /** Heat of the phone (Android 10+): 0 none, 1 light, 2 moderate, 3 severe, 4+ critical. Set by GpuPixelCameraModule. */
    @Volatile var thermal = 0
    /** One log line per frame (logcat tag BeeBeauty) while the live diagnostics are open. */
    @Volatile var verbose = false
    /** Last two seconds: fps, wait ms, beauty ms, slowest ms, level, width, height, heat. */
    @Volatile var stats: FloatArray? = null

    /** What is really used: the step found by timing, or a cheaper one while the phone is hot (goes back when it cools down). */
    private fun level() = max(quality, when { thermal >= 4 -> OFF; thermal == 3 -> SHORT.size; thermal == 2 -> 1; else -> 0 })

    /** One step cheaper (too slow here, or the encoder is short of time). */
    fun lower(why: String) {
      if (quality >= OFF) return
      quality++; frames = 0; ema = 0f
      Log.i(TAG, "quality step $quality ($why)")
    }

    private var minAge = Long.MAX_VALUE
    private var winStart = 0L
    private var winFrames = 0
    private var winMs = 0f
    private var winWait = 0f
    private var winMax = 0f

    private val lock = Any()
    private var gl: Gl? = null
    // Kept while the app runs: a phone that was too slow once does not have to find out again at every camera flip.
    @Volatile private var quality = 0
    private var frames = 0
    private var ema = 0f
    private var failures = 0

    private val IDENTITY = floatArrayOf(1f, 0f, 0f, 0f, 0f, 1f, 0f, 0f, 0f, 0f, 1f, 0f, 0f, 0f, 0f, 1f)
    /** Memory frames start with the top row, textures with the bottom one. */
    private val FLIP = floatArrayOf(1f, 0f, 0f, 0f, 0f, -1f, 0f, 0f, 0f, 0f, 1f, 0f, 0f, 1f, 0f, 1f)
    private val QUAD: FloatBuffer = ByteBuffer.allocateDirect(32).order(ByteOrder.nativeOrder()).asFloatBuffer().apply {
      put(floatArrayOf(-1f, -1f, 1f, -1f, -1f, 1f, 1f, 1f)); position(0)
    }

    // uv = position in the camera picture (with its own transform), q = position in our textures.
    private const val VS = "precision highp float;attribute vec2 p;varying vec2 uv;varying vec2 q;uniform mat4 m;" +
      "void main(){q=p*0.5+0.5;uv=(m*vec4(q,0.,1.)).xy;gl_Position=vec4(p,0.,1.);}"
    private const val PREC = "#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n#else\nprecision mediump float;\n#endif\nvarying vec2 uv;varying vec2 q;"

    private fun head(kind: Int) = when (kind) {
      OES -> "#extension GL_OES_EGL_image_external : require\n" + PREC + "uniform samplerExternalOES t;vec3 src(){return texture2D(t,uv).rgb;}"
      RGB -> PREC + "uniform sampler2D t;vec3 src(){return texture2D(t,uv).rgb;}"
      else -> PREC + "uniform sampler2D ty;uniform sampler2D tu;uniform sampler2D tv;uniform vec2 ys;" +
        "vec3 src(){float y=1.164*(texture2D(ty,vec2(uv.x*ys.x,uv.y)).r-0.0625);vec2 c=vec2(uv.x*ys.y,uv.y);" +
        "float u=texture2D(tu,c).r-0.5;float v=texture2D(tv,c).r-0.5;" +
        "return clamp(vec3(y+1.596*v,y-0.391*u-0.813*v,y+2.018*u),0.0,1.0);}"
    }

    private const val FS_BLUR = PREC + """uniform sampler2D t;uniform vec2 d;
void main(){vec3 c=texture2D(t,uv).rgb;vec3 sum=c;float ws=1.0;
float r=34.0*mix(3.0,1.0,smoothstep(0.1,0.55,dot(c,vec3(0.333))));
for(int i=1;i<=5;i++){float x=float(i);float g=exp(-x*x/14.0);
vec3 a=texture2D(t,uv+d*x).rgb;vec3 e=a-c;float w=g*exp(-dot(e,e)*r);sum+=a*w;ws+=w;
a=texture2D(t,uv-d*x).rgb;e=a-c;w=g*exp(-dot(e,e)*r);sum+=a*w;ws+=w;}
gl_FragColor=vec4(sum/ws,1.);}"""

    private const val BODY = """float skinOf(vec3 b){float s=b.r+b.g+b.b+0.001;float r=b.r/s;float g=b.g/s;
return smoothstep(0.345,0.385,r)*(1.0-smoothstep(0.54,0.62,r))*smoothstep(0.21,0.26,g)*(1.0-smoothstep(0.36,0.39,g))*smoothstep(0.12,0.3,s);}
vec3 beauty(vec3 c,vec3 b,float sm,float wh){float k=skinOf(b);vec3 hp=c-b;
vec3 skin=b+hp*(1.0-0.9*sm);vec3 rest=c+hp*0.35*max(sm,wh);
vec3 o=clamp(mix(rest,skin,k),0.0,1.0);
float y=dot(o,vec3(0.299,0.587,0.114));float q=1.0+2.6*wh;
float ny=wh>0.001?log(1.0+y*(q-1.0))/log(q):y;
float a=mix(0.45,1.0,k);float t=mix(y,ny,a);vec3 l=mix(o*(t/max(y,0.02)),o+(t-y),0.5);l+=vec3(0.018,0.004,0.010)*k*max(sm*0.6,wh);
l=clamp(l,0.0,1.0);return mix(l,l*l*(3.0-2.0*l),0.14*max(sm*0.5,wh));}"""
  }
}
