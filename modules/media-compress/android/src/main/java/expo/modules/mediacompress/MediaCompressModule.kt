package expo.modules.mediacompress

import android.content.Context
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Handler
import android.os.Looper
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.effect.Presentation
import androidx.media3.transformer.Composition
import androidx.media3.transformer.DefaultEncoderFactory
import androidx.media3.transformer.EditedMediaItem
import androidx.media3.transformer.Effects
import androidx.media3.transformer.ExportException
import androidx.media3.transformer.ExportResult
import androidx.media3.transformer.Transformer
import androidx.media3.transformer.VideoEncoderSettings
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File

/** Re-encodes a video to H.264, short side ≤ 1080 px, ~4 Mbps, using Media3 Transformer (hardware encoder). */
@androidx.media3.common.util.UnstableApi
class MediaCompressModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("MediaCompress")

    // T28: direct MediaStore insert (Pictures/BeeTook or Movies/BeeTook) → returns content:// URI.
    AsyncFunction("saveToGallery") { path: String, mime: String, promise: Promise ->
      try {
        val ctx = appContext.reactContext ?: throw IllegalStateException("No context")
        val src = java.io.File(Uri.parse(path).path ?: path)
        if (!src.exists() || src.length() == 0L) throw IllegalStateException("File missing (${src.length()} bytes)")
        val video = mime.startsWith("video")
        val cr = ctx.contentResolver
        val coll = if (video) android.provider.MediaStore.Video.Media.EXTERNAL_CONTENT_URI else android.provider.MediaStore.Images.Media.EXTERNAL_CONTENT_URI
        val v = android.content.ContentValues().apply {
          put(android.provider.MediaStore.MediaColumns.DISPLAY_NAME, "BeeTook_${System.currentTimeMillis()}.${if (video) "mp4" else "jpg"}")
          put(android.provider.MediaStore.MediaColumns.MIME_TYPE, mime)
          if (android.os.Build.VERSION.SDK_INT >= 29) {
            put(android.provider.MediaStore.MediaColumns.RELATIVE_PATH, if (video) "Movies/BeeTook" else "Pictures/BeeTook")
            put(android.provider.MediaStore.MediaColumns.IS_PENDING, 1)
          } else {
            val dir = java.io.File(android.os.Environment.getExternalStoragePublicDirectory(if (video) android.os.Environment.DIRECTORY_MOVIES else android.os.Environment.DIRECTORY_PICTURES), "BeeTook").apply { mkdirs() }
            put(android.provider.MediaStore.MediaColumns.DATA, java.io.File(dir, "BeeTook_${System.currentTimeMillis()}.${if (video) "mp4" else "jpg"}").path)
          }
        }
        val out = cr.insert(coll, v) ?: throw IllegalStateException("MediaStore insert returned null")
        try {
          cr.openOutputStream(out)!!.use { o -> src.inputStream().use { it.copyTo(o) } }
          if (android.os.Build.VERSION.SDK_INT >= 29) cr.update(out, android.content.ContentValues().apply { put(android.provider.MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
        } catch (t: Throwable) { cr.delete(out, null, null); throw t }
        promise.resolve(out.toString())
      } catch (t: Throwable) { promise.reject("E_SAVE", "MediaStore: ${t.message}", t) }
    }

    AsyncFunction("openUri") { uri: String, mime: String, promise: Promise ->
      try {
        val ctx = appContext.currentActivity ?: appContext.reactContext ?: throw IllegalStateException("No context")
        val i = android.content.Intent(android.content.Intent.ACTION_VIEW).apply {
          setDataAndType(Uri.parse(uri), mime)
          addFlags(android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION or android.content.Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        ctx.startActivity(android.content.Intent.createChooser(i, "Open with").addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK))
        promise.resolve(true)
      } catch (t: Throwable) { promise.reject("E_OPEN", t.message ?: "No app can open this file", t) }
    }

    AsyncFunction("compress") { uri: String, bitrate: Int, promise: Promise ->
      val ctx = appContext.reactContext
      if (ctx == null) {
        promise.reject("E_NO_CONTEXT", "No Android context", null)
        return@AsyncFunction
      }
      val out = File(ctx.cacheDir, "bee-${System.currentTimeMillis()}.mp4")
      // Transformer must be created and started on a Looper thread.
      Handler(Looper.getMainLooper()).post {
        try {
          val item = EditedMediaItem.Builder(MediaItem.fromUri(Uri.parse(uri)))
            .setEffects(Effects(listOf(), listOfNotNull(fit1080(ctx, uri))))
            .build()
          val encoders = DefaultEncoderFactory.Builder(ctx)
            .setRequestedVideoEncoderSettings(VideoEncoderSettings.Builder().setBitrate(bitrate).build())
            .build()
          Transformer.Builder(ctx)
            .setVideoMimeType(MimeTypes.VIDEO_H264)
            .setEncoderFactory(encoders)
            .addListener(object : Transformer.Listener {
              override fun onCompleted(composition: Composition, result: ExportResult) {
                promise.resolve("file://${out.absolutePath}")
              }
              override fun onError(composition: Composition, result: ExportResult, e: ExportException) {
                out.delete()
                promise.reject("E_COMPRESS", e.message ?: "Compression failed", e)
              }
            })
            .build()
            .start(item, out.absolutePath)
        } catch (e: Throwable) {
          promise.reject("E_COMPRESS", e.message ?: "Compression failed", e)
        }
      }
    }

    Events("onRenderProgress")

    AsyncFunction("studio") { spec: Map<String, Any?>, promise: Promise ->
      val ctx = appContext.reactContext
      if (ctx == null) { promise.reject("E_NO_CONTEXT", "No Android context", null); return@AsyncFunction }
      StudioRender.render(ctx, spec, { sendEvent("onRenderProgress", mapOf("pct" to it)) }) { out, e ->
        if (out != null) promise.resolve(out) else promise.reject("E_RENDER", why(e), e)
      }
    }
    Function("cancelStudio") { StudioRender.cancel() }

    AsyncFunction("join") { parts: List<Map<String, Any?>>, promise: Promise ->
      val ctx = appContext.reactContext
      if (ctx == null) { promise.reject("E_NO_CONTEXT", "No Android context", null); return@AsyncFunction }
      StudioRender.join(ctx, parts, { sendEvent("onRenderProgress", mapOf("pct" to it)) }) { out, e ->
        if (out != null) promise.resolve(out) else promise.reject("E_JOIN", why(e), e)
      }
    }

    AsyncFunction("loudness") { uri: String, maxSec: Double -> StudioRender.loudness(appContext.reactContext ?: throw IllegalStateException("No Android context"), uri, maxSec) }

    AsyncFunction("facts") { uri: String -> StudioRender.facts(appContext.reactContext ?: throw IllegalStateException("No Android context"), uri).let { mapOf("w" to it.w, "h" to it.h, "sec" to it.ms / 1000.0, "audio" to it.audio) } }
  }
}

/** The whole chain of causes: "Export failed" alone says nothing. */
internal fun why(e: Throwable?): String = generateSequence(e) { it.cause }.take(4).mapNotNull { it.message?.take(160) ?: it.javaClass.simpleName }.distinct().joinToString(" < ").ifEmpty { "Render failed" }

/** Downscale so the short side is <=1080 (displayed orientation); null when already small or unknown. */
@androidx.media3.common.util.UnstableApi
internal fun fit1080(ctx: Context, uri: String): Presentation? {
  val r = MediaMetadataRetriever()
  return try {
    r.setDataSource(ctx, Uri.parse(uri))
    var w = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)?.toIntOrNull() ?: return null
    var h = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)?.toIntOrNull() ?: return null
    val rot = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION)?.toIntOrNull() ?: 0
    if (rot == 90 || rot == 270) { val t = w; w = h; h = t }
    if (minOf(w, h) <= 1080) null
    else Presentation.createForHeight(if (h <= w) 1080 else ((h * 1080L / w).toInt() and 1.inv()))
  } catch (e: Exception) { null } finally { try { r.release() } catch (_: Exception) {} }
}
