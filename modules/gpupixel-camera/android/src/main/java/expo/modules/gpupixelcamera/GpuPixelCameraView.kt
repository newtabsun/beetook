package expo.modules.gpupixelcamera

import android.Manifest
import android.annotation.SuppressLint
import android.content.pm.PackageManager
import androidx.core.content.ContextCompat
import android.content.Context
import android.graphics.Bitmap
import android.graphics.ImageFormat
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.SurfaceTexture
import android.hardware.camera2.CameraCaptureSession
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraDevice
import android.hardware.camera2.CameraManager
import android.hardware.camera2.CaptureRequest
import android.media.ImageReader
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import android.util.Size
import android.view.Surface
import android.view.TextureView
import com.pixpark.gpupixel.FaceDetector
import com.pixpark.gpupixel.GPUPixel
import com.pixpark.gpupixel.GPUPixelFilter
import com.pixpark.gpupixel.GPUPixelSinkRawData
import com.pixpark.gpupixel.GPUPixelSourceRawData
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.Promise
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import java.io.File
import java.io.FileOutputStream
import java.nio.ByteBuffer
import java.util.concurrent.Executors

/**
 * GPUPixel beauty camera (same pipeline as the official Android demo):
 * Camera2 YUV → GPUPixel.YUV_420_888toRGBA → calculateRotation/rotateRgbaImage → FaceDetector landmarks →
 * SourceRawData → BeautyFaceFilter → FaceReshapeFilter → SinkRawData → TextureView canvas (preview) + photo JPEG / MP4.
 */
