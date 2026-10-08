package expo.modules.beautygl

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.SurfaceTexture
import android.hardware.camera2.CameraCaptureSession
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraDevice
import android.hardware.camera2.CameraManager
import android.hardware.camera2.CaptureRequest
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import android.util.Range
import android.util.Size
import android.view.Surface
import android.view.TextureView
import androidx.core.content.ContextCompat
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.Promise
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import java.io.File
import java.io.FileOutputStream

/** Camera2 → GlRenderer (zero-copy beauty) → TextureView. Camera callbacks on their own thread; nothing heavy on UI. */
@SuppressLint("ViewConstructor", "MissingPermission")
class BeautyGlView(context: Context, appContext: AppContext) : ExpoView(context, appContext), GlRenderer.Listener {
  override val shouldUseAndroidLayout = true
  private val onFirstFrame by EventDispatcher()
  private val onCameraError by EventDispatcher()
  private val onRecordStart by EventDispatcher()

  private val texture = TextureView(context)
  private val main = Handler(Looper.getMainLooper())
  private var camThread: HandlerThread? = null
  private var cam: Handler? = null
  private var renderer: GlRenderer? = null
  private var device: CameraDevice? = null
  private var session: CameraCaptureSession? = null
  private var request: CaptureRequest.Builder? = null
  private var input: Surface? = null
  private var alive = false
  private var facing = "front"
  private var torch = false
  private var front = true
  private var sm = 0f
  private var wh = 0f
  private var openedAt = 0L
  private var stream = Size(1280, 720)
  private var encoder: Encoder? = null
  private var recPromise: Promise? = null

  init {
    addView(texture, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
    texture.isOpaque = true
    texture.surfaceTextureListener = object : TextureView.SurfaceTextureListener {
      override fun onSurfaceTextureAvailable(st: SurfaceTexture, w: Int, h: Int) = start()
      override fun onSurfaceTextureSizeChanged(st: SurfaceTexture, w: Int, h: Int) { renderer?.setViewSize(w, h) }
      override fun onSurfaceTextureDestroyed(st: SurfaceTexture): Boolean { stop(); return true }
      override fun onSurfaceTextureUpdated(st: SurfaceTexture) = Unit
    }
  }

  override fun onAttachedToWindow() { super.onAttachedToWindow(); if (texture.isAvailable) start() }
  override fun onDetachedFromWindow() { stop(); super.onDetachedFromWindow() }

  fun setFacing(f: String) { if (f == facing) return; facing = f; if (alive) { stop(); start() } }
  fun setTorch(t: Boolean) { torch = t; repeat() }
  fun setLevels(s: Float, w: Float) { sm = s; wh = w; renderer?.levels(s, w) }

  // ---------- lifecycle ----------
  private fun start() {
    if (alive || !texture.isAvailable) return
    if (ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) { fail("Camera permission not granted"); return }
    alive = true
    openedAt = SystemClock.elapsedRealtime()
    try {
      val mgr = context.getSystemService(Context.CAMERA_SERVICE) as CameraManager
      val want = if (facing == "front") CameraCharacteristics.LENS_FACING_FRONT else CameraCharacteristics.LENS_FACING_BACK
      val id = mgr.cameraIdList.firstOrNull { mgr.getCameraCharacteristics(it).get(CameraCharacteristics.LENS_FACING) == want } ?: mgr.cameraIdList.first()
      val ch = mgr.getCameraCharacteristics(id)
      val sensor = ch.get(CameraCharacteristics.SENSOR_ORIENTATION) ?: 0
      front = ch.get(CameraCharacteristics.LENS_FACING) == CameraCharacteristics.LENS_FACING_FRONT
      stream = pickSize(ch.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP)!!.getOutputSizes(SurfaceTexture::class.java))
      val rot = Orientation.rotation(sensor, displayRotation(), front)
      val upright = if (rot % 180 == 0) stream else Size(stream.height, stream.width)
      val realtime = ch.get(CameraCharacteristics.SENSOR_INFO_TIMESTAMP_SOURCE) == CameraCharacteristics.SENSOR_INFO_TIMESTAMP_SOURCE_REALTIME
      val tsOffset = if (realtime) System.nanoTime() - SystemClock.elapsedRealtimeNanos() else 0L
      val fps = ch.get(CameraCharacteristics.CONTROL_AE_AVAILABLE_TARGET_FPS_RANGES)
        ?.filter { it.upper <= 30 }?.maxWithOrNull(compareBy<Range<Int>>({ it.upper }, { it.lower }))
      camThread = HandlerThread("beauty-cam").also { it.start(); cam = Handler(it.looper) }
      // GL init and camera open run in parallel; the session starts once both are ready.
      renderer = GlRenderer(this).also {
        it.levels(sm, wh)
        it.start(texture.surfaceTexture!!, texture.width, texture.height, stream.width, stream.height, upright.width, upright.height, tsOffset, Orientation.matrix(rot, front))
      }
      mgr.openCamera(id, object : CameraDevice.StateCallback() {
        override fun onOpened(d: CameraDevice) { if (!alive) { d.close(); return }; device = d; startSession(fps) }
        override fun onDisconnected(d: CameraDevice) { d.close(); if (device === d) device = null }
        override fun onError(d: CameraDevice, e: Int) { d.close(); if (device === d) device = null; fail("Camera error $e") }
      }, cam)
    } catch (t: Throwable) { fail("Camera open: ${t.message}") }
  }

