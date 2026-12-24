package expo.modules.liveaudio

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * The phone's side of the live audio (Android). LiveKit plays the voices as MEDIA in normal mode; this module makes sure the
 * phone treats the live that way from the first to the last second:
 * - the volume keys always change the media volume, also in the moments when nobody else is talking (without this the phone
 *   falls back to the ringer whenever no sound is playing);
 * - audio focus is held by one owner and taken back when it was lost for good;
 * - every change of focus and output is reported ("onAudio"), and state() tells what is set right now.
 * All calls touch the audio settings on the main thread only, so two callers can never interleave.
 */
class LiveAudioModule : Module() {
  private val main = Handler(Looper.getMainLooper())
  private var on = false
  private var focus = "none"
  private var request: AudioFocusRequest? = null
  private var volumeStream = AudioManager.USE_DEFAULT_STREAM_TYPE

  private val am: AudioManager? get() = appContext.reactContext?.getSystemService(Context.AUDIO_SERVICE) as? AudioManager

  private val focusListener = AudioManager.OnAudioFocusChangeListener { c ->
    focus = when (c) {
      AudioManager.AUDIOFOCUS_GAIN -> "held"
      AudioManager.AUDIOFOCUS_LOSS -> "lost"
      AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> "paused"
      AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK -> "ducked"
      else -> "code $c"
    }
    report("focus $focus")
  }

  private val devices = object : AudioDeviceCallback() {
    override fun onAudioDevicesAdded(l: Array<out AudioDeviceInfo>) { report("output added: " + names(l)) }
    override fun onAudioDevicesRemoved(l: Array<out AudioDeviceInfo>) { report("output removed: " + names(l)) }
  }

  private fun names(l: Array<out AudioDeviceInfo>) = l.filter { it.isSink }.joinToString(",") { nameOf(it.type) }

  private fun nameOf(t: Int) = when (t) {
    AudioDeviceInfo.TYPE_BUILTIN_SPEAKER -> "speaker"
    AudioDeviceInfo.TYPE_BUILTIN_EARPIECE -> "earpiece"
    AudioDeviceInfo.TYPE_WIRED_HEADSET, AudioDeviceInfo.TYPE_WIRED_HEADPHONES, AudioDeviceInfo.TYPE_USB_HEADSET -> "headset"
    AudioDeviceInfo.TYPE_BLUETOOTH_A2DP -> "bluetooth"
    AudioDeviceInfo.TYPE_BLUETOOTH_SCO -> "bluetooth-call"
    else -> "type$t"
  }

  private fun report(what: String) { try { sendEvent("onAudio", mapOf("what" to what)) } catch (_: Throwable) { } }

  private fun keys(stream: Int) {
    val a = appContext.currentActivity ?: return
    a.volumeControlStream = stream
    volumeStream = stream
  }

  @Suppress("DEPRECATION")
  private fun takeFocus() {
    val m = am ?: return
    val r = if (Build.VERSION.SDK_INT >= 26) {
      val q = request ?: AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
        .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
        .setOnAudioFocusChangeListener(focusListener, main).build().also { request = it }
      m.requestAudioFocus(q)
    } else m.requestAudioFocus(focusListener, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN)
    focus = if (r == AudioManager.AUDIOFOCUS_REQUEST_GRANTED) "held" else "refused"
    report("focus $focus")
  }

  @Suppress("DEPRECATION")
  private fun dropFocus() {
    val m = am ?: return
    if (Build.VERSION.SDK_INT >= 26) request?.let { m.abandonAudioFocusRequest(it) } else m.abandonAudioFocus(focusListener)
    request = null
    focus = "none"
  }

  private fun safely(f: () -> Unit) { main.post { try { f() } catch (t: Throwable) { report("error: ${t.message}") } } }

  @Suppress("DEPRECATION")
  override fun definition() = ModuleDefinition {
    Name("LiveAudio")
    Events("onAudio")

    /** The live starts (or something was found changed): media mode, media volume keys, audio focus. */
    Function("start") {
      safely {
        val m = am ?: return@safely
        if (!on) { on = true; m.registerAudioDeviceCallback(devices, main) }
        keys(AudioManager.STREAM_MUSIC)
        // Only our own setting is taken back; a real phone call (MODE_IN_CALL / MODE_RINGTONE) is left alone.
        if (m.mode == AudioManager.MODE_IN_COMMUNICATION) m.mode = AudioManager.MODE_NORMAL
        if (focus != "held" && focus != "paused" && focus != "ducked") takeFocus()
      }
    }
    Function("stop") {
      safely {
        if (!on) return@safely
        on = false
        am?.unregisterAudioDeviceCallback(devices)
        dropFocus()
        keys(AudioManager.USE_DEFAULT_STREAM_TYPE)
      }
    }
    // Android gives a returning activity its own settings back: set ours again.
    OnActivityEntersForeground { if (on) safely { keys(AudioManager.STREAM_MUSIC) } }

    Function("state") {
      val m = am
      if (m == null) null else mapOf(
        "mode" to when (m.mode) { AudioManager.MODE_NORMAL -> "normal"; AudioManager.MODE_IN_COMMUNICATION -> "communication"; AudioManager.MODE_IN_CALL -> "call"; AudioManager.MODE_RINGTONE -> "ringing"; else -> "mode${m.mode}" },
        "focus" to focus,
        "keys" to when (volumeStream) { AudioManager.STREAM_MUSIC -> "media"; AudioManager.USE_DEFAULT_STREAM_TYPE -> "default"; else -> "stream$volumeStream" },
        "volume" to m.getStreamVolume(AudioManager.STREAM_MUSIC),
        "maxVolume" to m.getStreamMaxVolume(AudioManager.STREAM_MUSIC),
        "speaker" to m.isSpeakerphoneOn,
        "outputs" to names(m.getDevices(AudioManager.GET_DEVICES_OUTPUTS)).split(",").distinct().joinToString(","),
        // Is the voice player of WebRTC running at the system level? (media usage + speech content = ours)
        "voice" to (if (Build.VERSION.SDK_INT >= 26) m.activePlaybackConfigurations.any { it.audioAttributes.usage == AudioAttributes.USAGE_MEDIA && it.audioAttributes.contentType == AudioAttributes.CONTENT_TYPE_SPEECH } else null)
      )
    }

    /** Facts about this installation, for the admin's Google Play check: Google sells only to the real app id. */
    Function("install") {
      val c = appContext.reactContext
      if (c == null) null else {
        val pm = c.packageManager
        val from = try { if (Build.VERSION.SDK_INT >= 30) pm.getInstallSourceInfo(c.packageName).installingPackageName else pm.getInstallerPackageName(c.packageName) } catch (_: Throwable) { null }
        val store = try { pm.getPackageInfo("com.android.vending", 0).versionName } catch (_: Throwable) { null }
        mapOf("id" to c.packageName, "from" to (from ?: ""), "store" to (store ?: ""))
      }
    }

    OnDestroy { main.post { try { if (on) { on = false; am?.unregisterAudioDeviceCallback(devices); dropFocus() } } catch (_: Throwable) { } } }
  }
}
