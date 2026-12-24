// The audio of a live, in one place: the phone's audio session, and a guard that keeps the other people audible.
//
// Session: every start / stop goes through one queue with ONE wanted state. LiveKit's own start() is ignored while an earlier
// stop() is still waiting, so "stop, start" at a reconnect ended as "stopped". Here a stop waits a moment and is cancelled by a
// new start, and a start after a real stop waits until the stop is done.
//
// Guard: WebRTC plays all remote voices through ONE phone player. It is closed when the last voice leaves and opened again for
// the next one (layout change, guests leaving, PK start). If opening it fails, or it breaks while playing, WebRTC never tries
// again: the others still hear you, you hear nobody. The guard sees that voice data arrives but nothing is played, and opens
// the player again. In browsers it also restarts sound that the browser blocked or paused.
import { Platform } from 'react-native';
import { ConnectionState, RoomEvent, Track, type RemoteTrackPublication, type Room } from 'livekit-client';
import { hasPhoneAudio, onPhoneAudio, phoneAudio, startPhoneAudio, stopPhoneAudio } from '../../modules/live-audio';
import { isAppActive } from './appActive';
import { diag } from './liveDiag';

const IS_WEB = Platform.OS === 'web';
const TICK_MS = 2000;

// ---- session ----
/** The same for every role (host, guest, viewer, player): media sound on the loudspeaker. Bluetooth and headsets are chosen by
 *  the phone itself for media (asking for it by hand opened a phone-call channel that carries no media sound). */
const LIVE_AUDIO = {
  manageAudioFocus: !hasPhoneAudio, audioMode: 'normal', audioFocusMode: 'gain', audioStreamType: 'music',
  audioAttributesUsageType: 'media', audioAttributesContentType: 'speech', forceHandleAudioRouting: false,
} as const;
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
let holders = 0;
let running = false;
let stopT: ReturnType<typeof setTimeout> | null = null;
let queue: Promise<void> = Promise.resolve();

async function sync() {
  const want = holders > 0;
  if (want === running) { if (want) startPhoneAudio(); return; }
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { AudioSession } = require('@livekit/react-native') as typeof import('@livekit/react-native');
  try {
    if (want) {
      await AudioSession.configureAudio({ android: { preferredOutputList: ['bluetooth', 'headset', 'speaker'], audioTypeOptions: LIVE_AUDIO }, ios: { defaultOutput: 'speaker' } });
      await AudioSession.startAudioSession();
      running = true; startPhoneAudio(); diag('audio', 'session started');
    } else {
      stopPhoneAudio(); await AudioSession.stopAudioSession();
      running = false; diag('audio', 'session stopped');
      await wait(400); // the phone finishes the stop on its own thread; a start before that would be lost
    }
  } catch (e) { diag('audio', `session error: ${String(e)}`); }
}
export function holdAudioSession(): Promise<void> {
  if (IS_WEB) return Promise.resolve();
  holders += 1;
  if (stopT) { clearTimeout(stopT); stopT = null; }
  queue = queue.then(sync);
  return queue;
}
export function dropAudioSession() {
  if (IS_WEB) return;
  holders = Math.max(0, holders - 1);
  if (holders || stopT) return;
  stopT = setTimeout(() => { stopT = null; queue = queue.then(sync); }, 1500);
}

// ---- guard ----
interface Voice { packets: number; samples: number; silentTicks: number; offTicks: number }
const rooms = new Map<Room, { name: string; voices: Map<string, Voice> }>();
let timer: ReturnType<typeof setInterval> | null = null;
let offPhone: (() => void) | null = null;
let lastPhone = '';
let lastFix = 0;
let fixes = 0;
let ticking = false;
let info = 'no voices';
/** One line about the voices for the diagnostics panel. */
export const voiceInfo = () => info;

const voicesOf = (r: Room) => [...r.remoteParticipants.values()].flatMap((p) => [...p.trackPublications.values()].filter((t) => t.kind === Track.Kind.Audio) as RemoteTrackPublication[]);

/** Closes and opens the phone's voice player: it is only opened anew after EVERY voice (of both rooms in a PK) was let go. */
async function reopen(why: string) {
  const now = Date.now();
  if (now - lastFix < Math.min(60_000, 8000 * 2 ** Math.min(fixes, 3))) return;
  lastFix = now; fixes += 1;
  diag('audio', `voices not played (${why}): opening the player again, try ${fixes}`);
  const all = [...rooms.keys()].filter((r) => r.state === ConnectionState.Connected).flatMap(voicesOf).filter((v) => v.isSubscribed);
  all.forEach((v) => v.setSubscribed(false));
  await wait(700);
  all.forEach((v) => v.setSubscribed(true));
  rooms.forEach((g) => g.voices.clear());
}

/** Browsers: play what was blocked (needs a tap the first time) or paused by the phone. */
function wakeWeb(why: string) {
  rooms.forEach((g, r) => {
    if (!r.canPlaybackAudio) void r.startAudio().then(() => diag('audio', `${g.name}: sound unlocked (${why})`)).catch(() => undefined);
    voicesOf(r).forEach((v) => v.track?.attachedElements.forEach((el) => {
      if (!el.paused && !el.muted) return;
      el.muted = false;
      void el.play().then(() => diag('audio', `${g.name}: paused voice plays again (${why})`)).catch(() => undefined);
    }));
  });
}

