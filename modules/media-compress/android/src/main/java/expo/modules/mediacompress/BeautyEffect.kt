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
 * Free GPU beauty filter (OpenGL ES 2): skin-masked bilateral smoothing (YCbCr skin detection keeps eyes, hair,
 * edges sharp), brightening, warm skin tone and light sharpen. strength 0..1.
 */
@UnstableApi
class BeautyEffect(private val strength: Float) : GlEffect {
  override fun toGlShaderProgram(context: Context, useHdr: Boolean): GlShaderProgram = BeautyProgram(useHdr, strength)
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
      program.use()
      program.setSamplerTexIdUniform("uTexSampler", inputTexId, 0)
      program.setFloatsUniform("uTexel", floatArrayOf(1f / w, 1f / h))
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
float skin(vec3 c) {
  float y = dot(c, vec3(0.299, 0.587, 0.114));
  float cb = 0.5 + dot(c, vec3(-0.168736, -0.331264, 0.5));
  float cr = 0.5 + dot(c, vec3(0.5, -0.418688, -0.081312));
  float m = smoothstep(0.30, 0.36, cr) * (1.0 - smoothstep(0.62, 0.68, cr))
          * smoothstep(0.30, 0.36, cb) * (1.0 - smoothstep(0.50, 0.56, cb));
  return m * smoothstep(0.12, 0.25, y);
}
void main() {
  vec3 c = texture2D(uTexSampler, vTexSamplingCoord).rgb;
  vec3 sum = c; float wsum = 1.0;
  vec2 st = uTexel * 2.5;
  for (int i = -3; i <= 3; i++) {
    for (int j = -3; j <= 3; j++) {
      if (i == 0 && j == 0) continue;
      vec2 o = vec2(float(i), float(j));
      vec3 s = texture2D(uTexSampler, vTexSamplingCoord + o * st).rgb;
      float d = distance(s, c);
      float w = exp(-dot(o, o) / 18.0) * exp(-d * d / 0.012);
      sum += s * w; wsum += w;
    }
  }
  vec3 smooth = sum / wsum;
  float m = skin(c) * uStrength;
  vec3 r = mix(c, smooth, m * 0.85);
  vec3 blur4 = (texture2D(uTexSampler, vTexSamplingCoord + vec2(uTexel.x, 0.0)).rgb
    + texture2D(uTexSampler, vTexSamplingCoord - vec2(uTexel.x, 0.0)).rgb
    + texture2D(uTexSampler, vTexSamplingCoord + vec2(0.0, uTexel.y)).rgb
    + texture2D(uTexSampler, vTexSamplingCoord - vec2(0.0, uTexel.y)).rgb) * 0.25;
  r += (c - blur4) * 0.35 * uStrength * (1.0 - m);
  r = r + (1.0 - r) * 0.08 * uStrength;
  r = mix(r, r * vec3(1.03, 1.0, 0.97), m);
  gl_FragColor = vec4(clamp(r, 0.0, 1.0), 1.0);
}"""
  }
}
