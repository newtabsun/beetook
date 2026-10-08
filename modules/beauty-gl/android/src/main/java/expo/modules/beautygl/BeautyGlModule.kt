package expo.modules.beautygl

import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class BeautyGlModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("BeautyGl")
    View(BeautyGlView::class) {
      Events("onFirstFrame", "onCameraError", "onRecordStart")
      Prop("facing") { v: BeautyGlView, f: String -> v.setFacing(f) }
      Prop("torch") { v: BeautyGlView, t: Boolean -> v.setTorch(t) }
      AsyncFunction("setLevels") { v: BeautyGlView, s: Double, w: Double -> v.setLevels(s.toFloat(), w.toFloat()) }
      AsyncFunction("takePicture") { v: BeautyGlView, p: Promise -> v.takePicture(p) }
      AsyncFunction("startRecording") { v: BeautyGlView, mute: Boolean, max: Double, p: Promise -> v.startRecording(mute, max, p) }
      AsyncFunction("stopRecording") { v: BeautyGlView -> v.stopRecording() }
    }
  }
}
