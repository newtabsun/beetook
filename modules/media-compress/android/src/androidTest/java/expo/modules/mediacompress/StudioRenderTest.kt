package expo.modules.mediacompress

import android.graphics.Bitmap
import android.graphics.Color
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.util.Base64
import android.util.Log
import androidx.media3.common.util.UnstableApi
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.math.abs

/** Renders real files with drawing lists made by src/features/studio and looks at the pixels. */
@UnstableApi
@RunWith(AndroidJUnit4::class)
class StudioRenderTest {
  private val ins = InstrumentationRegistry.getInstrumentation()
  private val ctx = ins.targetContext
  private fun log(s: String) = Log.i("STUDIO", s)

  private fun asset(n: String): String {
    val f = File(ctx.cacheDir, n); ins.context.assets.open(n).use { i -> f.outputStream().use { i.copyTo(it) } }
    return Uri.fromFile(f).toString()
  }
  private fun plain(v: Any?): Any? = when (v) {
    is JSONObject -> v.keys().asSequence().associateWith { plain(v.get(it)) }
    is JSONArray -> (0 until v.length()).map { plain(v.get(it)) }
    JSONObject.NULL -> null
    else -> v
  }
  @Suppress("UNCHECKED_CAST") private fun spec(n: String) = plain(JSONObject(ins.context.assets.open("$n.json").bufferedReader().readText())) as Map<String, Any?>
  private fun video(s: Map<String, Any?>, file: String) = mapOf("uri" to asset(file), "audio" to true, "clips" to s["clips"])

  private fun run(name: String, s: Map<String, Any?>): String {
    val l = CountDownLatch(1); var out: String? = null; var err: Throwable? = null; val t0 = System.currentTimeMillis()
    StudioRender.render(ctx, s, {}) { o, e -> out = o; err = e; l.countDown() }
    assertTrue("$name: timeout", l.await(240, TimeUnit.SECONDS))
    err?.let { Log.e("STUDIO", "$name failed: ${why(it)}", it); throw AssertionError("$name: ${why(it)}", it) }
    log("$name done in ${System.currentTimeMillis() - t0} ms, ${File(Uri.parse(out!!).path!!).length()} bytes")
    return out!!
  }
  private fun length(name: String, uri: String, sec: Double, audio: Boolean) {
    val f = StudioRender.facts(ctx, uri); log("$name: ${f.w}x${f.h} ${f.ms} ms audio=${f.audio}")
    assertTrue("$name length ${f.ms}", abs(f.ms / 1000.0 - sec) < 0.15); assertTrue("$name audio", f.audio == audio)
  }
  private val bad = ArrayList<String>()
  private fun look(name: String, uri: String, t: Double, vararg want: Triple<Int, Int, Int>) {
    val r = MediaMetadataRetriever(); r.setDataSource(ctx, Uri.parse(uri))
    val b: Bitmap = r.getFrameAtTime((t * 1e6).toLong(), MediaMetadataRetriever.OPTION_CLOSEST)!!; r.release()
    for ((x, y, c) in want) {
      val p = b.getPixel(x * b.width / 360, y * b.height / 640)
      val far = maxOf(abs(Color.red(p) - Color.red(c)), abs(Color.green(p) - Color.green(c)), abs(Color.blue(p) - Color.blue(c)))
      val line = "$name t=$t ($x,$y) got ${Integer.toHexString(p and 0xffffff)} want ${Integer.toHexString(c and 0xffffff)} ${if (far < 60) "ok" else "WRONG"}"
      log(line); if (far >= 60) bad.add(line)
    }
  }
  private fun end() = assertTrue(bad.joinToString("\n"), bad.isEmpty())
  private val white = Color.WHITE; private val black = Color.BLACK; private val yellow = Color.YELLOW; private val magenta = Color.MAGENTA; private val cyan = Color.CYAN; private val orange = Color.rgb(255, 165, 0)

