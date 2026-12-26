package expo.modules.alphavideo

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** Gift videos with real transparency. See AlphaVideoView. */
class AlphaVideoModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("AlphaVideo")

    View(AlphaVideoView::class) {
      Events("onStart", "onNearEnd", "onEnd", "onFail")
      Prop("path") { view: AlphaVideoView, v: String -> view.setPath(v) }
      Prop("volume") { view: AlphaVideoView, v: Double -> view.setVolume(v.toFloat()) }
      OnViewDestroys { view: AlphaVideoView -> view.close() }
    }
  }
}
