package expo.modules.beautygl

import android.annotation.SuppressLint
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.AudioTimestamp
import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaFormat
import android.media.MediaMuxer
import android.media.MediaRecorder
import android.view.Surface
import java.io.File
import java.nio.ByteBuffer

/**
 * H.264 from the GL input surface (pts = camera timestamp mapped to CLOCK_MONOTONIC) + AAC from AudioRecord
 * (pts = AudioRecord.getTimestamp MONOTONIC, i.e. the capture time of each sample, so input latency is compensated).
 * The file timeline starts at the first video frame; earlier audio is dropped.
 */
@SuppressLint("MissingPermission")
class Encoder(private val file: File, w: Int, h: Int, withAudio: Boolean) {
  private val video = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_VIDEO_AVC)
  private val audio = if (withAudio) MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_AUDIO_AAC) else null
  private val muxer = MediaMuxer(file.absolutePath, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
  val surface: Surface
  @Volatile private var running = true
  private var vTrack = -1
  private var aTrack = -1
  private var started = false
  private var t0 = -1L
  private var lastV = -1L
  private var lastA = -1L
  private val pending = ArrayList<Triple<Boolean, ByteArray, MediaCodec.BufferInfo>>()
  private val threads = ArrayList<Thread>()
  private var mic: AudioRecord? = null

  init {
    val vf = MediaFormat.createVideoFormat(MediaFormat.MIMETYPE_VIDEO_AVC, w, h).apply {
      setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface)
      setInteger(MediaFormat.KEY_BIT_RATE, 6_000_000)
      setInteger(MediaFormat.KEY_FRAME_RATE, 30)
      setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 1)
    }
    video.configure(vf, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
    surface = video.createInputSurface()
    video.start()
    threads += Thread({ drain(video, true) }, "beauty-venc")
    audio?.let { a ->
      val af = MediaFormat.createAudioFormat(MediaFormat.MIMETYPE_AUDIO_AAC, RATE, 1).apply {
        setInteger(MediaFormat.KEY_AAC_PROFILE, MediaCodecInfo.CodecProfileLevel.AACObjectLC)
        setInteger(MediaFormat.KEY_BIT_RATE, 128_000)
        setInteger(MediaFormat.KEY_MAX_INPUT_SIZE, 8192)
      }
      a.configure(af, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
      a.start()
      val min = AudioRecord.getMinBufferSize(RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
      mic = AudioRecord(MediaRecorder.AudioSource.CAMCORDER, RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, maxOf(min, 8192))
        .also { it.startRecording() }
      threads += Thread({ feedAudio(a) }, "beauty-mic")
      threads += Thread({ drain(a, false) }, "beauty-aenc")
    }
    threads.forEach { it.start() }
  }

  private fun feedAudio(a: MediaCodec) {
    val rec = mic ?: return
    val ts = AudioTimestamp()
    var frames = 0L
    while (running) {
      val i = try { a.dequeueInputBuffer(10_000) } catch (_: Throwable) { break }
      if (i < 0) continue
      val buf = a.getInputBuffer(i) ?: continue
      buf.clear()
      val n = rec.read(buf, minOf(buf.capacity(), 4096))
      if (n <= 0) { a.queueInputBuffer(i, 0, 0, maxOf(0L, lastA), 0); continue }
      val ptsNs = if (rec.getTimestamp(ts, AudioTimestamp.TIMEBASE_MONOTONIC) == AudioRecord.SUCCESS)
        ts.nanoTime + (frames - ts.framePosition) * 1_000_000_000L / RATE
      else System.nanoTime() - (n / 2) * 1_000_000_000L / RATE
      frames += n / 2
      a.queueInputBuffer(i, 0, n, ptsNs / 1000, 0)
    }
    try {
      val i = a.dequeueInputBuffer(500_000)
      if (i >= 0) a.queueInputBuffer(i, 0, 0, System.nanoTime() / 1000, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
    } catch (_: Throwable) { }
  }

  private fun drain(codec: MediaCodec, isVideo: Boolean) {
    val info = MediaCodec.BufferInfo()
    var deadline = Long.MAX_VALUE
    while (System.currentTimeMillis() < deadline) {
      if (!running && deadline == Long.MAX_VALUE) deadline = System.currentTimeMillis() + 3000
      val i = try { codec.dequeueOutputBuffer(info, 10_000) } catch (_: Throwable) { break }
      if (i == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) { addTrack(codec.outputFormat, isVideo); continue }
      if (i < 0) continue
      val buf = codec.getOutputBuffer(i)
      if (info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG != 0) info.size = 0
      if (buf != null && info.size > 0) {
        val bytes = ByteArray(info.size)
        buf.position(info.offset); buf.get(bytes)
        write(isVideo, bytes, MediaCodec.BufferInfo().apply { set(0, info.size, info.presentationTimeUs, info.flags) })
      }
      codec.releaseOutputBuffer(i, false)
      if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) break
    }
  }

  @Synchronized private fun addTrack(f: MediaFormat, isVideo: Boolean) {
    if (isVideo) vTrack = muxer.addTrack(f) else aTrack = muxer.addTrack(f)
    if (vTrack >= 0 && (audio == null || aTrack >= 0)) {
      muxer.start(); started = true
      pending.sortBy { it.third.presentationTimeUs }
      pending.forEach { (v, b, inf) -> put(v, b, inf) }
      pending.clear()
    }
  }

  @Synchronized private fun write(isVideo: Boolean, b: ByteArray, inf: MediaCodec.BufferInfo) {
    if (started) put(isVideo, b, inf) else pending += Triple(isVideo, b, inf)
  }

  private fun put(isVideo: Boolean, b: ByteArray, inf: MediaCodec.BufferInfo) {
    if (t0 < 0) { if (!isVideo) return; t0 = inf.presentationTimeUs }
    val pts = inf.presentationTimeUs - t0
    if (pts < 0) return
    if (isVideo) { if (pts <= lastV) return; lastV = pts } else { if (pts <= lastA) return; lastA = pts }
    inf.presentationTimeUs = pts
    muxer.writeSampleData(if (isVideo) vTrack else aTrack, ByteBuffer.wrap(b), inf)
  }

  /** Flushes both encoders and returns the MP4 (call after the GL surface was detached). */
  fun finish(): File {
    running = false
    try { video.signalEndOfInputStream() } catch (_: Throwable) { }
    threads.forEach { it.join(4000) }
    try { mic?.stop() } catch (_: Throwable) { }
    mic?.release()
    listOfNotNull(video, audio).forEach { c -> try { c.stop() } catch (_: Throwable) { }; c.release() }
    surface.release()
    val ok = synchronized(this) { started && t0 >= 0 }
    try { if (started) muxer.stop() } finally { muxer.release() }
    if (!ok) throw IllegalStateException("No video frames were recorded")
    return file
  }

  companion object { private const val RATE = 44100 }
}
