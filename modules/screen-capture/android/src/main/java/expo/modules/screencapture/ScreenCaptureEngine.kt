package expo.modules.screencapture

import android.content.Context
import android.graphics.Bitmap
import android.graphics.PixelFormat
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.Image
import android.media.ImageReader
import android.media.projection.MediaProjection
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Base64
import android.view.WindowManager
import java.io.ByteArrayOutputStream

/**
 * Holds the single active MediaProjection mirror and captures downscaled JPEG frames on demand.
 * Only used while the user has explicitly allowed screen sharing for Desu.
 */
object ScreenCaptureEngine {
  private const val MAX_WIDTH = 720
  private val mainHandler = Handler(Looper.getMainLooper())

  @Volatile
  private var projection: MediaProjection? = null
  private var virtualDisplay: VirtualDisplay? = null
  private var imageReader: ImageReader? = null
  private var projectionCallback: MediaProjection.Callback? = null

  val isActive: Boolean
    get() = projection != null

  fun start(context: Context, mediaProjection: MediaProjection) {
    stop()
    val ctx = context.applicationContext
    val metrics = screenMetrics(ctx)
    val screenWidth = metrics.first
    val screenHeight = metrics.second
    val densityDpi = metrics.third

    val scale = if (screenWidth > MAX_WIDTH) MAX_WIDTH.toFloat() / screenWidth.toFloat() else 1f
    val width = (screenWidth * scale).toInt().coerceAtLeast(1)
    val height = (screenHeight * scale).toInt().coerceAtLeast(1)

    val callback = object : MediaProjection.Callback() {
      override fun onStop() {
        if (projection === mediaProjection) stop()
      }
    }
    mediaProjection.registerCallback(callback, mainHandler)

    val reader = ImageReader.newInstance(width, height, PixelFormat.RGBA_8888, 2)
    val display = mediaProjection.createVirtualDisplay(
      "BeeTookScreenCapture",
      width,
      height,
      densityDpi,
      DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
      reader.surface,
      null,
      mainHandler
    )

    projectionCallback = callback
    imageReader = reader
    virtualDisplay = display
    projection = mediaProjection
  }

  fun stop() {
    try {
      virtualDisplay?.release()
    } catch (_: Throwable) {
    }
    virtualDisplay = null
    try {
      imageReader?.close()
    } catch (_: Throwable) {
    }
    imageReader = null

    val cb = projectionCallback
    val proj = projection
    projectionCallback = null
    projection = null
    if (cb != null && proj != null) {
      try {
        proj.unregisterCallback(cb)
      } catch (_: Throwable) {
      }
    }
    try {
      proj?.stop()
    } catch (_: Throwable) {
    }
  }

  /** Returns the latest screen frame as base64 JPEG, or null when no frame is ready. */
  fun capture(): Map<String, Any>? {
    val reader = imageReader ?: return null
    var image: Image? = null
    try {
      image = reader.acquireLatestImage() ?: return null
      val plane = image.planes[0]
      val buffer = plane.buffer
      val pixelStride = plane.pixelStride
      val rowStride = plane.rowStride
      val width = image.width
      val height = image.height
      val rowPadding = rowStride - pixelStride * width
      val paddedWidth = width + rowPadding / pixelStride
      val padded = Bitmap.createBitmap(paddedWidth, height, Bitmap.Config.ARGB_8888)
      padded.copyPixelsFromBuffer(buffer)
      val frame = if (paddedWidth > width) Bitmap.createBitmap(padded, 0, 0, width, height) else padded
      val out = ByteArrayOutputStream()
      frame.compress(Bitmap.CompressFormat.JPEG, 65, out)
      val base64 = Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
      return mapOf(
        "base64" to base64,
        "mimeType" to "image/jpeg",
        "width" to frame.width,
        "height" to frame.height
      )
    } catch (_: Throwable) {
      return null
    } finally {
      try {
        image?.close()
      } catch (_: Throwable) {
      }
    }
  }

  private fun screenMetrics(ctx: Context): Triple<Int, Int, Int> {
    val dm = ctx.resources.displayMetrics
    val densityDpi = if (dm.densityDpi > 0) dm.densityDpi else 320
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      val wm = ctx.getSystemService(Context.WINDOW_SERVICE) as WindowManager
      val bounds = wm.currentWindowMetrics.bounds
      if (bounds.width() > 0 && bounds.height() > 0) {
        return Triple(bounds.width(), bounds.height(), densityDpi)
      }
    }
    return Triple(dm.widthPixels, dm.heightPixels, densityDpi)
  }
}
