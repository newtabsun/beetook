package expo.modules.gpupixelcamera

import android.content.Context
import android.os.Build
import android.os.PowerManager
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class GpuPixelCameraModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("GpuPixelCamera")
    OnCreate {
      appContext.reactContext?.let { CrashLog.install(it); GpuPixelCameraView.prewarm(it) }
      // Beauty for LiveKit camera tracks: track._setVideoEffect("gpupixel-beauty") in JS.
      try { com.oney.WebRTCModule.videoEffects.ProcessorProvider.addProcessor("gpupixel-beauty") { LiveBeautyProcessor() } } catch (_: Throwable) { }
      // A hot phone slows everything down: the filter gets cheaper before that happens.
      if (Build.VERSION.SDK_INT >= 29) try {
        (appContext.reactContext?.getSystemService(Context.POWER_SERVICE) as? PowerManager)?.addThermalStatusListener { LiveBeautyProcessor.thermal = it }
      } catch (_: Throwable) { }
    }
    Function("setLiveBeauty") { s: Double, w: Double -> GpuPixelCameraView.liveS = s.toFloat().coerceIn(0f, 1f); GpuPixelCameraView.liveW = w.toFloat().coerceIn(0f, 1f) }
    Function("liveBeautyStats") { LiveBeautyProcessor.stats?.map { it.toDouble() } }
    Function("lowerLiveBeauty") { why: String -> LiveBeautyProcessor.lower(why) }
    Function("setLiveDiag") { on: Boolean -> LiveBeautyProcessor.verbose = on }
    // Camera must not keep running (or be closed by the OS mid-frame) while the app is in the background.
    OnActivityEntersBackground { GpuPixelCameraView.enterBackground() }
    OnActivityEntersForeground { GpuPixelCameraView.enterForeground() }
    Function("takeCrashReport") { appContext.reactContext?.let { CrashLog.take(it) } }
    // Live-room freeze watchdog (see JsWatchdog): heartbeat, stop, and step marks recorded before risky sync calls.
    Function("jsBeat") { appContext.reactContext?.let { c -> JsWatchdog.beat(c) { appContext.currentActivity } } }
    Function("jsBeatStop") { JsWatchdog.stop() }
    Function("jsMark") { line: String -> JsWatchdog.mark(line) }
    View(GpuPixelCameraView::class) {
      Events("onFirstFrame", "onCameraError")
      Prop("facing") { v: GpuPixelCameraView, f: String -> v.setFacing(f) }
      Prop("torch") { v: GpuPixelCameraView, t: Boolean -> v.setTorch(t) }
      AsyncFunction("setLevels") { v: GpuPixelCameraView, s: Double, w: Double -> v.setLevels(s.toFloat(), w.toFloat()) }
      AsyncFunction("takePicture") { v: GpuPixelCameraView, p: Promise -> v.takePicture(p) }
      AsyncFunction("startRecording") { v: GpuPixelCameraView, mute: Boolean, max: Double, p: Promise -> v.startRecording(mute, max, p) }
      AsyncFunction("stopRecording") { v: GpuPixelCameraView -> v.stopRecording() }
    }
  }
}
