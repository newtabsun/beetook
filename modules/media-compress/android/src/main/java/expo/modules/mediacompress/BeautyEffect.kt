package expo.modules.mediacompress

import android.content.Context
import android.opengl.GLES20
import androidx.media3.common.VideoFrameProcessingException
import androidx.media3.common.util.GlProgram
import androidx.media3.common.util.GlUtil
import androidx.media3.common.util.Size
import androidx.media3.common.util.UnstableApi
import androidx.media3.effect.BaseGlShaderProgram
import androidx.media3.effect.GlEffect
import androidx.media3.effect.GlShaderProgram

/**
 * GPU beauty bake (GLSL ES 2) — same algorithm as the live beauty-camera shader so preview == export:
 * wide skin mask (dark/brown skin aware), 2-ring edge-preserving smoothing, blemish/under-eye lift, glow,
 * clarity on non-skin, vibrance, tone curve. strength = slider 0..1 (perceptual curve applied here).
 */
@UnstableApi
class BeautyEffect(private val strength: Float) : GlEffect {
  override fun toGlShaderProgram(context: Context, useHdr: Boolean): GlShaderProgram = BeautyProgram(useHdr, curve(strength))
  companion object {
    fun curve(v: Float) = if (v <= 0f) 0f else Math.pow(v.coerceIn(0f, 1f).toDouble(), 0.6).toFloat()
  }
}

@UnstableApi
private class BeautyProgram(useHdr: Boolean, private val strength: Float) : BaseGlShaderProgram(useHdr, 1) {
  private val program: GlProgram = try {
    GlProgram(VERTEX, FRAGMENT).apply {
      setBufferAttribute("aFramePosition", GlUtil.getNormalizedCoordinateBounds(), GlUtil.HOMOGENEOUS_COORDINATE_VECTOR_SIZE)
      setFloatsUniform("uTransformationMatrix", GlUtil.create4x4IdentityMatrix())
      setFloatsUniform("uTexTransformationMatrix", GlUtil.create4x4IdentityMatrix())
    }
  } catch (e: GlUtil.GlException) { throw VideoFrameProcessingException(e) }
  private var w = 1f
  private var h = 1f

  override fun configure(inputWidth: Int, inputHeight: Int): Size {
    w = inputWidth.toFloat(); h = inputHeight.toFloat()
    return Size(inputWidth, inputHeight)
  }

  override fun drawFrame(inputTexId: Int, presentationTimeUs: Long) {
    try {
      val k = maxOf(1f, minOf(w, h) / 1080f)
      program.use()
      program.setSamplerTexIdUniform("uTexSampler", inputTexId, 0)
      program.setFloatsUniform("uTexel", floatArrayOf(k / w, k / h))
      program.setFloatUniform("uStrength", strength.coerceIn(0f, 1f))
      program.bindAttributesAndUniforms()
      GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, 0, 4)
    } catch (e: GlUtil.GlException) { throw VideoFrameProcessingException(e, presentationTimeUs) }
  }

  override fun release() {
    super.release()
    try { program.delete() } catch (e: GlUtil.GlException) { throw VideoFrameProcessingException(e) }
  }

  companion object {
    const val VERTEX = """
attribute vec4 aFramePosition;
uniform mat4 uTransformationMatrix;
uniform mat4 uTexTransformationMatrix;
varying vec2 vTexSamplingCoord;
void main() {
  gl_Position = uTransformationMatrix * aFramePosition;
  vec4 t = vec4(aFramePosition.x * 0.5 + 0.5, aFramePosition.y * 0.5 + 0.5, 0.0, 1.0);
  vTexSamplingCoord = (uTexTransformationMatrix * t).xy;
}"""
    const val FRAGMENT = """
precision mediump float;
uniform sampler2D uTexSampler;
uniform vec2 uTexel;
uniform float uStrength;
varying vec2 vTexSamplingCoord;
vec3 tx(vec2 p){ return texture2D(uTexSampler, p).rgb; }
float luma(vec3 c){ return dot(c, vec3(0.299, 0.587, 0.114)); }
float skinMask(vec3 c){
  float y = luma(c);
  float cb = dot(c, vec3(-0.168736, -0.331264, 0.5));
  float cr = dot(c, vec3(0.5, -0.418688, -0.081312));
  float m = smoothstep(0.004, 0.035, cr) * (1.0 - smoothstep(0.20, 0.27, cr))
          * smoothstep(-0.25, -0.17, cb) * (1.0 - smoothstep(0.02, 0.08, cb));
  float hue = smoothstep(-0.03, 0.03, c.r - c.g) * smoothstep(-0.06, 0.0, c.g - c.b);
  return m * mix(0.55, 1.0, hue) * smoothstep(0.03, 0.10, y) * (1.0 - smoothstep(0.95, 1.0, y));
}
void main() {
  vec2 uv = vTexSamplingCoord;
  float s = uStrength;
  vec3 c = tx(uv);
  float sk = skinMask(c);
  float yc = luma(c);
  float rs = 0.035 + 0.075 * s;
  float inv = 1.0 / (2.0 * rs * rs);
  vec3 sum = c; float ws = 1.0; vec3 near = vec3(0.0);
  for (int r = 1; r <= 2; r++) {
    float rad = float(r) * (2.0 + 2.5 * s);
    float rw = 1.0 / float(r);
    for (int i = 0; i < 8; i++) {
      float a = (float(i) + 0.5 * float(r - 1)) * 0.7853982;
      vec3 q = tx(uv + vec2(cos(a), sin(a)) * uTexel * rad);
      if (r == 1) near += q;
      float d = luma(q) - yc;
      float w = exp(-d * d * inv) * rw;
      sum += q * w; ws += w;
    }
  }
  vec3 sm = sum / ws; near *= 0.125;
  float k = sk * s;
  vec3 o = sm + (c - sm) * (1.0 - 0.9 * k);
  o += k * max(luma(sm) - yc, 0.0) * 1.3;
  o = mix(o, 1.0 - (1.0 - o) * (1.0 - o * 0.4), k * 0.45);
  o += s * 0.05 * (1.0 - o);
  o = mix(o, o * vec3(1.035, 1.0, 0.975), k);
  o += (c - near) * s * 1.2 * (1.0 - sk);
  float sat = max(o.r, max(o.g, o.b)) - min(o.r, min(o.g, o.b));
  o = mix(vec3(luma(o)), o, 1.0 + s * 0.35 * (1.0 - sat) * (1.0 - 0.6 * sk));
  o = clamp(o, 0.0, 1.0);
  o = mix(o, o * o * (3.0 - 2.0 * o), s * 0.15);
  gl_FragColor = vec4(clamp(o, 0.0, 1.0), 1.0);
}"""
  }
}