  @Test fun cuts() {
    val s = spec("cuts"); val o = run("cuts", s + mapOf("video" to video(s, "a.mp4"), "bitmaps" to listOf(asset("mark.png"))))
    length("cuts", o, 3.0, true)
    look("cuts", o, 0.5, Triple(180, 320, Color.BLUE), Triple(40, 40, white), Triple(300, 600, Color.BLUE))
    look("cuts", o, 1.3, Triple(180, 320, white), Triple(100, 320, Color.BLUE))
    look("cuts", o, 2.1, Triple(100, 320, black), Triple(330, 320, Color.GREEN))
    look("cuts", o, 2.6, Triple(180, 320, Color.GREEN), Triple(180, 12, black), Triple(180, 628, black))
    end()
  }
  /** Same drawing list, other clips: tells apart what breaks when a clip follows another one. */
  @Test fun clipVariants() {
    fun c(s: Double, e: Double, sp: Double) = mapOf("s" to s, "e" to e, "sp" to sp, "vol" to 1.0)
    val k = spec("cuts"); val g = Color.GREEN
    for ((n, clips) in listOf("plain" to listOf(c(4.0, 6.0, 1.0), c(2.0, 3.0, 1.0)), "fast" to listOf(c(2.0, 4.0, 2.0)), "fast-first" to listOf(c(4.0, 6.0, 1.0), c(2.0, 4.0, 2.0)), "slow" to listOf(c(4.0, 6.0, 1.0), c(2.0, 2.5, 0.5)))) {
      val one = clips.size == 1
      val o = run(n, (if (one) spec("look") - "look" else k) + mapOf("video" to mapOf("uri" to asset("a.mp4"), "audio" to (n != "fast-first"), "clips" to clips), "bitmaps" to listOf(asset("mark.png"))))
      if (one) look(n, o, 0.6, Triple(180, 320, g)) else { look(n, o, 0.5, Triple(180, 320, Color.BLUE)); look(n, o, 2.6, Triple(180, 320, g)) }
    }
    end()
  }
  @Test fun look() {
    val s = spec("look"); val o = run("look", s + mapOf("video" to video(s, "a.mp4"), "music" to mapOf("uri" to asset("m.m4a"), "start" to 0.5, "vol" to 0.6, "fade" to 0.4)))
    length("look", o, 1.0, true)
    look("look", o, 0.5, Triple(320, 40, white), Triple(40, 40, Color.rgb(154, 27, 27)), Triple(180, 320, Color.rgb(154, 27, 27)))
    end()
  }
  @Test fun photos() {
    val s = spec("photos"); val o = run("photos", s + mapOf("bitmaps" to listOf("cyan", "orange", "white").map { asset("p-$it.jpg") } + asset("mark.png"), "music" to mapOf("uri" to asset("m.m4a"), "start" to 7.0, "vol" to 1.0, "loop" to true)))
    length("photos", o, 3.0, true)
    look("photos", o, 0.5, Triple(180, 320, white), Triple(50, 500, cyan))
    look("photos", o, 1.2, Triple(60, 500, cyan), Triple(340, 500, orange))
    look("photos", o, 1.7, Triple(50, 500, orange)); look("photos", o, 2.8, Triple(50, 500, white))
    end()
  }
  @Test fun duetSide() {
    val s = spec("side"); val o = run("side", s + mapOf("video" to video(s, "a.mp4"), "duet" to mapOf("uri" to asset("b.mp4"), "vol" to 1.0)))
    length("side", o, 3.0, true)
    look("side", o, 1.0, Triple(90, 320, Color.RED), Triple(20, 180, white), Triple(220, 320, yellow), Triple(320, 320, magenta), Triple(90, 60, black))
    look("side", o, 2.5, Triple(90, 320, Color.GREEN), Triple(220, 320, yellow))
    end()
  }
  @Test fun duetFloating() {
    val s = spec("pip"); val o = run("pip", s + mapOf("video" to video(s, "a.mp4"), "duet" to mapOf("uri" to asset("b.mp4"), "vol" to 0.5)))
    length("pip", o, 3.0, true)
    look("pip", o, 1.0, Triple(180, 400, Color.RED), Triple(40, 40, white), Triple(215, 104, yellow), Triple(290, 104, magenta))
    end()
  }
  @Test fun fit() {
    val s = spec("fit"); val o = run("fit", s + mapOf("video" to video(s, "b.mp4")))
    length("fit", o, 1.0, true)
    look("fit", o, 0.5, Triple(60, 320, yellow), Triple(300, 320, magenta), Triple(20, 60, Color.rgb(166, 166, 0)), Triple(340, 60, Color.rgb(166, 0, 166)))
    end()
  }
  @Test fun joinAndLoudness() {
    val l = CountDownLatch(1); var out: Map<String, Any>? = null; var err: Throwable? = null
    StudioRender.join(ctx, listOf(mapOf("uri" to asset("a.mp4")), mapOf("uri" to asset("p-orange.jpg"), "photo" to true, "sec" to 1.5), mapOf("uri" to asset("b.mp4"))), {}) { o, e -> out = o; err = e; l.countDown() }
    assertTrue("join: timeout", l.await(240, TimeUnit.SECONDS)); err?.let { Log.e("STUDIO", "join failed", it); throw AssertionError("join: ${why(it)}", it) }
    val u = out!!["uri"] as String; log("join lengths ${out!!["lengths"]}")
    length("join", u, 11.5, true)
    look("join", u, 1.0, Triple(180, 320, Color.RED)); look("join", u, 6.8, Triple(180, 320, orange)); look("join", u, 9.0, Triple(60, 320, yellow), Triple(60, 60, black))
    val m = StudioRender.loudness(ctx, asset("m.m4a"), 60.0)
    val f = ByteBuffer.wrap(Base64.decode(m["low"] as String, Base64.DEFAULT)).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer(); val v = FloatArray(f.limit()) { f.get(it) }
    log("loudness ${v.size} values: ${v.take(60).joinToString(" ") { "%.2f".format(it) }}")
    assertTrue("loudness size ${v.size}", v.size in 390..415)
    assertTrue("beat every 25 values", v.slice(100..104).max() > 2 * v.slice(118..122).max())
    end()
  }
}
