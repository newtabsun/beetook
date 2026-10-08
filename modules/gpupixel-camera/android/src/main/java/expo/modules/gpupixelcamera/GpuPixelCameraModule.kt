package expo.modules.gpupixelcamera

import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** GPUPixel (Apache-2.0, github.com/pixpark/gpupixel) face beauty camera view. */
class GpuPixelCameraModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("GpuPixelCamera")
    View(GpuPixelCameraView::class) {
      Events("onFirstFrame", "onCameraError")
      Prop("facing") { v: GpuPixelCameraView, f: String -> v.setFacing(f) }
      Prop("torch") { v: GpuPixelCameraView, t: Boolean -> v.setTorch(t) }
      Prop("smoothing") { v: GpuPixelCameraView, x: Double -> v.setLevel("smooth", x.toFloat()) }
      Prop("whitening") { v: GpuPixelCameraView, x: Double -> v.setLevel("white", x.toFloat()) }
      Prop("thinFace") { v: GpuPixelCameraView, x: Double -> v.setLevel("thin", x.toFloat()) }
      Prop("bigEyes") { v: GpuPixelCameraView, x: Double -> v.setLevel("eye", x.toFloat()) }
      AsyncFunction("takePicture") { v: GpuPixelCameraView, p: Promise -> v.takePicture(p) }
      AsyncFunction("startRecording") { v: GpuPixelCameraView, mute: Boolean, max: Double, p: Promise -> v.startRecording(mute, max, p) }
      AsyncFunction("stopRecording") { v: GpuPixelCameraView -> v.stopRecording() }
    }
  }
}