async function tick() {
  if (ticking) return;
  ticking = true;
  try {
    const ph = phoneAudio();
    if (ph) {
      const line = `mode=${ph.mode} focus=${ph.focus} keys=${ph.keys} volume=${ph.volume}/${ph.maxVolume} outputs=${ph.outputs} voicePlayer=${ph.voice}`;
      if (line !== lastPhone) { lastPhone = line; diag('audio', line); }
      // Something else in the app or on the phone changed our setting: put it back.
      if (running && isAppActive() && ph.mode !== 'call' && ph.mode !== 'ringing' && (ph.mode === 'communication' || ph.focus === 'lost' || ph.focus === 'refused' || ph.keys !== 'media')) startPhoneAudio();
    }
    if (IS_WEB) wakeWeb('check');
    let heard = 0; let total = 0; let dead = '';
    for (const [r, g] of rooms) {
      if (r.state !== ConnectionState.Connected) continue;
      const seen = new Set<string>();
      for (const v of voicesOf(r)) {
        const id = v.trackSid; seen.add(id);
        const o = g.voices.get(id) ?? { packets: -1, samples: -1, silentTicks: 0, offTicks: 0 };
        g.voices.set(id, o);
        if (!v.isSubscribed) {
          o.offTicks += 1;
          if (o.offTicks % 3 === 2) { diag('audio', `${g.name}: voice ${id} not received, asking again`); v.setSubscribed(true); }
          continue;
        }
        o.offTicks = 0;
        if (v.isMuted) { o.packets = -1; o.silentTicks = 0; continue; }
        total += 1;
        let packets = 0; let samples = 0;
        const rep = await v.track?.getRTCStatsReport().catch(() => undefined);
        rep?.forEach((s: { type: string; packetsReceived?: number; totalSamplesReceived?: number }) => { if (s.type === 'inbound-rtp') { packets = Number(s.packetsReceived ?? 0); samples = Number(s.totalSamplesReceived ?? 0); } });
        // The player pulls sound all the time, also silence. Data arriving while nothing is pulled = the player is dead.
        if (o.packets >= 0 && packets > o.packets && samples <= o.samples) o.silentTicks += 1;
        else if (samples > o.samples) { o.silentTicks = 0; if (o.samples >= 0) heard += 1; }
        if (o.silentTicks >= 2) dead = `${g.name} ${id}`;
        o.packets = packets; o.samples = samples;
      }
      g.voices.forEach((_, id) => { if (!seen.has(id)) g.voices.delete(id); });
    }
    info = `voices ${heard}/${total} playing${ph ? ` · ${ph.mode} · keys ${ph.keys} · focus ${ph.focus} · vol ${ph.volume}/${ph.maxVolume}` : ''}`;
    if (heard && heard === total) fixes = 0;
    if (dead && !IS_WEB) await reopen(dead);
  } catch (e) { diag('audio', `check failed: ${String(e)}`); } finally { ticking = false; }
}

const gesture = () => wakeWeb('tap');
const visible = () => { if (document.visibilityState === 'visible') wakeWeb('page shown'); };
const GESTURES = ['pointerdown', 'touchend', 'keydown'] as const;

/** Watches the voices of one room until the returned function is called. The live's room and the other PK side both use it. */
export function guardVoices(room: Room, name: string): () => void {
  rooms.set(room, { name, voices: new Map() });
  diag('audio', `${name}: joined`);
  const sub = (t: { kind: Track.Kind; sid?: string }) => { if (t.kind === Track.Kind.Audio) diag('audio', `${name}: voice ${t.sid} on`); };
  const unsub = (t: { kind: Track.Kind; sid?: string }) => { if (t.kind === Track.Kind.Audio) diag('audio', `${name}: voice ${t.sid} off`); };
  const fail = (sid: string) => diag('audio', `${name}: could not receive ${sid}`);
  room.on(RoomEvent.TrackSubscribed, sub).on(RoomEvent.TrackUnsubscribed, unsub).on(RoomEvent.TrackSubscriptionFailed, fail);
  if (!timer) {
    timer = setInterval(() => void tick(), TICK_MS);
    offPhone = onPhoneAudio((w) => diag('audio', w));
    if (IS_WEB) { GESTURES.forEach((e) => document.addEventListener(e, gesture, { passive: true })); document.addEventListener('visibilitychange', visible); }
  }
  return () => {
    room.off(RoomEvent.TrackSubscribed, sub).off(RoomEvent.TrackUnsubscribed, unsub).off(RoomEvent.TrackSubscriptionFailed, fail);
    if (!rooms.delete(room)) return;
    diag('audio', `${name}: left`);
    if (rooms.size || !timer) return;
    clearInterval(timer); timer = null; offPhone?.(); offPhone = null; lastPhone = ''; fixes = 0; info = 'no voices';
    if (IS_WEB) { GESTURES.forEach((e) => document.removeEventListener(e, gesture)); document.removeEventListener('visibilitychange', visible); }
  };
}
/** Marks a moment that touched the audio before (layout, full screen, PK) and looks right after it. */
export function audioEvent(what: string) { diag('event', what); if (timer) void tick(); }
