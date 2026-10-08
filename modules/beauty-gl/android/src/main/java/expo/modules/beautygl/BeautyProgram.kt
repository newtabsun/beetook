package expo.modules.beautygl

import android.opengl.GLES11Ext
import android.opengl.GLES20
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.FloatBuffer

/**
 * One-pass beauty shader on the camera OES texture: skin-aware, luma-guided smoothing (8 or 16 taps) + whitening curve.
 * Smoothing = 0 and Whitening = 0 is a pure passthrough (early return, no extra taps).
 */
class BeautyProgram {
  private val program: Int
  private val aPos: Int
  private val uST: Int; private val uScale: Int; private val uPx: Int
  private val uSm: Int; private val uWh: Int; private val uQ: Int; private val uTex: Int
  private val quad: FloatBuffer = ByteBuffer.allocateDirect(8 * 4).order(ByteOrder.nativeOrder()).asFloatBuffer()
    .apply { put(floatArrayOf(-1f, -1f, 1f, -1f, -1f, 1f, 1f, 1f)); position(0) }

  init {
    program = link(compile(GLES20.GL_VERTEX_SHADER, VS), compile(GLES20.GL_FRAGMENT_SHADER, FS))
    aPos = GLES20.glGetAttribLocation(program, "aPos")
    uST = GLES20.glGetUniformLocation(program, "uST")
    uScale = GLES20.glGetUniformLocation(program, "uScale")
    uPx = GLES20.glGetUniformLocation(program, "uPx")
    uSm = GLES20.glGetUniformLocation(program, "uSm")
    uWh = GLES20.glGetUniformLocation(program, "uWh")
    uQ = GLES20.glGetUniformLocation(program, "uQ")
    uTex = GLES20.glGetUniformLocation(program, "uTex")
  }

  /** sx/sy > 1 scale the quad past the viewport = center-crop fill without stretching. */
  fun draw(tex: Int, st: FloatArray, sx: Float, sy: Float, w: Int, h: Int, px: Float, py: Float, sm: Float, wh: Float, q: Float) {
    GLES20.glViewport(0, 0, w, h)
    GLES20.glClearColor(0f, 0f, 0f, 1f)
    GLES20.glClear(GLES20.GL_COLOR_BUFFER_BIT)
    GLES20.glUseProgram(program)
    GLES20.glActiveTexture(GLES20.GL_TEXTURE0)
    GLES20.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, tex)
    GLES20.glUniform1i(uTex, 0)
    GLES20.glUniformMatrix4fv(uST, 1, false, st, 0)
    GLES20.glUniform2f(uScale, sx, sy)
    GLES20.glUniform2f(uPx, px, py)
    GLES20.glUniform1f(uSm, sm)
    GLES20.glUniform1f(uWh, wh)
    GLES20.glUniform1f(uQ, q)
    GLES20.glEnableVertexAttribArray(aPos)
    GLES20.glVertexAttribPointer(aPos, 2, GLES20.GL_FLOAT, false, 0, quad)
    GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, 0, 4)
    GLES20.glDisableVertexAttribArray(aPos)
  }

  fun release() = GLES20.glDeleteProgram(program)

  private fun compile(type: Int, src: String): Int {
    val s = GLES20.glCreateShader(type)
    GLES20.glShaderSource(s, src)
    GLES20.glCompileShader(s)
    val ok = IntArray(1)
    GLES20.glGetShaderiv(s, GLES20.GL_COMPILE_STATUS, ok, 0)
    if (ok[0] == 0) { val log = GLES20.glGetShaderInfoLog(s); GLES20.glDeleteShader(s); throw IllegalStateException("shader: $log") }
    return s
  }

  private fun link(vs: Int, fs: Int): Int {
    val p = GLES20.glCreateProgram()
    GLES20.glAttachShader(p, vs); GLES20.glAttachShader(p, fs); GLES20.glLinkProgram(p)
    val ok = IntArray(1)
    GLES20.glGetProgramiv(p, GLES20.GL_LINK_STATUS, ok, 0)
    GLES20.glDeleteShader(vs); GLES20.glDeleteShader(fs)
    if (ok[0] == 0) { val log = GLES20.glGetProgramInfoLog(p); GLES20.glDeleteProgram(p); throw IllegalStateException("link: $log") }
    return p
  }

  companion object {
    private const val VS = """
attribute vec2 aPos;
uniform mat4 uST;
uniform vec2 uScale;
varying vec2 vUv;
void main() {
  vec2 uv = aPos * 0.5 + 0.5;
  vUv = (uST * vec4(uv, 0.0, 1.0)).xy;
  gl_Position = vec4(aPos * uScale, 0.0, 1.0);
}"""

    private const val FS = """#extension GL_OES_EGL_image_external : require
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform samplerExternalOES uTex;
varying vec2 vUv;
uniform vec2 uPx;
uniform float uSm;
uniform float uWh;
uniform float uQ;
float lum(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
void main() {
  vec3 c = texture2D(uTex, vUv).rgb;
  if (uSm < 0.005 && uWh < 0.005) { gl_FragColor = vec4(c, 1.0); return; }
  float cb = -0.169 * c.r - 0.331 * c.g + 0.5 * c.b;
  float cr = 0.5 * c.r - 0.419 * c.g - 0.081 * c.b;
  float skin = smoothstep(0.01, 0.05, cr) * (1.0 - smoothstep(0.0, 0.06, cb)) * smoothstep(0.06, 0.14, lum(c));
  vec3 o = c;
  if (uSm > 0.005) {
    float l = lum(c);
    float sig = 0.06 + 0.10 * uSm;
    float k = 1.0 / (2.0 * sig * sig);
    vec2 r1 = uPx * (1.5 + 3.0 * uSm);
    vec3 sum = c;
    float ws = 1.0;
    for (int i = 0; i < 8; i++) {
      float a = float(i) * 0.785398;
      vec3 s = texture2D(uTex, vUv + vec2(cos(a), sin(a)) * r1).rgb;
      float d = lum(s) - l;
      float w = exp(-d * d * k);
      sum += s * w; ws += w;
    }
    if (uQ > 0.5) {
      for (int i = 0; i < 8; i++) {
        float a = float(i) * 0.785398 + 0.392699;
        vec3 s = texture2D(uTex, vUv + vec2(cos(a), sin(a)) * r1 * 2.2).rgb;
        float d = lum(s) - l;
        float w = 0.7 * exp(-d * d * k);
        sum += s * w; ws += w;
      }
    }
    vec3 b = sum / ws;
    o = mix(c, b, uSm * mix(0.25, 1.0, skin));
    o = mix(o, c, 0.12);
  }
  if (uWh > 0.005) {
    float kw = 1.0 + 4.0 * uWh;
    vec3 lifted = log(o * (kw - 1.0) + 1.0) / log(kw);
    o = mix(o, lifted, uWh * mix(0.55, 1.0, skin));
  }
  gl_FragColor = vec4(o, 1.0);
}"""
  }
}
