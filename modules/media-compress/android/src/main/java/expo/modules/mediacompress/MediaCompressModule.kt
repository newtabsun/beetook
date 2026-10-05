package expo.modules.mediacompress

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
class MediaCompressModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("MediaCompress")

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
            .setEffects(Effects(listOf(), listOf(Presentation.createForShortSide(1080))))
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
  }
}
