package expo.modules.beautygl

import android.opengl.EGL14
import android.opengl.EGLConfig
import android.opengl.EGLContext
import android.opengl.EGLDisplay
import android.opengl.EGLSurface

/** Minimal EGL14 wrapper: one ES2 context, recordable config (usable for TextureView and MediaCodec surfaces). */
class Egl {
  val display: EGLDisplay = EGL14.eglGetDisplay(EGL14.EGL_DEFAULT_DISPLAY)
  private val config: EGLConfig
  private val context: EGLContext

  init {
    val v = IntArray(2)
    check(EGL14.eglInitialize(display, v, 0, v, 1)) { "eglInitialize failed" }
    val attrs = intArrayOf(
      EGL14.EGL_RED_SIZE, 8, EGL14.EGL_GREEN_SIZE, 8, EGL14.EGL_BLUE_SIZE, 8, EGL14.EGL_ALPHA_SIZE, 8,
      EGL14.EGL_RENDERABLE_TYPE, EGL14.EGL_OPENGL_ES2_BIT, EGL_RECORDABLE_ANDROID, 1, EGL14.EGL_NONE,
    )
    val configs = arrayOfNulls<EGLConfig>(1)
    val n = IntArray(1)
    check(EGL14.eglChooseConfig(display, attrs, 0, configs, 0, 1, n, 0) && n[0] > 0) { "eglChooseConfig failed" }
    config = configs[0]!!
    context = EGL14.eglCreateContext(display, config, EGL14.EGL_NO_CONTEXT, intArrayOf(EGL14.EGL_CONTEXT_CLIENT_VERSION, 2, EGL14.EGL_NONE), 0)
    check(context != EGL14.EGL_NO_CONTEXT) { "eglCreateContext failed" }
  }

  fun window(surface: Any): EGLSurface {
    val s = EGL14.eglCreateWindowSurface(display, config, surface, intArrayOf(EGL14.EGL_NONE), 0)
    check(s != null && s != EGL14.EGL_NO_SURFACE) { "eglCreateWindowSurface failed" }
    return s
  }

  fun makeCurrent(s: EGLSurface) {
    check(EGL14.eglMakeCurrent(display, s, s, context)) { "eglMakeCurrent failed" }
  }

  fun swap(s: EGLSurface): Boolean = EGL14.eglSwapBuffers(display, s)

  fun destroy(s: EGLSurface) {
    if (s != EGL14.EGL_NO_SURFACE) EGL14.eglDestroySurface(display, s)
  }

  fun release() {
    EGL14.eglMakeCurrent(display, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_CONTEXT)
    EGL14.eglDestroyContext(display, context)
    EGL14.eglReleaseThread()
  }

  companion object { private const val EGL_RECORDABLE_ANDROID = 0x3142 }
}
