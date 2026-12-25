package expo.modules.mediacompress

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.opengl.GLES20
import android.opengl.GLUtils
import android.util.Base64
import androidx.media3.common.VideoFrameProcessingException
import androidx.media3.common.util.GlUtil
import androidx.media3.common.util.Size
import androidx.media3.common.util.UnstableApi
import androidx.media3.effect.BaseGlShaderProgram
import androidx.media3.effect.GlEffect
import androidx.media3.effect.GlShaderProgram
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.FloatBuffer

/** Colour look, same numbers as the preview: brightness, contrast, saturation, then a tint laid over it, then a vignette. */
class Look(val b: Float = 1f, val c: Float = 1f, val s: Float = 1f, val tint: FloatArray = floatArrayOf(0f, 0f, 0f, 0f), val vignette: Float = 0f)

/**
 * The drawing list of the whole video, computed by the app (src/features/studio/bake.ts) with the SAME functions that draw the
 * preview. This side knows no transition and no effect: it only draws what the list says, so preview and file cannot differ.
 * One frame = [number of layers, then STRIDE numbers per layer]. Units: a frame of FW x FH, origin in its centre, y down.
 */
class DrawList(data: String, val fps: Int) {
  private val f: FloatBuffer = ByteBuffer.wrap(Base64.decode(data, Base64.DEFAULT)).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer()
  private val at: IntArray
  init {
    val list = ArrayList<Int>(); var p = 0
    while (p < f.limit()) { list.add(p); p += 1 + f.get(p).toInt() * STRIDE }
    at = list.toIntArray()
  }
  val frames get() = at.size
  fun layers(timeUs: Long): Pair<Int, Int> {
    if (at.isEmpty()) return 0 to 0
    val i = ((timeUs * fps + 500_000) / 1_000_000).toInt().coerceIn(0, at.size - 1)
    return (at[i] + 1) to f.get(at[i]).toInt()
  }
  operator fun get(i: Int) = f.get(i)
  companion object { const val STRIDE = 17; const val FW = 360f; const val FH = 640f }
}

/** `aspects`: width/height of the input video(s). Two = a duet: the input holds the first in its left and the second in its right half. */
@UnstableApi
class StudioEffect(private val list: DrawList, private val bitmaps: List<String>, private val look: Look, private val w: Int, private val h: Int, private val aspects: List<Float>) : GlEffect {
  override fun toGlShaderProgram(context: Context, useHdr: Boolean): GlShaderProgram = StudioProgram(context, useHdr, list, bitmaps, look, w, h, aspects)
}