  private fun stop() {
    if (!alive) return
    alive = false
    if (encoder != null) stopRecording()
    try { session?.close() } catch (_: Throwable) { }
    try { device?.close() } catch (_: Throwable) { }
    session = null; device = null; request = null; input = null
    renderer?.release(); renderer = null
    camThread?.quitSafely(); camThread = null; cam = null
  }

  /** 16:9 ≤ 1280x720 (same rule on every phone). */
  private fun pickSize(sizes: Array<Size>): Size =
    sizes.filter { it.width * 9 == it.height * 16 && it.width <= 1280 }.maxByOrNull { it.width }
      ?: sizes.minByOrNull { Math.abs(it.width * it.height - 1280 * 720) }!!

  private fun displayRotation(): Int = when (appContext.currentActivity?.windowManager?.defaultDisplay?.rotation) {
    Surface.ROTATION_90 -> 90; Surface.ROTATION_180 -> 180; Surface.ROTATION_270 -> 270; else -> 0
  }

  // ---------- GlRenderer.Listener (GL thread) ----------
  override fun onInputReady(surface: Surface) { cam?.post { input = surface; startSession(null) } }
  override fun onFirstFrame() {
    Log.i(GlRenderer.TAG, "open→first frame ${SystemClock.elapsedRealtime() - openedAt} ms")
    main.post { if (alive) onFirstFrame(mapOf("ms" to (SystemClock.elapsedRealtime() - openedAt))) }
  }
  override fun onRecordStart() { main.post { onRecordStart(mapOf<String, Any>()) } }
  override fun onError(message: String) = fail(message)

  private var fpsRange: Range<Int>? = null

  /** Runs when both the camera device and the GL input surface exist. */
  private fun startSession(fps: Range<Int>?) {
    if (fps != null) fpsRange = fps
    val d = device ?: return
    val s = input ?: return
    if (session != null) return
    try {
      request = d.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW).also {
        it.addTarget(s)
        it.set(CaptureRequest.CONTROL_AF_MODE, CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_VIDEO)
        fpsRange?.let { r -> it.set(CaptureRequest.CONTROL_AE_TARGET_FPS_RANGE, r) }
        it.set(CaptureRequest.NOISE_REDUCTION_MODE, CaptureRequest.NOISE_REDUCTION_MODE_FAST)
        it.set(CaptureRequest.EDGE_MODE, CaptureRequest.EDGE_MODE_FAST)
      }
      @Suppress("DEPRECATION")
      d.createCaptureSession(listOf(s), object : CameraCaptureSession.StateCallback() {
        override fun onConfigured(cs: CameraCaptureSession) { if (!alive || device !== d) { cs.close(); return }; session = cs; repeat() }
        override fun onConfigureFailed(cs: CameraCaptureSession) { fail("Camera session failed") }
      }, cam)
    } catch (t: Throwable) { fail("Camera session: ${t.message}") }
  }

  private fun repeat() {
    val s = session ?: return
    val b = request ?: return
    try {
      b.set(CaptureRequest.FLASH_MODE, if (torch && !front) CaptureRequest.FLASH_MODE_TORCH else CaptureRequest.FLASH_MODE_OFF)
      s.setRepeatingRequest(b.build(), null, cam)
    } catch (_: Throwable) { }
  }

  private fun fail(msg: String) { main.post { onCameraError(mapOf("message" to msg)) } }

  // ---------- capture ----------
  fun takePicture(p: Promise) {
    val r = renderer ?: return p.reject("E_NOT_READY", "Camera is not ready yet.", null)
    r.capture { bmp -> saveJpeg(bmp, p) }
  }

  private fun saveJpeg(bmp: Bitmap?, p: Promise) {
    if (bmp == null) { p.reject("E_PHOTO", "Photo capture failed", null); return }
    Thread {
      try {
        val f = File(context.cacheDir, "beauty-${System.currentTimeMillis()}.jpg")
        FileOutputStream(f).use { bmp.compress(Bitmap.CompressFormat.JPEG, 95, it) }
        p.resolve("file://${f.absolutePath}")
      } catch (t: Throwable) { p.reject("E_PHOTO", "Save photo: ${t.message}", t) } finally { bmp.recycle() }
    }.start()
  }

  fun startRecording(mute: Boolean, maxSeconds: Double, p: Promise) {
    val r = renderer
    if (r == null || encoder != null) { p.reject("E_NOT_READY", "Camera is not ready yet.", null); return }
    try {
      val rot = if (stream.width >= stream.height) Size(stream.height, stream.width) else stream
      val mic = !mute && ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
      val e = Encoder(File(context.cacheDir, "beauty-${System.currentTimeMillis()}.mp4"), rot.width and 1.inv(), rot.height and 1.inv(), mic)
      encoder = e; recPromise = p
      r.startRecording(e)
      if (maxSeconds > 0) main.postDelayed(stopTask, (maxSeconds * 1000).toLong())
    } catch (t: Throwable) { encoder = null; recPromise = null; p.reject("E_REC", "Recorder: ${t.message}", t) }
  }

  private val stopTask = Runnable { stopRecording() }

  fun stopRecording() {
    val e = encoder ?: return
    encoder = null
    val p = recPromise; recPromise = null
    main.removeCallbacks(stopTask)
    val r = renderer
    Thread {
      try { r?.stopRecording(); p?.resolve("file://${e.finish().absolutePath}") }
      catch (t: Throwable) { p?.reject("E_REC", "Recording: ${t.message}", t) }
    }.start()
  }
}
