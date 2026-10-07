package expo.modules.beautycamera

import android.app.ActivityManager
import android.content.Context
import android.graphics.Bitmap
import android.graphics.SurfaceTexture
import android.net.Uri
import android.opengl.GLSurfaceView
import android.os.Handler
import android.os.Looper
import android.util.Size
import android.view.Surface
import android.view.ViewGroup
import androidx.camera.core.Camera
import androidx.camera.core.CameraSelector
import androidx.camera.core.Preview
import androidx.camera.core.resolutionselector.AspectRatioStrategy
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.LifecycleOwner
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.Promise
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import java.io.File

class BeautyCameraView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val onReady by EventDispatcher()
  private val onCameraError by EventDispatcher()
  private val onFirstFrame by EventDispatcher()

  private val onDiag by EventDispatcher()

  fun frameShown() { main.post { onFirstFrame(mapOf<String, Any>()) } }
  fun diag(text: String) { main.post { onDiag(mapOf("text" to text)) } }
  private val main = Handler(Looper.getMainLooper())
  private val lowEnd = (context.getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager)?.isLowRamDevice == true
  private val renderer = BeautyRenderer(this, lowEnd)
  private val gl = GLSurfaceView(context)
  private var provider: ProcessCameraProvider? = null
  private var camera: Camera? = null
  private var preview: Preview? = null
  private var surfaceTexture: SurfaceTexture? = null
  private var lensFacing = CameraSelector.LENS_FACING_BACK
  private var torch = false
  private var observed: LifecycleOwner? = null
  private var recPromise: Promise? = null
  private var failed = false
  private val lifecycleObserver = LifecycleEventObserver { _, e ->
    when (e) {
      Lifecycle.Event.ON_PAUSE -> { renderer.stopRecording(); gl.onPause() }
      Lifecycle.Event.ON_RESUME -> gl.onResume()
      else -> Unit
    }
  }

  init {
    try {
      gl.setEGLContextClientVersion(2)
      gl.setEGLConfigChooser(RecordableConfigChooser())
      gl.setRenderer(renderer)
      gl.renderMode = GLSurfaceView.RENDERMODE_WHEN_DIRTY
      renderer.target = gl
      addView(gl, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
    } catch (t: Throwable) {
      fail("GL init failed: ${t.message}")
    }
  }

  // Fabric does not lay out native children: size the GL view ourselves.
  override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
    super.onSizeChanged(w, h, oldw, oldh)
    gl.measure(MeasureSpec.makeMeasureSpec(w, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(h, MeasureSpec.EXACTLY))
    gl.layout(0, 0, w, h)
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    try { gl.onResume() } catch (t: Throwable) { fail("GL resume failed: ${t.message}") }
  }

  override fun onDetachedFromWindow() {
    renderer.stopRecording()
    try {
      preview?.let { provider?.unbind(it) }
      camera?.cameraControl?.enableTorch(false)
    } catch (_: Throwable) { }
    preview = null; camera = null
    observed?.lifecycle?.removeObserver(lifecycleObserver); observed = null
    try { gl.onPause() } catch (_: Throwable) { }
    super.onDetachedFromWindow()
  }

  fun fail(msg: String) {
    main.post {
      if (!failed) {
        failed = true
        onCameraError(mapOf("message" to msg))
      }
    }
  }

  fun onGlReady(st: SurfaceTexture) { main.post { surfaceTexture = st; bind() } }

  private fun bind() {
    val st = surfaceTexture ?: return
    val owner = appContext.currentActivity as? LifecycleOwner
    if (owner == null) { fail("Camera needs an active screen"); return }
    if (observed !== owner) {
      observed?.lifecycle?.removeObserver(lifecycleObserver)
      owner.lifecycle.addObserver(lifecycleObserver)
      observed = owner
    }
    val future = ProcessCameraProvider.getInstance(context)
    future.addListener({
      try {
        val p = future.get()
        provider = p
        preview?.let { p.unbind(it) }
        val exec = ContextCompat.getMainExecutor(context)
        val selector = ResolutionSelector.Builder()
          .setAspectRatioStrategy(AspectRatioStrategy.RATIO_16_9_FALLBACK_AUTO_STRATEGY)
          .setResolutionStrategy(ResolutionStrategy(Size(1920, 1080), ResolutionStrategy.FALLBACK_RULE_CLOSEST_LOWER_THEN_HIGHER))
          .build()
        val pv = Preview.Builder().setResolutionSelector(selector).setPreviewStabilizationEnabled(false).build()
        pv.setSurfaceProvider(exec) { req ->
          val res = req.resolution
          st.setDefaultBufferSize(res.width, res.height)
          renderer.setBuffer(res.width, res.height)
          // T29: rotation + mirror come ONLY from CameraX TransformationInfo (SurfaceTexture matrix = flip/crop only).
          req.setTransformationInfoListener(exec) { info ->
            renderer.rotation = info.rotationDegrees
            renderer.mirror = info.isMirroring
            renderer.crop = info.cropRect
          }
          val surface = Surface(st)
          req.provideSurface(surface, exec) { surface.release() }
        }
        val cam = p.bindToLifecycle(owner, CameraSelector.Builder().requireLensFacing(lensFacing).build(), pv)
        camera = cam; preview = pv
        cam.cameraControl.setLinearZoom(0f)
        if (cam.cameraInfo.hasFlashUnit()) cam.cameraControl.enableTorch(torch)
        onReady(mapOf<String, Any>())
      } catch (t: Throwable) {
        fail("Camera start failed: ${t.message}")
      }
    }, ContextCompat.getMainExecutor(context))
  }

  fun setBeauty(v: Float) { renderer.beauty = BeautyRenderer.curve(if (v > 1f) v / 100f else v) }
  fun setColor(m: Map<String, Any?>?) { renderer.setGrade(m) }
  fun setFacing(f: String) {
    val n = if (f == "front") CameraSelector.LENS_FACING_FRONT else CameraSelector.LENS_FACING_BACK
    if (n == lensFacing) return
    lensFacing = n
    if (provider != null) bind()
  }
  fun setTorch(t: Boolean) {
    torch = t
    try { camera?.let { if (it.cameraInfo.hasFlashUnit()) it.cameraControl.enableTorch(t) } } catch (_: Throwable) { }
  }

  fun takePicture(flash: Boolean, promise: Promise) {
    val cam = camera ?: return promise.reject("E_NOT_READY", "Camera is not ready yet", null)
    val pulse = flash && !torch && cam.cameraInfo.hasFlashUnit()
    if (pulse) cam.cameraControl.enableTorch(true)
    main.postDelayed({
      renderer.requestPhoto { bmp ->
        main.post {
          if (pulse) try { camera?.cameraControl?.enableTorch(torch) } catch (_: Throwable) { }
          if (bmp == null) return@post promise.reject("E_PHOTO", "Could not capture photo", null)
          try {
            val f = File(context.cacheDir, "beauty-${System.currentTimeMillis()}.jpg")
            f.outputStream().use { bmp.compress(Bitmap.CompressFormat.JPEG, 92, it) }
            bmp.recycle()
            promise.resolve(Uri.fromFile(f).toString())
          } catch (t: Throwable) {
            promise.reject("E_PHOTO", t.message ?: "Could not save photo", t)
          }
        }
      }
      gl.requestRender()
    }, if (pulse) 700L else 0L)
  }

  fun startRecording(mute: Boolean, maxSeconds: Double, promise: Promise) {
    if (recPromise != null) return promise.reject("E_BUSY", "Already recording", null)
    if (camera == null) return promise.reject("E_NOT_READY", "Camera is not ready yet", null)
    recPromise = promise
    val file = File(context.cacheDir, "beauty-${System.currentTimeMillis()}.mp4")
    gl.queueEvent {
      renderer.startRecording(file, mute, (maxSeconds * 1000).toLong()) { uri, err ->
        main.post {
          val p = recPromise
          recPromise = null
          if (uri != null) p?.resolve(uri) else p?.reject("E_RECORD", err ?: "Recording failed", null)
        }
      }
    }
  }

  fun stopRecording() { renderer.stopRecording() }
}
