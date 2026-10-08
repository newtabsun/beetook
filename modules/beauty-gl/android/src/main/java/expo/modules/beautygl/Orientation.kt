package expo.modules.beautygl

import android.opengl.Matrix

/** Upright transform for Camera2 buffers (verified by scripts/beauty-orientation-sim.mjs). */
object Orientation {
  /** Clockwise degrees the sensor image must turn to be upright (Camera2 SENSOR_ORIENTATION rule). */
  fun rotation(sensor: Int, display: Int, front: Boolean): Int =
    if (front) (sensor + display) % 360 else (sensor - display + 360) % 360

  /** uv' = 0.5 + Rccw(rot)·(mirror(uv) − 0.5); front camera mirrored like a selfie. Applied before the SurfaceTexture matrix. */
  fun matrix(rot: Int, mirror: Boolean): FloatArray {
    val m = FloatArray(16)
    Matrix.setIdentityM(m, 0)
    Matrix.translateM(m, 0, 0.5f, 0.5f, 0f)
    Matrix.rotateM(m, 0, rot.toFloat(), 0f, 0f, 1f)
    Matrix.translateM(m, 0, -0.5f, -0.5f, 0f)
    if (mirror) { Matrix.translateM(m, 0, 1f, 0f, 0f); Matrix.scaleM(m, 0, -1f, 1f, 1f) }
    return m
  }
}
