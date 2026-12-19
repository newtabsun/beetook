package expo.modules.screencapture

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

private const val REQUEST_CODE_SCREEN_CAPTURE = 4711

/**
 * Android screen sharing for the Desu AI Host.
 * - requestPermission(): shows the system "Start recording or casting?" consent dialog.
 * - captureFrame(): returns the latest shared-screen frame as base64 JPEG.
 * - stop(): ends sharing and removes the foreground notification.
 */
class ScreenCaptureModule : Module() {
  private val mainHandler = Handler(Looper.getMainLooper())
  private var pendingPromise: Promise? = null
  private var capturing = false

  override fun definition() = ModuleDefinition {
    Name("ScreenCapture")

    AsyncFunction("requestPermission") { promise: Promise ->
      mainHandler.post {
        try {
          val ctx = appContext.reactContext ?: throw IllegalStateException("No context")
          val manager = ctx.getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
          pendingPromise?.resolve(false)
          pendingPromise = promise
          appContext.throwingActivity.startActivityForResult(manager.createScreenCaptureIntent(), REQUEST_CODE_SCREEN_CAPTURE)
        } catch (e: Throwable) {
          pendingPromise = null
          promise.reject("E_SCREEN_CAPTURE", e.message ?: "Unable to request screen capture permission", e)
        }
      }
    }

    AsyncFunction("captureFrame") { promise: Promise ->
      mainHandler.post {
        if (capturing || !ScreenCaptureEngine.isActive) {
          promise.resolve(null as Any?)
          return@post
        }
        capturing = true
        try {
          promise.resolve(ScreenCaptureEngine.capture() as Any?)
        } catch (_: Throwable) {
          promise.resolve(null as Any?)
        } finally {
          capturing = false
        }
      }
    }

    AsyncFunction("stop") {
      mainHandler.post {
        ScreenCaptureEngine.stop()
        try {
          val ctx = appContext.reactContext
          if (ctx != null) ctx.stopService(Intent(ctx, ScreenCaptureService::class.java))
        } catch (_: Throwable) {
        }
      }
    }

    Function("isSharing") { ScreenCaptureEngine.isActive }

    OnActivityResult { _, (requestCode, resultCode, intent) ->
      if (requestCode != REQUEST_CODE_SCREEN_CAPTURE) {
        return@OnActivityResult
      }
      val promise = pendingPromise ?: return@OnActivityResult
      pendingPromise = null
      if (resultCode != Activity.RESULT_OK || intent == null) {
        promise.resolve(false)
        return@OnActivityResult
      }
      try {
        val ctx = appContext.reactContext ?: throw IllegalStateException("No context")
        val serviceIntent = Intent(ctx, ScreenCaptureService::class.java)
          .putExtra(ScreenCaptureService.EXTRA_RESULT_CODE, resultCode)
          .putExtra(ScreenCaptureService.EXTRA_DATA, intent)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          ctx.startForegroundService(serviceIntent)
        } else {
          ctx.startService(serviceIntent)
        }
        mainHandler.postDelayed({
          promise.resolve(ScreenCaptureEngine.isActive)
        }, 350)
      } catch (e: Throwable) {
        promise.reject("E_SCREEN_CAPTURE", e.message ?: "Unable to start screen capture", e)
      }
    }
  }
}
