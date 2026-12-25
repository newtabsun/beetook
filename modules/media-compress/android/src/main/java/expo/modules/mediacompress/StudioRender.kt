package expo.modules.mediacompress

import android.content.Context
import android.graphics.Bitmap
import android.media.AudioFormat
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.util.Base64
import androidx.media3.common.C
import androidx.media3.common.Effect
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.OverlaySettings
import androidx.media3.common.VideoCompositorSettings
import androidx.media3.common.audio.AudioProcessor
import androidx.media3.common.audio.ChannelMixingAudioProcessor
import androidx.media3.common.audio.ChannelMixingMatrix
import androidx.media3.common.audio.DefaultGainProvider
import androidx.media3.common.audio.GainProcessor
import androidx.media3.common.audio.SpeedChangingAudioProcessor
import androidx.media3.common.audio.SpeedProvider
import androidx.media3.common.util.Size
import androidx.media3.common.util.UnstableApi
import androidx.media3.effect.FrameDropEffect
import androidx.media3.effect.Presentation
import androidx.media3.effect.StaticOverlaySettings
import androidx.media3.effect.TimestampAdjustment
import androidx.media3.transformer.Composition
import androidx.media3.transformer.DefaultEncoderFactory
import androidx.media3.transformer.EditedMediaItem
import androidx.media3.transformer.EditedMediaItemSequence
import androidx.media3.transformer.Effects
import androidx.media3.transformer.ExportException
import androidx.media3.transformer.ExportResult
import androidx.media3.transformer.ProgressHolder
import androidx.media3.transformer.Transformer
import androidx.media3.transformer.VideoEncoderSettings
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.sqrt

class MediaFacts(val w: Int, val h: Int, val ms: Long, val audio: Boolean, val fps: Double = 0.0)

/** Turns an edited post into ONE MP4: cuts, order, speed, transitions, effects, text, stickers, duet partner, colours, sound. */
@UnstableApi
object StudioRender {
  private val main = Handler(Looper.getMainLooper())
  private var running: Transformer? = null

