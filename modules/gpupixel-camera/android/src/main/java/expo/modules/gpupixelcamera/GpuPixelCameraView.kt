package expo.modules.gpupixelcamera

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Color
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
import androidx.core.content.ContextCompat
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
import java.util.concurrent.atomic.AtomicBoolean

/**
 * GPUPixel beauty camera. Thread model (fixes vC32 crash):
 *  - camThread: Camera2 callbacks + ImageReader; converts YUV→RGBA, closes the Image, drops frames while busy.
 *  - worker: the ONLY thread that touches GPUPixel / FaceDetector objects (create, process, read back, destroy)
 *    and draws the preview. Release is posted to the same thread, so no native object is used after Destroy.
 */
@SuppressLint("ViewConstructor", "MissingPermission")
class GpuPixelCameraView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  override val shouldUseAndroidLayout = true
  private val onFirstFrame by EventDispatcher()
  private val onCameraError by EventDispatcher()

  private val texture = TextureView(context)
  private val main = Handler(Looper.getMainLooper())
  private var camThread: HandlerThread? = null
  private var cam: Handler? = null
  private var workThread: HandlerThread? = null
  private var work: Handler? = null

  private var device: CameraDevice? = null
  private var session: CameraCaptureSession? = null
  private var reader: ImageReader? = null
  private var request: CaptureRequest.Builder? = null
  private var opening = false

  // GPUPixel objects: accessed on `work` only.
  private var source: GPUPixelSourceRawData? = null
  private var beauty: GPUPixelFilter? = null
  private var reshape: GPUPixelFilter? = null
  private var raw: GPUPixelSinkRawData? = null
  private var detector: FaceDetector? = null
  private var preview: Bitmap? = null

  private val busy = AtomicBoolean(false)
  @Volatile private var alive = false
  private var facing = "front"
  private var torch = false
  @Volatile private var sensor = 0
  @Volatile private var front = true
  @Volatile private var displayRotation = 0
  private val lv = floatArrayOf(0.6f, 0.3f, 0.3f, 0.2f)
  @Volatile private var firstSent = false
  @Volatile private var photo: Promise? = null
  @Volatile private var recorder: Recorder? = null
  @Volatile private var lastW = 0
  @Volatile private var lastH = 0
  private var recPromise: Promise? = null

  init {
    addView(texture, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
    texture.surfaceTextureListener = object : TextureView.SurfaceTextureListener {
      override fun onSurfaceTextureAvailable(st: SurfaceTexture, w: Int, h: Int) = start()
      override fun onSurfaceTextureSizeChanged(st: SurfaceTexture, w: Int, h: Int) = Unit
      override fun onSurfaceTextureDestroyed(st: SurfaceTexture): Boolean { stop(); return true }
      override fun onSurfaceTextureUpdated(st: SurfaceTexture) = Unit
    }
  }

  override fun onAttachedToWindow() { super.onAttachedToWindow(); if (texture.isAvailable) start() }
  override fun onDetachedFromWindow() { stop(); super.onDetachedFromWindow() }

  // ---------- lifecycle ----------
  private fun start() {
    if (alive) return
    if (ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
      fail("Camera permission not granted"); return
    }
    alive = true; firstSent = false
    displayRotation = rotationDegrees()
    workThread = HandlerThread("gpupixel-work").also { it.start(); work = Handler(it.looper) }
    camThread = HandlerThread("gpupixel-cam").also { it.start(); cam = Handler(it.looper) }
    work?.post {
      try {
        GPUPixel.Init(context.applicationContext)
        val s = GPUPixelSourceRawData.Create(); val b = GPUPixelFilter.Create(GPUPixelFilter.BEAUTY_FACE_FILTER)
        val r = GPUPixelFilter.Create(GPUPixelFilter.FACE_RESHAPE_FILTER); val o = GPUPixelSinkRawData.Create()
        s.AddSink(b); b.AddSink(r); r.AddSink(o)
        source = s; beauty = b; reshape = r; raw = o
        applyLevels()
        detector = try { FaceDetector.Create() } catch (_: Throwable) { null }
        main.post { openCamera() }
      } catch (t: Throwable) { fail("Beauty init: ${t.message}") }
    }
  }

  private fun stop() {
    if (!alive) return
    alive = false
    recorder?.let { stopRecording() }
    photo?.reject("E_STOPPED", "Camera stopped", null); photo = null
    closeCamera()
    val ct = camThread; camThread = null; cam = null
    ct?.quitSafely(); try { ct?.join(1500) } catch (_: Throwable) { }
    val wt = workThread; val w = work; workThread = null; work = null
    // Runs after any frame already queued on the worker → no use-after-destroy.
    w?.post {
      try { detector?.destroy() } catch (_: Throwable) { }
      try { beauty?.Destroy(); reshape?.Destroy(); source?.Destroy(); raw?.Destroy() } catch (_: Throwable) { }
      detector = null; beauty = null; reshape = null; source = null; raw = null
      preview?.recycle(); preview = null
    }
    wt?.quitSafely()
    busy.set(false)
  }

  // ---------- props ----------
  fun setFacing(f: String) {
    if (f == facing) return
    facing = f
    if (alive) { closeCamera(); openCamera() }
  }
  fun setTorch(t: Boolean) { torch = t; repeat() }
  fun setLevel(key: String, v: Float) {
    val i = when (key) { "smooth" -> 0; "white" -> 1; "thin" -> 2; else -> 3 }
    lv[i] = v.coerceIn(0f, 1f)
    work?.post { applyLevels() }
  }
  /** Same scales as the GPUPixel demo seek bars. Worker thread only. */
  private fun applyLevels() {
    try {
      beauty?.SetProperty("skin_smoothing", lv[0]); beauty?.SetProperty("whiteness", lv[1])
      reshape?.SetProperty("thin_face", lv[2] / 16f); reshape?.SetProperty("big_eye", lv[3] / 4f)
    } catch (_: Throwable) { }
  }

  // ---------- camera ----------
  private fun openCamera() {
    if (!alive || opening || device != null) return
    val h = cam ?: return
    opening = true
    try {
      val mgr = context.getSystemService(Context.CAMERA_SERVICE) as CameraManager
      val want = if (facing == "front") CameraCharacteristics.LENS_FACING_FRONT else CameraCharacteristics.LENS_FACING_BACK
      val id = mgr.cameraIdList.firstOrNull { mgr.getCameraCharacteristics(it).get(CameraCharacteristics.LENS_FACING) == want }
        ?: mgr.cameraIdList.first()
      val ch = mgr.getCameraCharacteristics(id)
      sensor = ch.get(CameraCharacteristics.SENSOR_ORIENTATION) ?: 0
      front = ch.get(CameraCharacteristics.LENS_FACING) == CameraCharacteristics.LENS_FACING_FRONT
      val size = pickSize(ch.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP)!!.getOutputSizes(ImageFormat.YUV_420_888))
      reader = ImageReader.newInstance(size.width, size.height, ImageFormat.YUV_420_888, 3).also { it.setOnImageAvailableListener({ r -> onImage(r) }, h) }
      mgr.openCamera(id, object : CameraDevice.StateCallback() {
        override fun onOpened(d: CameraDevice) { opening = false; if (!alive) { d.close(); return }; device = d; startSession() }
        override fun onDisconnected(d: CameraDevice) { opening = false; d.close(); if (device === d) device = null }
        override fun onError(d: CameraDevice, e: Int) { opening = false; d.close(); if (device === d) device = null; fail("Camera error $e") }
      }, h)
    } catch (t: Throwable) { opening = false; fail("Camera open: ${t.message}") }
  }

  /** Fixed 1280x720 processing size (closest 16:9 ≤720p) — identical on every phone. */
  private fun pickSize(sizes: Array<Size>): Size =
    sizes.filter { it.width * 9 == it.height * 16 && it.width <= 1280 }.maxByOrNull { it.width }
      ?: sizes.minByOrNull { Math.abs(it.width * it.height - 1280 * 720) }!!

  private fun startSession() {
    val d = device ?: return; val r = reader ?: return
    try {
      request = d.createCaptureRequest(CameraDevice.TEMPLATE_RECORD).also {
        it.addTarget(r.surface)
        it.set(CaptureRequest.CONTROL_AF_MODE, CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_VIDEO)
      }
      @Suppress("DEPRECATION")
      d.createCaptureSession(listOf(r.surface), object : CameraCaptureSession.StateCallback() {
        override fun onConfigured(s: CameraCaptureSession) { if (!alive || device !== d) { s.close(); return }; session = s; repeat() }
        override fun onConfigureFailed(s: CameraCaptureSession) { fail("Camera session failed") }
      }, cam)
    } catch (t: Throwable) { fail("Camera session: ${t.message}") }
  }

  private fun repeat() {
    val s = session ?: return; val b = request ?: return
    try {
      b.set(CaptureRequest.FLASH_MODE, if (torch && !front) CaptureRequest.FLASH_MODE_TORCH else CaptureRequest.FLASH_MODE_OFF)
      s.setRepeatingRequest(b.build(), null, cam)
    } catch (_: Throwable) { }
  }

  private fun closeCamera() {
    try { session?.close() } catch (_: Throwable) { }
    try { device?.close() } catch (_: Throwable) { }
    try { reader?.close() } catch (_: Throwable) { }
    session = null; device = null; reader = null; request = null; opening = false
  }

  // ---------- frames ----------
  /** Camera thread: always closes the Image; drops the frame if the worker is still busy (backpressure). */
  private fun onImage(r: ImageReader) {
    val img = try { r.acquireLatestImage() } catch (_: Throwable) { null } ?: return
    if (!alive || !busy.compareAndSet(false, true)) { img.close(); return }
    val w = img.width; val h = img.height
    val rgba = try { GPUPixel.YUV_420_888toRGBA(img) } catch (_: Throwable) { null } finally { img.close() }
    val wk = work
    if (rgba == null || wk == null || !wk.post { process(rgba, w, h) }) busy.set(false)
  }

  /** Worker thread. */
  private fun process(rgba: ByteArray, w: Int, h: Int) {
    try {
      val src = source ?: return; val out = raw ?: return
      val rot = if (front) (sensor + displayRotation) % 360 else (sensor - displayRotation + 360) % 360
      val data = GPUPixel.rotateRgbaImage(rgba, w, h, rot)
      val ow = if (rot == 90 || rot == 270) h else w
      val oh = if (rot == 90 || rot == 270) w else h
      detector?.let { d ->
        val lm = try { d.detect(data, ow, oh, ow * 4, FaceDetector.GPUPIXEL_MODE_FMT_VIDEO, FaceDetector.GPUPIXEL_FRAME_TYPE_RGBA) } catch (_: Throwable) { null }
        if (lm != null && lm.isNotEmpty()) reshape?.SetProperty("face_landmark", lm)
      }
      src.ProcessData(data, ow, oh, ow * 4, GPUPixelSourceRawData.FRAME_TYPE_RGBA)
      val buf = out.GetRgbaBuffer() ?: return
      val rw = out.GetWidth()
      val rh = if (rw > 0) buf.size / (rw * 4) else 0
      if (rw <= 0 || rh <= 0) return
      lastW = rw; lastH = rh
      draw(buf, rw, rh)
      if (!firstSent) { firstSent = true; main.post { if (alive) onFirstFrame(mapOf("width" to rw, "height" to rh)) } }
      photo?.let { p -> photo = null; savePhoto(buf, rw, rh, front, p) }
      recorder?.frame(buf, rw, rh)
    } catch (t: Throwable) {
      fail("Beauty frame: ${t.message}")
    } finally { busy.set(false) }
  }

  /** Worker thread: center-crop fill (no stretch), mirrored for the front camera; bitmap reused. */
  private fun draw(rgba: ByteArray, w: Int, h: Int) {
    if (!alive || !texture.isAvailable) return
    var b = preview
    if (b == null || b.width != w || b.height != h) { b?.recycle(); b = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888); preview = b }
    b!!.copyPixelsFromBuffer(ByteBuffer.wrap(rgba, 0, w * h * 4))
    val c = try { texture.lockCanvas() } catch (_: Throwable) { null } ?: return
    try {
      val vw = c.width.toFloat(); val vh = c.height.toFloat()
      val s = maxOf(vw / w, vh / h)
      val dw = w * s; val dh = h * s
      c.drawColor(Color.BLACK)
      if (front) c.scale(-1f, 1f, vw / 2, 0f)
      c.drawBitmap(b, null, RectF((vw - dw) / 2, (vh - dh) / 2, (vw + dw) / 2, (vh + dh) / 2), PAINT)
    } finally { try { texture.unlockCanvasAndPost(c) } catch (_: Throwable) { } }
  }

  private fun rotationDegrees(): Int = when (appContext.currentActivity?.windowManager?.defaultDisplay?.rotation) {
    Surface.ROTATION_90 -> 90; Surface.ROTATION_180 -> 180; Surface.ROTATION_270 -> 270; else -> 0
  }

  private fun fail(msg: String) { main.post { onCameraError(mapOf("message" to msg)) } }

  // ---------- capture ----------
  fun takePicture(p: Promise) {
    if (!alive || !firstSent) { p.reject("E_NOT_READY", "Camera is not ready yet.", null); return }
    photo = p
  }

  private fun savePhoto(rgba: ByteArray, w: Int, h: Int, mirror: Boolean, p: Promise) {
    try {
      val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
      bmp.copyPixelsFromBuffer(ByteBuffer.wrap(rgba, 0, w * h * 4))
      val out = if (mirror) Bitmap.createBitmap(bmp, 0, 0, w, h, Matrix().apply { preScale(-1f, 1f) }, false) else bmp
      val f = File(context.cacheDir, "gpupixel-${System.currentTimeMillis()}.jpg")
      FileOutputStream(f).use { out.compress(Bitmap.CompressFormat.JPEG, 95, it) }
      if (out !== bmp) out.recycle(); bmp.recycle()
      p.resolve("file://${f.absolutePath}")
    } catch (t: Throwable) { p.reject("E_PHOTO", "Save photo: ${t.message}", t) }
  }

  fun startRecording(mute: Boolean, maxSeconds: Double, p: Promise) {
    if (recorder != null) { p.reject("E_BUSY", "Already recording", null); return }
    val rw = lastW; val rh = lastH
    if (!alive || !firstSent || rw <= 0 || rh <= 0) { p.reject("E_NOT_READY", "Camera is not ready yet.", null); return }
    try {
      val mic = !mute && ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
      val f = File(context.cacheDir, "gpupixel-${System.currentTimeMillis()}.mp4")
      recPromise = p
      recorder = Recorder(f, rw and 1.inv(), rh and 1.inv(), front, mic)
      if (maxSeconds > 0) main.postDelayed(stopTask, (maxSeconds * 1000).toLong())
    } catch (t: Throwable) { recorder = null; recPromise = null; p.reject("E_REC", "Recorder: ${t.message}", t) }
  }

  private val stopTask = Runnable { stopRecording() }

  fun stopRecording() {
    val r = recorder ?: return
    recorder = null
    val p = recPromise; recPromise = null
    main.removeCallbacks(stopTask)
    Thread {
      try { p?.resolve("file://${r.finish().absolutePath}") } catch (t: Throwable) { p?.reject("E_REC", "Recording: ${t.message}", t) }
    }.start()
  }

  companion object { private val PAINT = Paint(Paint.FILTER_BITMAP_FLAG) }
}