@UnstableApi
private class StudioProgram(private val ctx: Context, useHdr: Boolean, private val list: DrawList, private val uris: List<String>, private val look: Look,
  private val w: Int, private val h: Int, private val aspects: List<Float>) : BaseGlShaderProgram(useHdr, 1) {
  private val prog: Int
  private val quad: FloatBuffer = ByteBuffer.allocateDirect(32).order(ByteOrder.nativeOrder()).asFloatBuffer().apply { put(floatArrayOf(-.5f, -.5f, .5f, -.5f, -.5f, .5f, .5f, .5f)); position(0) }
  private val u = HashMap<String, Int>()
  private class Tex(val id: Int, val aspect: Float, var used: Long)
  private val texs = HashMap<Int, Tex>()
  private val small = IntArray(2) // texture + framebuffer for the blurred background
  private var tick = 0L

  init {
    try {
      prog = link(VERTEX, FRAGMENT)
      for (n in listOf("uH", "uBox", "uUv", "uMode", "uTex", "uOpacity", "uBlur", "uLook", "uTint", "uVig", "uColor", "uRadius", "uFlip")) u[n] = GLES20.glGetUniformLocation(prog, n)
      GLES20.glGenTextures(1, small, 0)
      GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, small[0]); params()
      GLES20.glTexImage2D(GLES20.GL_TEXTURE_2D, 0, GLES20.GL_RGBA, SW, SH, 0, GLES20.GL_RGBA, GLES20.GL_UNSIGNED_BYTE, null)
      GLES20.glGenFramebuffers(1, small, 1)
      GlUtil.checkGlError()
    } catch (e: Exception) { throw VideoFrameProcessingException(e) }
  }

  override fun configure(inputWidth: Int, inputHeight: Int) = Size(w, h)

  override fun drawFrame(inputTexId: Int, presentationTimeUs: Long) {
    try {
      tick++
      val (start, n) = list.layers(presentationTimeUs)
      GLES20.glUseProgram(prog)
      val pos = GLES20.glGetAttribLocation(prog, "aPos")
      GLES20.glBindBuffer(GLES20.GL_ARRAY_BUFFER, 0)
      GLES20.glEnableVertexAttribArray(pos)
      GLES20.glVertexAttribPointer(pos, 2, GLES20.GL_FLOAT, false, 0, quad)
      GLES20.glEnable(GLES20.GL_BLEND)
      GLES20.glBlendFunc(GLES20.GL_ONE, GLES20.GL_ONE_MINUS_SRC_ALPHA)
      GLES20.glClearColor(0f, 0f, 0f, 1f); GLES20.glClear(GLES20.GL_COLOR_BUFFER_BIT)
      for (k in 0 until n) layer(start + k * DrawList.STRIDE, inputTexId)
      GLES20.glDisable(GLES20.GL_BLEND)
      if (tick % 15 == 1L) probe(inputTexId, presentationTimeUs, n)
      GLES20.glDisableVertexAttribArray(pos)
      GlUtil.checkGlError()
    } catch (e: Exception) { throw VideoFrameProcessingException(e, presentationTimeUs) }
  }

  private fun probe(input: Int, t: Long, n: Int) {
    val b = ByteBuffer.allocateDirect(4); GLES20.glReadPixels(w / 2, h / 2, 1, 1, GLES20.GL_RGBA, GLES20.GL_UNSIGNED_BYTE, b)
    val back = IntArray(1); GLES20.glGetIntegerv(GLES20.GL_FRAMEBUFFER_BINDING, back, 0)
    val f = IntArray(1); GLES20.glGenFramebuffers(1, f, 0); GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, f[0])
    GLES20.glFramebufferTexture2D(GLES20.GL_FRAMEBUFFER, GLES20.GL_COLOR_ATTACHMENT0, GLES20.GL_TEXTURE_2D, input, 0)
    val a = ByteBuffer.allocateDirect(4); GLES20.glReadPixels(50, 50, 1, 1, GLES20.GL_RGBA, GLES20.GL_UNSIGNED_BYTE, a)
    GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, back[0]); GLES20.glDeleteFramebuffers(1, f, 0)
    fun s(x: ByteBuffer) = (0..3).joinToString(",") { (x.get(it).toInt() and 255).toString() }
    android.util.Log.i("STUDIO", "probe ${hashCode()} t=$t layers=$n in=${s(a)} out=${s(b)}")
  }
  private fun layer(p: Int, input: Int) {
    val kind = list[p].toInt(); val t = list[p + 1].toInt(); val opacity = list[p + 2]
    val m = FloatArray(9) { list[p + 4 + it] }
    val extra = list[p + 13]; var bw = list[p + 14]; var bh = list[p + 15]; val radius = list[p + 16]
    if (kind == 3) { // plain colour over everything
      set(ID, DrawList.FW, DrawList.FH, 0f, 0f, 1f, 1f, 3f, opacity)
      GLES20.glUniform3f(u["uColor"]!!, m[0], m[1], m[2]); draw(); return
    }
    if (kind == 4) { // cinema bars
      GLES20.glUniform3f(u["uColor"]!!, 0f, 0f, 0f)
      val bar = DrawList.FH * extra
      for (y in floatArrayOf(-(DrawList.FH - bar) / 2, (DrawList.FH - bar) / 2)) { set(floatArrayOf(1f, 0f, 0f, 0f, 1f, y, 0f, 0f, 1f), DrawList.FW, bar, 0f, 0f, 1f, 1f, 3f, opacity); draw() }
      return
    }
    val video = t < 0
    val two = aspects.size > 1
    val bmp = if (video) null else (tex(t) ?: return)
    val id = bmp?.id ?: input
    val aspect = bmp?.aspect ?: aspects.getOrElse(-1 - t) { aspects[0] }
    val cellX = if (video && two && t == -2) 0.5f else 0f
    val cellW = if (video && two) 0.5f else 1f
    var sx = 1f; var sy = 1f
    if (kind != 2) {
      val box = bw / bh
      if (kind == 1) { if (aspect > box) bh = bw / aspect else bw = bh * aspect }
      else if (aspect > box) sx = box / aspect else sy = aspect / box
    }
    // A hair inside its own cell, otherwise the neighbour bleeds in at the edge.
    val inset = if (cellW < 1f) 0.001f else 0f
    val ux = cellX + inset; val uw = cellW - 2 * inset
    GLES20.glActiveTexture(GLES20.GL_TEXTURE0)
    GLES20.glUniform1i(u["uTex"]!!, 0)
    if (kind == 5) {
      // Background: the picture shrunk to a few pixels, then stretched over the frame.
      val back = IntArray(1); GLES20.glGetIntegerv(GLES20.GL_FRAMEBUFFER_BINDING, back, 0)
      val view = IntArray(4); GLES20.glGetIntegerv(GLES20.GL_VIEWPORT, view, 0)
      GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, small[1])
      GLES20.glFramebufferTexture2D(GLES20.GL_FRAMEBUFFER, GLES20.GL_COLOR_ATTACHMENT0, GLES20.GL_TEXTURE_2D, small[0], 0)
      GLES20.glViewport(0, 0, SW, SH)
      GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, id)
      set(ID, DrawList.FW, DrawList.FH, ux, uw, sx, sy, 0f, 1f, video); GLES20.glUniform2f(u["uBlur"]!!, 0.03f * uw, 0.02f); draw()
      GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, back[0])
      GLES20.glViewport(view[0], view[1], view[2], view[3])
      GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, small[0])
      set(ID, DrawList.FW, DrawList.FH, 0f, 1f, 1f, 1f, 0f, opacity, true); GLES20.glUniform2f(u["uBlur"]!!, 0.05f, 0.03f); draw()
      GLES20.glUniform3f(u["uColor"]!!, 0f, 0f, 0f); set(ID, DrawList.FW, DrawList.FH, 0f, 1f, 1f, 1f, 3f, extra); draw()
      return
    }
    GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, id)
    set(m, bw, bh, ux, uw, sx, sy, if (kind == 2) 2f else 0f, opacity, video)
    val blur = list[p + 3]
    GLES20.glUniform2f(u["uBlur"]!!, blur / bw * sx * uw, blur / bh * sy)
    GLES20.glUniform1f(u["uRadius"]!!, radius)
    if (kind != 2) {
      GLES20.glUniform3f(u["uLook"]!!, look.b, look.c, look.s)
      GLES20.glUniform4f(u["uTint"]!!, look.tint[0], look.tint[1], look.tint[2], look.tint[3])
      GLES20.glUniform1f(u["uVig"]!!, look.vignette)
    }
    draw()
  }

  private fun set(m: FloatArray, bw: Float, bh: Float, ux: Float, uw: Float, sx: Float, sy: Float, mode: Float, opacity: Float, flip: Boolean = false) {
    GLES20.glUniformMatrix3fv(u["uH"]!!, 1, false, floatArrayOf(m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]), 0)
    GLES20.glUniform2f(u["uBox"]!!, bw, bh)
    GLES20.glUniform4f(u["uUv"]!!, ux + uw / 2, 0.5f, sx * uw, sy)
    GLES20.glUniform1f(u["uMode"]!!, mode); GLES20.glUniform1f(u["uOpacity"]!!, opacity); GLES20.glUniform1f(u["uFlip"]!!, if (flip) 1f else 0f)
    GLES20.glUniform2f(u["uBlur"]!!, 0f, 0f); GLES20.glUniform1f(u["uRadius"]!!, 0f)
    GLES20.glUniform3f(u["uLook"]!!, 1f, 1f, 1f); GLES20.glUniform4f(u["uTint"]!!, 0f, 0f, 0f, 0f); GLES20.glUniform1f(u["uVig"]!!, 0f)
  }
  private fun draw() = GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, 0, 4)

  /** Photos and text pictures are loaded when first needed; only a few stay in memory. */
  private fun tex(i: Int): Tex? {
    texs[i]?.let { it.used = tick; return it }
    val bmp = load(uris.getOrNull(i) ?: return null) ?: return null
    if (texs.size >= 12) texs.minByOrNull { it.value.used }?.let { GLES20.glDeleteTextures(1, intArrayOf(it.value.id), 0); texs.remove(it.key) }
    val id = IntArray(1); GLES20.glGenTextures(1, id, 0)
    GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, id[0]); params()
    GLUtils.texImage2D(GLES20.GL_TEXTURE_2D, 0, bmp, 0)
    val t = Tex(id[0], bmp.width.toFloat() / bmp.height, tick); bmp.recycle(); texs[i] = t
    return t
  }
  private fun load(uri: String): Bitmap? = Pictures.load(ctx, uri, maxOf(w, h))

  private fun params() {
    for ((k, v) in listOf(GLES20.GL_TEXTURE_MIN_FILTER to GLES20.GL_LINEAR, GLES20.GL_TEXTURE_MAG_FILTER to GLES20.GL_LINEAR, GLES20.GL_TEXTURE_WRAP_S to GLES20.GL_CLAMP_TO_EDGE, GLES20.GL_TEXTURE_WRAP_T to GLES20.GL_CLAMP_TO_EDGE)) GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, k, v)
  }
  private fun link(v: String, f: String): Int {
    fun sh(type: Int, src: String): Int {
      val s = GLES20.glCreateShader(type); GLES20.glShaderSource(s, src); GLES20.glCompileShader(s)
      val ok = IntArray(1); GLES20.glGetShaderiv(s, GLES20.GL_COMPILE_STATUS, ok, 0)
      if (ok[0] == 0) throw IllegalStateException("shader: ${GLES20.glGetShaderInfoLog(s)}")
      return s
    }
    val p = GLES20.glCreateProgram()
    GLES20.glAttachShader(p, sh(GLES20.GL_VERTEX_SHADER, v)); GLES20.glAttachShader(p, sh(GLES20.GL_FRAGMENT_SHADER, f)); GLES20.glLinkProgram(p)
    val ok = IntArray(1); GLES20.glGetProgramiv(p, GLES20.GL_LINK_STATUS, ok, 0)
    if (ok[0] == 0) throw IllegalStateException("program: ${GLES20.glGetProgramInfoLog(p)}")
    return p
  }

  override fun release() {
    super.release()
    GLES20.glDeleteProgram(prog)
    texs.values.forEach { GLES20.glDeleteTextures(1, intArrayOf(it.id), 0) }; texs.clear()
    GLES20.glDeleteTextures(1, small, 0); GLES20.glDeleteFramebuffers(1, small, 1)
  }

  companion object {
    const val SW = 45; const val SH = 80
    val ID = floatArrayOf(1f, 0f, 0f, 0f, 1f, 0f, 0f, 0f, 1f)
    const val VERTEX = """
attribute vec2 aPos;
uniform mat3 uH; uniform vec2 uBox; uniform vec4 uUv; uniform float uFlip;
varying vec2 vUv; varying vec2 vBox;
void main() {
  vec3 p = uH * vec3(aPos * uBox, 1.0);
  gl_Position = vec4(p.x / 180.0, -p.y / 320.0, 0.0, p.z);
  vec2 t = uUv.xy + aPos * uUv.zw;
  vUv = vec2(t.x, mix(t.y, 1.0 - t.y, uFlip));
  vBox = aPos * uBox;
}"""
    const val FRAGMENT = """
precision highp float;
uniform sampler2D uTex; uniform vec2 uBox; uniform float uMode; uniform float uOpacity; uniform vec2 uBlur;
uniform vec3 uLook; uniform vec4 uTint; uniform float uVig; uniform vec3 uColor; uniform float uRadius;
varying vec2 vUv; varying vec2 vBox;
vec4 pick() {
  if (uBlur.x + uBlur.y < 0.0005) return texture2D(uTex, vUv);
  vec4 s = texture2D(uTex, vUv) * 2.0; float n = 2.0;
  for (int r = 1; r <= 3; r++) for (int i = 0; i < 8; i++) {
    float a = (float(i) + 0.5 * float(r)) * 0.7853982;
    s += texture2D(uTex, vUv + vec2(cos(a), sin(a)) * uBlur * (float(r) / 3.0)); n += 1.0;
  }
  return s / n;
}
void main() {
  if (uMode > 2.5) { gl_FragColor = vec4(uColor * uOpacity, uOpacity); return; }
  vec4 c = pick();
  if (uMode > 1.5) { gl_FragColor = c * uOpacity; return; }
  vec3 o = clamp(c.rgb * uLook.x, 0.0, 1.0);
  o = clamp((o - 0.5) * uLook.y + 0.5, 0.0, 1.0);
  o = clamp(mix(vec3(dot(o, vec3(0.2126, 0.7152, 0.0722))), o, uLook.z), 0.0, 1.0);
  o = mix(o, uTint.rgb, uTint.a);
  if (uVig > 0.0) o *= 1.0 - uVig * 0.75 * smoothstep(0.45, 1.0, length(vBox / uBox) * 1.42);
  float a = uOpacity;
  if (uRadius > 0.0) {
    vec2 q = abs(vBox) - uBox * 0.5 + uRadius;
    a *= 1.0 - smoothstep(uRadius - 0.8, uRadius + 0.2, length(max(q, 0.0)));
  }
  gl_FragColor = vec4(o * a, a);
}"""
  }
}

object Pictures {
  fun load(ctx: Context, uri: String, max: Int): Bitmap? {
    fun open() = if (uri.startsWith("http")) java.net.URL(uri).openStream() else ctx.contentResolver.openInputStream(Uri.parse(uri))
    val o = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    (open() ?: return null).use { BitmapFactory.decodeStream(it, null, o) } // answers null by design, fills o
    if (o.outWidth <= 0) return null
    var k = 1; while (maxOf(o.outWidth, o.outHeight) / (k * 2) >= max) k *= 2
    val b = open()?.use { BitmapFactory.decodeStream(it, null, BitmapFactory.Options().apply { inSampleSize = k }) } ?: return null
    // Camera photos carry their rotation in EXIF.
    val turn = try { open()?.use { android.media.ExifInterface(it).getAttributeInt(android.media.ExifInterface.TAG_ORIENTATION, 1) } } catch (_: Exception) { 1 }
    val deg = when (turn) { 3 -> 180f; 6 -> 90f; 8 -> 270f; else -> 0f }
    return if (deg == 0f) b else Bitmap.createBitmap(b, 0, 0, b.width, b.height, android.graphics.Matrix().apply { postRotate(deg) }, true)
  }
}