  fun facts(ctx: Context, uri: String): MediaFacts {
    val r = MediaMetadataRetriever()
    try {
      if (uri.startsWith("http")) r.setDataSource(uri, HashMap()) else r.setDataSource(ctx, Uri.parse(uri))
      fun n(k: Int) = r.extractMetadata(k)?.toLongOrNull() ?: 0L
      var w = n(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH).toInt(); var h = n(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT).toInt()
      if (n(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION) % 180 == 90L) { val t = w; w = h; h = t }
      val ms = n(MediaMetadataRetriever.METADATA_KEY_DURATION)
      val count = if (android.os.Build.VERSION.SDK_INT >= 28) n(MediaMetadataRetriever.METADATA_KEY_VIDEO_FRAME_COUNT) else 0L
      return MediaFacts(w, h, ms, r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_HAS_AUDIO) != null, if (ms > 0) count * 1000.0 / ms else 0.0)
    } finally { try { r.release() } catch (_: Exception) {} }
  }

  private fun num(v: Any?, d: Double) = (v as? Number)?.toDouble() ?: d
  /** 60 fps or sped-up video: every second (third ...) frame is enough. By count, because media3's default dropper runs out of textures in a duet. */
  private fun drop(from: Double, to: Int): List<Effect> = if (Math.round(from / to) >= 2) listOf(FrameDropEffect.createSimpleFrameDropEffect(from.toFloat(), to.toFloat())) else emptyList()
  @Suppress("UNCHECKED_CAST") private fun map(v: Any?) = v as? Map<String, Any?>
  private fun gain(v: Double): List<AudioProcessor> = if (v == 1.0) emptyList() else listOf(ChannelMixingAudioProcessor().apply {
    putChannelMixingMatrix(ChannelMixingMatrix.create(1, 1).scaleBy(v.toFloat()))
    putChannelMixingMatrix(ChannelMixingMatrix.create(2, 2).scaleBy(v.toFloat()))
  })
  private fun clip(uri: String, s: Double, e: Double) = MediaItem.Builder().setUri(Uri.parse(uri)).setClippingConfiguration(
    MediaItem.ClippingConfiguration.Builder().setStartPositionMs((s * 1000).toLong()).setEndPositionMs((e * 1000).toLong()).build()).build()

  /** A small black picture: the time base of a post that has no video of its own (photos). */
  private fun black(ctx: Context): String {
    val f = File(ctx.cacheDir, "bee-black.jpg")
    if (!f.exists()) { val b = Bitmap.createBitmap(90, 160, Bitmap.Config.ARGB_8888).apply { eraseColor(-0x1000000) }; f.outputStream().use { b.compress(Bitmap.CompressFormat.JPEG, 90, it) } }
    return Uri.fromFile(f).toString()
  }
  private fun still(uri: String, sec: Double, fps: Int) = EditedMediaItem.Builder(MediaItem.Builder().setUri(Uri.parse(uri)).setMimeType(MimeTypes.IMAGE_JPEG).setImageDurationMs((sec * 1000).toLong()).build()).setFrameRate(fps)

  fun render(ctx: Context, spec: Map<String, Any?>, onProgress: (Int) -> Unit, done: (String?, Throwable?) -> Unit) {
    main.post {
      try {
        val w = num(spec["w"], 720.0).toInt(); val h = num(spec["h"], 1280.0).toInt(); val fps = num(spec["fps"], 30.0).toInt()
        val dur = num(spec["dur"], 0.0)
        if (dur <= 0.1) throw IllegalArgumentException("Nothing to render")
        val video = map(spec["video"]); val duet = map(spec["duet"]); val music = map(spec["music"])
        val lk = map(spec["look"])
        val look = if (lk == null) Look() else Look(num(lk["b"], 1.0).toFloat(), num(lk["c"], 1.0).toFloat(), num(lk["s"], 1.0).toFloat(),
          (lk["tint"] as? List<*>)?.map { num(it, 0.0).toFloat() }?.toFloatArray()?.takeIf { it.size == 4 } ?: floatArrayOf(0f, 0f, 0f, 0f), num(lk["vignette"], 0.0).toFloat())
        val aspects = ArrayList<Float>()
        val sequences = ArrayList<EditedMediaItemSequence>()
        // In a duet both videos are put side by side in one double-wide picture; the drawing step takes them apart again.
        val cell: List<Effect> = if (duet != null) listOf(Presentation.createForWidthAndHeight(w, h, Presentation.LAYOUT_STRETCH_TO_FIT)) else emptyList()
        if (video != null) {
          val uri = video["uri"] as String
          val f = facts(ctx, uri); aspects.add(if (f.h > 0) f.w.toFloat() / f.h else 0.5625f)
          val keep = video["audio"] as? Boolean ?: true
          var begin = 0L // where the clip starts in the finished video
          val items = (video["clips"] as List<*>).mapNotNull { map(it) }.map { c ->
            val sp = num(c["sp"], 1.0); val s0 = num(c["s"], 0.0); val s1 = num(c["e"], 0.0)
            val sound = ArrayList<AudioProcessor>(); val picture = ArrayList<Effect>()
            if (sp != 1.0) {
              // Not EditedMediaItem.setSpeed: media3 1.9.0 applies it to the time since the start of the whole video, so a fast clip
              // that is not the first one lands on top of the clips before it.
              val at = begin
              val p = object : SpeedProvider { override fun getSpeed(timeUs: Long) = sp.toFloat(); override fun getNextSpeedChangeTimeUs(timeUs: Long) = C.TIME_UNSET }
              sound.add(SpeedChangingAudioProcessor(p))
              picture.add(TimestampAdjustment({ t, out -> out.onTimestamp(at + ((t - at) / sp).toLong()) }, p))
            }
            begin += ((s1 - s0) * 1e6 / sp).toLong()
            EditedMediaItem.Builder(clip(uri, s0, s1)).setRemoveAudio(!keep || !f.audio)
              .setEffects(Effects(sound + gain(num(c["vol"], 1.0)), picture + drop(f.fps * sp, fps) + cell)).build()
          }
          sequences.add(if (keep && f.audio) EditedMediaItemSequence.withAudioAndVideoFrom(items) else EditedMediaItemSequence.withVideoFrom(items))
        } else {
          aspects.add(0.5625f)
          sequences.add(EditedMediaItemSequence.withVideoFrom(listOf(still(black(ctx), dur, fps).build())))
        }
        if (duet != null) {
          val uri = duet["uri"] as String
          val f = facts(ctx, uri); aspects.add(if (f.h > 0) f.w.toFloat() / f.h else 0.5625f)
          val end = if (f.ms > 0) minOf(dur, f.ms / 1000.0) else dur
          val vol = num(duet["vol"], 1.0)
          val item = EditedMediaItem.Builder(clip(uri, 0.0, end)).setRemoveAudio(!f.audio || vol <= 0.0).setEffects(Effects(gain(vol), drop(f.fps, fps) + cell)).build()
          sequences.add(if (f.audio && vol > 0.0) EditedMediaItemSequence.withAudioAndVideoFrom(listOf(item)) else EditedMediaItemSequence.withVideoFrom(listOf(item)))
        }
        if (music != null) {
          val uri = music["uri"] as String
          val total = facts(ctx, uri).ms / 1000.0
          val vol = num(music["vol"], 1.0); val fade = num(music["fade"], 0.0); val loop = music["loop"] as? Boolean ?: true
          var from = num(music["start"], 0.0).coerceAtLeast(0.0); if (total > 0 && from >= total - 0.2) from = 0.0
          var left = minOf(dur, num(music["max"], dur))
          val items = ArrayList<EditedMediaItem>()
          // The sound is repeated by hand, so its last piece ends exactly with the picture and can be faded out.
          while (left > 0.05 && items.size < 200) {
            val len = if (total > 0) minOf(left, total - from) else left
            if (len < 0.05) break
            left -= len
            val last = left <= 0.05 || !loop
            val fx = ArrayList<AudioProcessor>()
            if (last && fade > 0.0) { val fd = minOf(fade, len); fx.add(GainProcessor(DefaultGainProvider.Builder(1f).addFadeAt(((len - fd) * 1e6).toLong(), (fd * 1e6).toLong(), DefaultGainProvider.FADE_OUT_LINEAR).build())) }
            fx.addAll(gain(vol))
            items.add(EditedMediaItem.Builder(clip(uri, from, from + len)).setRemoveVideo(true).setEffects(Effects(fx, emptyList())).build())
            from = 0.0
            if (last) break
          }
          if (items.isNotEmpty()) sequences.add(EditedMediaItemSequence.withAudioFrom(items))
        }
        @Suppress("UNCHECKED_CAST")
        val effect = StudioEffect(DrawList(spec["frames"] as String, fps), (spec["bitmaps"] as? List<String>).orEmpty(), look, w, h, aspects)
        val comp = Composition.Builder(sequences).setEffects(Effects(emptyList(), listOf<Effect>(effect))).setHdrMode(Composition.HDR_MODE_TONE_MAP_HDR_TO_SDR_USING_OPEN_GL)
        if (duet != null) comp.setVideoCompositorSettings(object : VideoCompositorSettings {
          override fun getOutputSize(inputSizes: List<Size>) = Size(w * 2, h)
          override fun getOverlaySettings(inputId: Int, presentationTimeUs: Long): OverlaySettings = StaticOverlaySettings.Builder().setBackgroundFrameAnchor(if (inputId == 0) -0.5f else 0.5f, 0f).build()
        })
        export(ctx, comp.build(), num(spec["bitrate"], 3_500_000.0).toInt(), onProgress, done)
      } catch (t: Throwable) { done(null, t) }
    }
  }

  private fun export(ctx: Context, comp: Composition, bitrate: Int, onProgress: (Int) -> Unit, done: (String?, Throwable?) -> Unit) {
    val out = File(ctx.cacheDir, "bee-s-${System.nanoTime()}.mp4")
    var over = false
    val t = Transformer.Builder(ctx).setVideoMimeType(MimeTypes.VIDEO_H264).setAudioMimeType(MimeTypes.AUDIO_AAC)
      .setEncoderFactory(DefaultEncoderFactory.Builder(ctx).setRequestedVideoEncoderSettings(VideoEncoderSettings.Builder().setBitrate(bitrate).build()).build())
      .addListener(object : Transformer.Listener {
        override fun onCompleted(composition: Composition, exportResult: ExportResult) { over = true; running = null; done("file://${out.absolutePath}", null) }
        override fun onError(composition: Composition, exportResult: ExportResult, exportException: ExportException) { over = true; running = null; out.delete(); done(null, exportException) }
      }).build()
    running = t
    t.start(comp, out.absolutePath)
    val hold = ProgressHolder()
    main.postDelayed(object : Runnable { override fun run() {
      if (over || running !== t) return
      if (t.getProgress(hold) == Transformer.PROGRESS_STATE_AVAILABLE) onProgress(hold.progress)
      main.postDelayed(this, 300)
    } }, 300)
  }
  fun cancel() { main.post { running?.cancel(); running = null } }

  /** Several videos/photos → one 720x1280 video that the editor then treats like any other. Answers the length of every part. */
  fun join(ctx: Context, parts: List<Map<String, Any?>>, onProgress: (Int) -> Unit, done: (Map<String, Any>?, Throwable?) -> Unit) {
    main.post {
      try {
        val w = 720; val h = 1280; val lens = ArrayList<Double>()
        val fit: List<Effect> = listOf(Presentation.createForWidthAndHeight(w, h, Presentation.LAYOUT_SCALE_TO_FIT))
        val items = parts.map { p ->
          val uri = p["uri"] as String
          if (p["photo"] == true) {
            val f = File(ctx.cacheDir, "bee-j-${System.nanoTime()}.jpg")
            val b = Pictures.load(ctx, uri, 1280) ?: throw IllegalStateException("This photo cannot be read")
            f.outputStream().use { b.compress(Bitmap.CompressFormat.JPEG, 92, it) }
            val sec = num(p["sec"], 3.0); lens.add(sec)
            still(Uri.fromFile(f).toString(), sec, 30).setEffects(Effects(emptyList(), fit)).build()
          } else {
            val f = facts(ctx, uri); lens.add(f.ms / 1000.0)
            EditedMediaItem.Builder(MediaItem.fromUri(Uri.parse(uri))).setEffects(Effects(emptyList(), drop(f.fps, 30) + fit)).build()
          }
        }
        val comp = Composition.Builder(listOf(EditedMediaItemSequence.withAudioAndVideoFrom(items))).setHdrMode(Composition.HDR_MODE_TONE_MAP_HDR_TO_SDR_USING_OPEN_GL).build()
        export(ctx, comp, 6_000_000, onProgress) { out, e -> if (out != null) done(mapOf("uri" to out, "lengths" to lens), null) else done(null, e) }
      } catch (t: Throwable) { done(null, t) }
    }
  }

  /** Loudness of the bass and of everything, 50 values per second: the app finds the beat in it and draws the sound wave. */
  fun loudness(ctx: Context, uri: String, maxSec: Double): Map<String, Any> {
    val ex = MediaExtractor()
    var codec: MediaCodec? = null
    try {
      if (uri.startsWith("http")) ex.setDataSource(uri, HashMap()) else ex.setDataSource(ctx, Uri.parse(uri), null)
      val i = (0 until ex.trackCount).firstOrNull { ex.getTrackFormat(it).getString(MediaFormat.KEY_MIME)?.startsWith("audio/") == true } ?: throw IllegalStateException("No sound in this file")
      ex.selectTrack(i)
      val fmt = ex.getTrackFormat(i)
      codec = MediaCodec.createDecoderByType(fmt.getString(MediaFormat.KEY_MIME)!!).apply { configure(fmt, null, null, 0); start() }
      var rate = fmt.getInteger(MediaFormat.KEY_SAMPLE_RATE); var ch = fmt.getInteger(MediaFormat.KEY_CHANNEL_COUNT); var float = false
      val all = ArrayList<Float>(); val low = ArrayList<Float>()
      var sumA = 0.0; var sumL = 0.0; var cnt = 0; var lp = 0.0; var lp2 = 0.0
      val info = MediaCodec.BufferInfo(); var inDone = false; var outDone = false
      while (!outDone && all.size < maxSec * RATE) {
        if (!inDone) { val b = codec.dequeueInputBuffer(5000); if (b >= 0) {
          val n = ex.readSampleData(codec.getInputBuffer(b)!!, 0)
          if (n < 0) { codec.queueInputBuffer(b, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM); inDone = true } else { codec.queueInputBuffer(b, 0, n, ex.sampleTime, 0); ex.advance() }
        } }
        val o = codec.dequeueOutputBuffer(info, 5000)
        if (o == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
          rate = codec.outputFormat.getInteger(MediaFormat.KEY_SAMPLE_RATE); ch = codec.outputFormat.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
          float = codec.outputFormat.containsKey(MediaFormat.KEY_PCM_ENCODING) && codec.outputFormat.getInteger(MediaFormat.KEY_PCM_ENCODING) == AudioFormat.ENCODING_PCM_FLOAT
        } else if (o >= 0) {
          val buf = codec.getOutputBuffer(o)!!.order(ByteOrder.LITTLE_ENDIAN)
          val win = rate / RATE; val a = 1.0 - Math.exp(-2 * Math.PI * 150 / rate)
          val step = if (float) 4 else 2; val frames = info.size / (step * ch)
          for (k in 0 until frames) {
            var v = 0.0
            for (c in 0 until ch) { val at = info.offset + (k * ch + c) * step; v += if (float) buf.getFloat(at).toDouble() else buf.getShort(at) / 32768.0 }
            v /= ch; lp += a * (v - lp); lp2 += a * (lp - lp2)
            sumA += v * v; sumL += lp2 * lp2
            if (++cnt >= win) { all.add(sqrt(sumA / cnt).toFloat()); low.add(sqrt(sumL / cnt).toFloat()); sumA = 0.0; sumL = 0.0; cnt = 0 }
          }
          codec.releaseOutputBuffer(o, false)
          if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) outDone = true
        }
      }
      fun pack(l: List<Float>): String { val b = ByteBuffer.allocate(l.size * 4).order(ByteOrder.LITTLE_ENDIAN); l.forEach { b.putFloat(it) }; return Base64.encodeToString(b.array(), Base64.NO_WRAP) }
      return mapOf("rate" to RATE, "all" to pack(all), "low" to pack(low))
    } finally { try { codec?.stop() } catch (_: Exception) {}; codec?.release(); ex.release() }
  }
  private const val RATE = 50
}