@SuppressLint("ViewConstructor", "MissingPermission")
class GpuPixelCameraView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  override val shouldUseAndroidLayout = true
  private val onFirstFrame by EventDispatcher()
  private val onCameraError by EventDispatcher()

  private val texture = TextureView(context)
  private val io = Executors.newSingleThreadExecutor()
  private val main = Handler(Looper.getMainLooper())
  private var thread: HandlerThread? = null
  private var handler: Handler? = null
  private var device: CameraDevice? = null
  private var session: CameraCaptureSession? = null
  private var reader: ImageReader? = null
  private var request: CaptureRequest.Builder? = null

  private var source: GPUPixelSourceRawData? = null
  private var beauty: GPUPixelFilter? = null
  private var reshape: GPUPixelFilter? = null
  private var preview: Bitmap? = null
  private val drawing = java.util.concurrent.atomic.AtomicBoolean(false)
  private val drawer = Executors.newSingleThreadExecutor()
  private var raw: GPUPixelSinkRawData? = null
  @Volatile private var detector: FaceDetector? = null

  private var facing = "front"
  private var torch = false
  private var sensor = 0
  @Volatile private var front = true
  private var smooth = 0.6f; private var white = 0.3f; private var thin = 0.3f; private var eye = 0.2f
  @Volatile private var firstSent = false
  @Volatile private var photo: Promise? = null
  @Volatile private var recorder: Recorder? = null
  private var recPromise: Promise? = null

  init {
    addView(texture, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
    texture.surfaceTextureListener = object : TextureView.SurfaceTextureListener {
      override fun onSurfaceTextureAvailable(st: SurfaceTexture, w: Int, h: Int) { openCamera() }
      override fun onSurfaceTextureSizeChanged(st: SurfaceTexture, w: Int, h: Int) = Unit
      override fun onSurfaceTextureDestroyed(st: SurfaceTexture): Boolean { closeCamera(); return true }
      override fun onSurfaceTextureUpdated(st: SurfaceTexture) = Unit
    }
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    try { setupPipeline() } catch (t: Throwable) { fail("GPUPixel init: ${t.message}"); return }
    if (texture.isAvailable) openCamera()
  }

  override fun onDetachedFromWindow() {
    recorder?.let { stopRecording() }
    closeCamera()
    releasePipeline()
    super.onDetachedFromWindow()
  }

  private fun setupPipeline() {
    if (source != null) return
    GPUPixel.Init(context.applicationContext)
    source = GPUPixelSourceRawData.Create()
    beauty = GPUPixelFilter.Create(GPUPixelFilter.BEAUTY_FACE_FILTER)
    reshape = GPUPixelFilter.Create(GPUPixelFilter.FACE_RESHAPE_FILTER)
    raw = GPUPixelSinkRawData.Create()
    source!!.AddSink(beauty!!)
    beauty!!.AddSink(reshape!!)
    reshape!!.AddSink(raw!!)
    applyLevels()
    io.execute { try { detector = FaceDetector.Create() } catch (_: Throwable) { detector = null } }
  }

  private fun releasePipeline() {
    io.execute { detector?.destroy(); detector = null }
    listOf(beauty, reshape).forEach { it?.Destroy() }
    source?.Destroy(); raw?.Destroy()
    source = null; beauty = null; reshape = null; raw = null
    drawer.shutdown(); preview?.recycle(); preview = null
  }

  // ---- props ----
  fun setFacing(f: String) { if (f == facing) return; facing = f; if (device != null) { closeCamera(); openCamera() } }
  fun setTorch(t: Boolean) { torch = t; repeat() }
  fun setLevel(key: String, v: Float) {
    val x = v.coerceIn(0f, 1f)
    when (key) { "smooth" -> smooth = x; "white" -> white = x; "thin" -> thin = x; "eye" -> eye = x }
    applyLevels()
  }
  /** Same ranges as the GPUPixel demo seek bars (smoothing/whiteness 0..1, thin_face 0..1/16, big_eye 0..1/4). */
  private fun applyLevels() {
    beauty?.SetProperty("skin_smoothing", smooth)
    beauty?.SetProperty("whiteness", white)
    reshape?.SetProperty("thin_face", thin / 16f)
    reshape?.SetProperty("big_eye", eye / 4f)
  }

  // ---- camera ----
  private fun openCamera() {
    if (device != null || source == null || !texture.isAvailable) return
    if (ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) { fail("Camera permission not granted"); return }
    val mgr = context.getSystemService(Context.CAMERA_SERVICE) as CameraManager
    try {
      val want = if (facing == "front") CameraCharacteristics.LENS_FACING_FRONT else CameraCharacteristics.LENS_FACING_BACK
      val id = mgr.cameraIdList.firstOrNull { mgr.getCameraCharacteristics(it).get(CameraCharacteristics.LENS_FACING) == want }
        ?: mgr.cameraIdList.first()
      val ch = mgr.getCameraCharacteristics(id)
      sensor = ch.get(CameraCharacteristics.SENSOR_ORIENTATION) ?: 0
      front = ch.get(CameraCharacteristics.LENS_FACING) == CameraCharacteristics.LENS_FACING_FRONT
      val sizes = ch.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP)!!.getOutputSizes(ImageFormat.YUV_420_888)
      val size = pickSize(sizes)
      val t = HandlerThread("gpupixel-cam").also { it.start() }
      thread = t; handler = Handler(t.looper)
      reader = ImageReader.newInstance(size.width, size.height, ImageFormat.YUV_420_888, 2).also { it.setOnImageAvailableListener({ r -> onImage(r) }, handler) }
      mgr.openCamera(id, object : CameraDevice.StateCallback() {
        override fun onOpened(d: CameraDevice) { device = d; startSession() }
        override fun onDisconnected(d: CameraDevice) { d.close(); device = null }
        override fun onError(d: CameraDevice, e: Int) { d.close(); device = null; fail("Camera error $e") }
      }, handler)
    } catch (t: Throwable) { fail("Camera open: ${t.message}") }
  }

  /** 16:9 preview no larger than 1280x720 (keeps per-frame CPU conversion + face detection real-time). */
  private fun pickSize(sizes: Array<Size>): Size {
    val ok = sizes.filter { it.width * 9 == it.height * 16 && it.width <= 1280 }
    return ok.maxByOrNull { it.width } ?: sizes.minByOrNull { Math.abs(it.width * it.height - 1280 * 720) }!!
  }

  private fun startSession() {
    val d = device ?: return; val r = reader ?: return
    try {
      request = d.createCaptureRequest(CameraDevice.TEMPLATE_RECORD).also {
        it.addTarget(r.surface)
        it.set(CaptureRequest.CONTROL_AF_MODE, CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_VIDEO)
      }
      @Suppress("DEPRECATION")
      d.createCaptureSession(listOf(r.surface), object : CameraCaptureSession.StateCallback() {
        override fun onConfigured(s: CameraCaptureSession) { session = s; repeat() }
        override fun onConfigureFailed(s: CameraCaptureSession) { fail("Camera session failed") }
      }, handler)
    } catch (t: Throwable) { fail("Camera session: ${t.message}") }
  }

  private fun repeat() {
    val s = session ?: return; val b = request ?: return
    try {
      b.set(CaptureRequest.FLASH_MODE, if (torch && !front) CaptureRequest.FLASH_MODE_TORCH else CaptureRequest.FLASH_MODE_OFF)
      s.setRepeatingRequest(b.build(), null, handler)
    } catch (_: Throwable) { }
  }

  private fun closeCamera() {
    try { session?.close() } catch (_: Throwable) { }
    try { device?.close() } catch (_: Throwable) { }
    try { reader?.close() } catch (_: Throwable) { }
    session = null; device = null; reader = null
    thread?.quitSafely(); thread = null; handler = null
  }

  private fun onImage(r: ImageReader) {
    val img = try { r.acquireLatestImage() } catch (_: Throwable) { null } ?: return
    val w = img.width; val h = img.height
    val rgba = try { GPUPixel.YUV_420_888toRGBA(img) } catch (_: Throwable) { null } finally { img.close() }
    val src = source ?: return
    if (rgba == null) return
    val act = appContext.currentActivity ?: return
    val rot = GPUPixel.calculateRotation(act, sensor, front)
    val data = GPUPixel.rotateRgbaImage(rgba, w, h, rot)
    val ow = if (rot == 90 || rot == 270) h else w
    val oh = if (rot == 90 || rot == 270) w else h
    detector?.let { det ->
      val lm = try { det.detect(data, ow, oh, ow * 4, FaceDetector.GPUPIXEL_MODE_FMT_VIDEO, FaceDetector.GPUPIXEL_FRAME_TYPE_RGBA) } catch (_: Throwable) { null }
      if (lm != null && lm.isNotEmpty()) reshape?.SetProperty("face_landmark", lm)
    }
    src.ProcessData(data, ow, oh, ow * 4, GPUPixelSourceRawData.FRAME_TYPE_RGBA)
    val sinkRaw = raw ?: return
    val out = sinkRaw.GetRgbaBuffer() ?: return
    val rw = sinkRaw.GetWidth(); val rh = if (rw > 0) out.size / (rw * 4) else 0
    if (rw <= 0 || rh <= 0) return
    draw(out, rw, rh)
    if (!firstSent) { firstSent = true; main.post { onFirstFrame(mapOf("width" to rw, "height" to rh)) } }
    val needPhoto = photo; val rec = recorder
    if (rw <= 0 || rh <= 0 || out.size < rw * rh * 4) return
    if (needPhoto != null) { photo = null; val m = front; io.execute { savePhoto(out, rw, rh, m, needPhoto) } }
    rec?.frame(out, rw, rh)
  }

  /** Draws the processed RGBA frame to the TextureView: center-crop fill (no stretch), mirrored for the front camera. */
  private fun draw(rgba: ByteArray, w: Int, h: Int) {
    if (!drawing.compareAndSet(false, true)) return
    val m = front
    drawer.execute {
      try {
        var b = preview
        if (b == null || b.width != w || b.height != h) { b?.recycle(); b = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888); preview = b }
        b!!.copyPixelsFromBuffer(ByteBuffer.wrap(rgba, 0, w * h * 4))
        val c = texture.lockCanvas() ?: return@execute
        try {
          val vw = c.width.toFloat(); val vh = c.height.toFloat()
          val s = maxOf(vw / w, vh / h)
          val dw = w * s; val dh = h * s
          val dst = RectF((vw - dw) / 2, (vh - dh) / 2, (vw + dw) / 2, (vh + dh) / 2)
          c.drawColor(android.graphics.Color.BLACK)
          if (m) c.scale(-1f, 1f, vw / 2, 0f)
          c.drawBitmap(b, null, dst, PAINT)
        } finally { texture.unlockCanvasAndPost(c) }
      } catch (_: Throwable) { } finally { drawing.set(false) }
    }
  }

  private fun fail(msg: String) { main.post { onCameraError(mapOf("message" to msg)) } }

  // ---- capture ----
  fun takePicture(p: Promise) {
    if (device == null || !firstSent) { p.reject("E_NOT_READY", "Camera is not ready yet.", null); return }
    photo = p
  }

  private fun savePhoto(rgba: ByteArray, w: Int, h: Int, mirror: Boolean, p: Promise) {
    try {
      val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
      bmp.copyPixelsFromBuffer(ByteBuffer.wrap(rgba, 0, w * h * 4))
      val outBmp = if (mirror) Bitmap.createBitmap(bmp, 0, 0, w, h, Matrix().apply { preScale(-1f, 1f) }, false) else bmp
      val f = File(context.cacheDir, "gpupixel-${System.currentTimeMillis()}.jpg")
      FileOutputStream(f).use { outBmp.compress(Bitmap.CompressFormat.JPEG, 95, it) }
      if (outBmp !== bmp) outBmp.recycle(); bmp.recycle()
      p.resolve("file://${f.absolutePath}")
    } catch (t: Throwable) { p.reject("E_PHOTO", "Save photo: ${t.message}", t) }
  }

  fun startRecording(mute: Boolean, maxSeconds: Double, p: Promise) {
    if (recorder != null) { p.reject("E_BUSY", "Already recording", null); return }
    val sr = raw
    if (device == null || sr == null || !firstSent || sr.GetWidth() <= 0) { p.reject("E_NOT_READY", "Camera is not ready yet.", null); return }
    val f = File(context.cacheDir, "gpupixel-${System.currentTimeMillis()}.mp4")
    try {
      val rw = sr.GetWidth(); val rh = (sr.GetRgbaBuffer()?.size ?: 0) / (rw * 4)
      if (rh <= 0) throw IllegalStateException("No processed frame yet")
      val mic = !mute && ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
      recorder = Recorder(f, rw and 1.inv(), rh and 1.inv(), front, mic)
      recPromise = p
      if (maxSeconds > 0) main.postDelayed({ stopRecording() }, (maxSeconds * 1000).toLong())
    } catch (t: Throwable) { recorder = null; p.reject("E_REC", "Recorder: ${t.message}", t) }
  }

  fun stopRecording() {
    val r = recorder ?: return
    recorder = null
    val p = recPromise; recPromise = null
    main.removeCallbacksAndMessages(null)
    io.execute {
      try { p?.resolve("file://${r.finish().absolutePath}") } catch (t: Throwable) { p?.reject("E_REC", "Recording: ${t.message}", t) }
    }
  }

  companion object { private val PAINT = Paint(Paint.FILTER_BITMAP_FLAG) }
}
