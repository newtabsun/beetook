// One LiveKit room per live. Publishing follows the DB state the UI already has (host / seated guest = publish,
// viewer = subscribe only); the server enforces the same rule in the token. Mic/camera state mirrors real tracks.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';
import {
  ConnectionQuality, ConnectionState, DisconnectReason, Room, RoomEvent, Track, VideoPresets, createLocalVideoTrack,
  type LocalVideoTrack, type RemoteParticipant, type RemoteTrack, type VideoTrack,
} from 'livekit-client';

/** Rejects when `p` does not settle within `ms` (no await in the live flow may hang forever). */
const lim = <T,>(p: Promise<T>, what: string, ms = 10_000) =>
  Promise.race([p, new Promise<never>((_, rej) => setTimeout(() => rej(new Error(`${what}: no answer after ${ms / 1000}s`)), ms))]);
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const maskUrl = (u: string) => u.replace(/^(wss?:\/\/)([^.]{0,4})[^.]*/, '$1$2…');
import { fetchLiveToken, initLiveKit, reapLive, syncLivePermissions } from '../../lib/livekit';
import { attachLiveBeauty, jsMark, setLiveBeauty, type BeautyLevels } from '../../../modules/gpupixel-camera';
import { onAppActiveChange, useAppActive } from '../../lib/appActive';
import { subscribeNetwork } from '../../lib/network';
import { WebBeautyProcessor } from './webBeautyProcessor';
import { hasLivePermissions } from '../../lib/livePermissions';
import { fxMark, traced } from '../../lib/liveFlags';

export type LiveLink = 'connecting' | 'connected' | 'reconnecting' | 'offline';
type DataCb = (from: string, msg: Record<string, unknown>) => void;

interface Opts {
  roomId: string; me: string;
  hostId: string;           // only the host (or the server) may announce the end of the live
  canPublish: boolean;      // host or seated guest
  micOn: boolean;           // desired mic state (seat.muted / host toggle)
  camOn: boolean;           // desired camera state (video lives only)
  video: boolean;           // video live (false = audio live: never open the camera)
  muted: boolean;           // live paused by host: everything off
  beauty: BeautyLevels;     // camera beauty (0/0 = raw camera, no processing at all)
}

const IS_WEB = Platform.OS === 'web';
const PHONE_WEB = IS_WEB && typeof navigator !== 'undefined' && /Android|Mobi/i.test(navigator.userAgent);
/** A viewer asks the server to close the live when the host has been gone this long (the server double-checks). */
const HOST_GRACE_MS = 45_000;
/** Lost connection: how long to wait before each automatic new join. After the last one the user gets "Try again". */
const REJOIN_MS = [800, 2000, 4000, 6000, 8000, 10_000, 10_000];
/** Server answers that no new attempt can change. */
const FINAL_ERROR = /ended|not found|removed|fee not paid|sign in|not configured/i;
/** Disconnect of the previous live (switching lives): the next join waits for it, so two rooms never run at once. */
let prevLeave: Promise<unknown> = Promise.resolve();

const LOST = 'The connection was lost. Check your internet, then tap Try again.';

export type Facing = 'user' | 'environment';
/** Camera side picked on the Go Live screen: the live opens the same camera (no surprise flip at start). */
let startFacing: Facing = 'user';
export const setLiveStartFacing = (f: Facing) => { startFacing = f; };
const beautyIsOn = (l: BeautyLevels) => l.smoothing > 0 || l.whitening > 0;

// The voice goes first: when the link is short the picture gives way, never the sound. 540p at 1.1 Mbps fits a normal 4G upload
// (1.4 Mbps filled weak ones up, which showed as freezes). 32 kbps speech Opus + DTX + RED; simulcast so viewers on weak links drop to a lower layer. maintain-framerate keeps motion
// smooth (and latency low) by lowering resolution instead of frame rate when the link or CPU is short.
const ROOM_OPTS = {
  adaptiveStream: true, dynacast: true, stopLocalTrackOnUnpublish: true,
  audioCaptureDefaults: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
  videoCaptureDefaults: { resolution: (IS_WEB && !PHONE_WEB ? VideoPresets.h720 : VideoPresets.h540).resolution, facingMode: 'user' as const },
  publishDefaults: {
    dtx: true, red: true, simulcast: true, audioPreset: { maxBitrate: 32_000, priority: 'high' as const },
    videoEncoding: { maxBitrate: 1_100_000, maxFramerate: 24, priority: 'low' as const },
    videoSimulcastLayers: [VideoPresets.h180, VideoPresets.h360],
    degradationPreference: 'maintain-framerate' as const,
  },
};

/** ONE audio configuration for every role (host, seated guest, viewer, game player). The old split (publishers in
 *  "communication" = phone-call mode, viewers in "media") put hosts on the CALL volume (volume keys did not change what
 *  they heard, earpiece routing) and re-routed audio whenever somebody took or left a seat, which sometimes left the host
 *  unable to hear guests. Media stream + loudspeaker for everybody: the volume keys always change media volume, and the
 *  WebRTC echo canceller (audioCaptureDefaults.echoCancellation) keeps a host from hearing himself back. */
const LIVE_AUDIO = {
  manageAudioFocus: true, audioMode: 'normal', audioFocusMode: 'gain', audioStreamType: 'music',
  audioAttributesUsageType: 'media', audioAttributesContentType: 'speech', forceHandleAudioRouting: true,
} as const;

async function setAudioSession(on: boolean) {
  if (IS_WEB) return;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { AudioSession } = require('@livekit/react-native') as typeof import('@livekit/react-native');
  try {
    if (!on) { await AudioSession.stopAudioSession(); return; }
    await AudioSession.configureAudio({
      android: { preferredOutputList: ['bluetooth', 'headset', 'speaker'], audioTypeOptions: LIVE_AUDIO },
      ios: { defaultOutput: 'speaker' },
    });
    await AudioSession.startAudioSession();
  } catch { /* audio routing is best effort */ }
}

export function useLiveKit(o: Opts) {
  const { roomId, me, hostId, canPublish, micOn, camOn, video, muted, beauty } = o;
  const fgNow = useAppActive();
  // Backgrounded: release the camera and stop pulling video (battery + data). Android reports "background" for every system
  // dialog / notification shade too; reacting at once closed and reopened the camera in a loop (black video, frozen UI), so
  // going to the background only counts after it lasted 2 s. Coming back is immediate.
  const [appActive, setAppActive] = useState(fgNow);
  useEffect(() => {
    if (fgNow) { setAppActive(true); return undefined; }
    const t = setTimeout(() => setAppActive(false), 2000);
    return () => clearTimeout(t);
  }, [fgNow]);
  const beautyRef = useRef(beauty);
  const [facing, setFacing] = useState<Facing>(startFacing);
  const facingRef = useRef(facing);
  /** Capture options for every camera open (preview, publish, restart): always the current side. */
  const capture = useCallback(() => ({ ...ROOM_OPTS.videoCaptureDefaults, facingMode: facingRef.current }), []);
  const webBeauty = useRef<WebBeautyProcessor | null>(null);
  const [room, setRoom] = useState<Room | null>(null);
  const [link, setLink] = useState<LiveLink>('connecting');
  const [quality, setQuality] = useState<ConnectionQuality>(ConnectionQuality.Unknown);
  const [speaking, setSpeaking] = useState<Set<string>>(new Set());
  const [rev, setRev] = useState(0); // bumps when tracks / mute state change → re-render video + indicators
  const [error, setError] = useState('');
  const [ended, setEnded] = useState(false);     // the host (or the server) closed the live
  const [dropped, setDropped] = useState(0);      // connection lost for another reason: the screen re-checks the DB state
  const [permRev, setPermRev] = useState(0);      // the server moved my publish permission (seat taken / left): publish state re-runs
  // Native beauty effect state per capture (MediaStreamTrack): a camera restart / flip creates a new one, which gets it again.
  const fxTracks = useRef(new WeakMap<object, boolean>());
  /** Native: puts the beauty frame effect on (or takes it off) a camera track — runs on the graphics chip. */
  const fx = useCallback((track?: { mediaStreamTrack?: MediaStreamTrack } | null) => {
    if (IS_WEB) return;
    const mst = track?.mediaStreamTrack;
    if (!mst) return;
    setLiveBeauty(beautyRef.current); // levels are always current before the effect is (re)attached
    const on = beautyIsOn(beautyRef.current);
    if (fxTracks.current.get(mst) === on) return;
    fxTracks.current.set(mst, on);
    attachLiveBeauty(mst, on);
  }, []);
  const [camStatus, setCamStatus] = useState<'off' | 'starting' | 'on' | 'error'>('off');
  const videoPaused = useRef(false);
  const listeners = useRef<Record<string, Set<DataCb>>>({});
  const pub = useRef(canPublish); pub.current = canPublish;
  const hostRef = useRef(hostId); hostRef.current = hostId;
  const roomRef = useRef<Room | null>(null);
  const [attempt, setAttempt] = useState(0);
  // Local camera opened BEFORE the LiveKit connection: the host sees himself even if the server cannot be reached,
  // and the same track is published once connected (no second camera open).
  const [preview, setPreview] = useState<LocalVideoTrack | null>(null);
  const previewRef = useRef<LocalVideoTrack | null>(null);
  // Join steps go to the native freeze report in development builds only (no state, no re-render, nothing in production).
  const log = useCallback((line: string) => { if (__DEV__) jsMark(line); }, []);
  const [hostHere, setHostHere] = useState(true); // the host is in the LiveKit room (viewers: false for long = live is over)
  const retry = useCallback(() => { tries.current = 0; setError(''); setLink('connecting'); setAttempt((n) => n + 1); }, []);
  // Automatic new join after a lost connection (tunnel, lift, Wi-Fi ↔ mobile data): same screen, no button to press.
  const tries = useRef(0);
  const wasOff = useRef(false);
  const final = useRef(false); // the server said no for good (ended, removed)
  const rejoinT = useRef<ReturnType<typeof setTimeout> | null>(null);
  const everIn = useRef(false); // this live was joined once: "Reconnecting", not "Connecting"
  /** True = a new attempt is planned. */
  const rejoin = useCallback(() => {
    if (rejoinT.current) return true;
    const wait = REJOIN_MS[tries.current];
    if (wait === undefined) return false;
    tries.current += 1;
    setLink(everIn.current ? 'reconnecting' : 'connecting');
    rejoinT.current = setTimeout(() => { rejoinT.current = null; setAttempt((n) => n + 1); }, wait);
    return true;
  }, []);
  useEffect(() => () => { if (rejoinT.current) clearTimeout(rejoinT.current); rejoinT.current = null; }, [roomId, me]);
  useEffect(() => {
    if (link !== 'connected') return undefined;
    everIn.current = true;
    const t = setTimeout(() => { tries.current = 0; }, 15_000); // stable again: the next loss gets the full set of attempts
    return () => clearTimeout(t);
  }, [link]);
  // Given up, and then the internet or the app comes back: join again without waiting for a tap.
  useEffect(() => {
    if (link !== 'offline' || !me || ended || final.current) return undefined;
    let first = true;
    const offNet = subscribeNetwork((n) => { if (n.online && wasOff.current) retry(); wasOff.current = !n.online; });
    const offApp = onAppActiveChange((a) => { if (a && first) { first = false; retry(); } });
    return () => { offNet(); offApp(); };
  }, [link, me, ended, retry]);


  useEffect(() => {
    if (!me) return undefined;
    initLiveKit();
    let dead = false; let joining = true;
    final.current = false;
    const r = new Room(ROOM_OPTS);
    roomRef.current = r;
    const bump = traced('ev bump', () => setRev((n) => n + 1));
    const audioEls = new Map<string, HTMLMediaElement>();
    r.on(RoomEvent.ActiveSpeakersChanged, traced('ev speakers', (s: { identity: string }[]) => {
      const ids = s.map((p) => p.identity);
      // Only a real change re-renders (the event fires several times per second while somebody talks).
      setSpeaking((prev) => (prev.size === ids.length && ids.every((i) => prev.has(i)) ? prev : new Set(ids)));
    }))
      .on(RoomEvent.ConnectionQualityChanged, traced('ev quality', (q: ConnectionQuality, p: { isLocal: boolean }) => { if (p.isLocal) setQuality(q); }))
      .on(RoomEvent.ConnectionStateChanged, (s) => {
        log(`state: ${s}`);
        if (dead || s === ConnectionState.Disconnected) return; // a loss is handled by the Disconnected event / the join itself
        setLink(s === ConnectionState.Connected ? 'connected' : s === ConnectionState.Connecting && !everIn.current ? 'connecting' : 'reconnecting');
      })
      .on(RoomEvent.SignalConnected, () => log('signal connected (websocket ok)'))
      .on(RoomEvent.MediaDevicesError, (e: Error) => log(`media device error: ${errText(e)}`))
      .on(RoomEvent.TrackSubscribed, (t: RemoteTrack) => {
        // Browsers never play remote audio on their own: every remote audio track needs an element (native plays it itself).
        if (IS_WEB && t.kind === Track.Kind.Audio) {
          const el = t.attach(); el.style.display = 'none'; document.body.appendChild(el); audioEls.set(t.sid ?? '', el);
        }
        bump();
      })
      .on(RoomEvent.TrackUnsubscribed, (t: RemoteTrack) => {
        if (IS_WEB && t.kind === Track.Kind.Audio) { t.detach().forEach((e) => e.remove()); audioEls.delete(t.sid ?? ''); }
        bump();
      })
      .on(RoomEvent.TrackMuted, bump).on(RoomEvent.TrackUnmuted, bump)
      .on(RoomEvent.LocalTrackPublished, bump).on(RoomEvent.LocalTrackUnpublished, bump)
      .on(RoomEvent.ParticipantConnected, bump).on(RoomEvent.ParticipantDisconnected, bump)
      .on(RoomEvent.ParticipantPermissionsChanged, traced('ev permissions', (_prev: unknown, p: { isLocal: boolean }) => { if (p.isLocal) setPermRev((n) => n + 1); }))
      .on(RoomEvent.Disconnected, (reason?: DisconnectReason) => {
        if (dead) return; // our own cleanup
        log(`disconnected: ${reason !== undefined ? DisconnectReason[reason] ?? reason : 'unknown'}`);
        if (reason === DisconnectReason.ROOM_DELETED) { setEnded(true); setLink('offline'); return; }
        setDropped((n) => n + 1); // the screen re-reads the live meanwhile: it may have ended
        if (joining) return;      // the join below reports its own failure
        // Same account in this live on another device, or taken out of the room: joining again would only fight it.
        const own = reason === DisconnectReason.DUPLICATE_IDENTITY || reason === DisconnectReason.PARTICIPANT_REMOVED;
        if (!own && rejoin()) return;
        if (own) { final.current = true; setError(reason === DisconnectReason.DUPLICATE_IDENTITY ? 'This live is open on another device.' : 'You left this live.'); } else setError(LOST);
        setLink('offline');
      })
      .on(RoomEvent.DataReceived, (payload, p: RemoteParticipant | undefined, _k, topic) => {
        if (topic === 'live_ended') { if (!p || p.identity === hostRef.current) setEnded(true); return; }
        const set = topic ? listeners.current[topic] : undefined;
        if (!set?.size) return;
        try { const msg = JSON.parse(new TextDecoder().decode(payload)) as Record<string, unknown>; set.forEach((cb) => cb(p?.identity ?? '', msg)); } catch { /* ignore */ }
      })
      // ROOT CAUSE of the v43 "JS FROZEN after connected": this listener used to call r.startAudio() whenever playback was
      // reported blocked. On React Native there is no window.AudioContext, so acquireAudioContext() always finds "not
      // running" and emits AudioPlaybackStatusChanged(false), while startAudio() then emits (true) → our listener ran
      // startAudio() again → an endless chain of promise microtasks (the Mutex in livekit-client is promise-only), so no
      // timer, render or beat could ever run again. Native plays remote audio by itself; web unlocks via a user gesture
      // (effect below). The status is only logged now, never answered with startAudio().
      .on(RoomEvent.AudioPlaybackStatusChanged, traced('ev audioPlayback', (ok: boolean) => { jsMark(`audio playback ${ok ? 'on' : 'blocked'}`); }));
    const hostCheck = () => setHostHere(r.localParticipant.identity === hostRef.current || !!r.getParticipantByIdentity(hostRef.current));
    r.on(RoomEvent.ParticipantConnected, hostCheck).on(RoomEvent.ParticipantDisconnected, hostCheck);
    void (async () => {
      await lim(prevLeave, 'Previous live', 3000).catch(() => undefined);
      if (dead) return;
      log(`join attempt ${attempt + 1} (${Platform.OS})`);
      void hasLivePermissions(true).then((ok) => log(`permissions camera+mic: ${ok ? 'granted' : 'MISSING'}`));
      if (pub.current && video && camOn && !previewRef.current) {
        void (async () => {
          // Camera + mic were granted on the Go Live screen: no second permission check / dialog here (it used to skip the
          // camera silently). The Go Live preview may still be closing the device, so a busy camera is retried briefly
          // instead of publishing a black track.
          for (let i = 0; i < 3 && !dead && !previewRef.current; i++) {
            log(`camera preview: opening (try ${i + 1})…`);
            try {
              const tr = await lim(createLocalVideoTrack(capture()), 'Camera preview', 8000);
              if (dead) { tr.stop(); return; }
              previewRef.current = tr; fx(tr); setPreview(tr); setCamStatus('on');
              log('camera preview ok');
              return;
            } catch (e) {
              if (dead) return;
              log(`camera preview FAILED: ${errText(e)}`);
              await new Promise((res) => setTimeout(res, 700));
            }
          }
        })();
      }
      // Audio routing is best effort and must never hold up the join (a hanging native call used to stall here).
      await lim(setAudioSession(true), 'Audio session', 4000).then(() => log('audio session ok'), (e) => log(`audio session: ${errText(e)}`));
      if (dead) return;
      let step = 'Token';
      try {
        log('token: requesting…');
        const t = await lim(fetchLiveToken(roomId), 'Token', 12_000);
        if (dead) return;
        log(`token ok · role=${t.role} · url=${maskUrl(t.url)}${/^wss?:\/\//.test(t.url) ? '' : ' · INVALID URL'}`);
        step = 'Connect';
        log('connecting to LiveKit…');
        // Android: the experimental SCTP "snap" (WARP) that @livekit/react-native 3.1 switches on by default is turned off
        // here; the freeze starts right after "signal connected", where the peer connections are created with it.
        const rtcConfig = (IS_WEB ? undefined : { enableSctpSnap: false }) as RTCConfiguration | undefined;
        await lim(r.connect(t.url, t.token, { autoSubscribe: true, websocketTimeout: 10_000, peerConnectionTimeout: 12_000, rtcConfig }), 'Connect', 16_000);
        if (dead) { void r.disconnect(); return; }
        log('connected');
        // Web only: browsers need startAudio() for autoplay. Never on native (see the AudioPlaybackStatusChanged note above).
        if (IS_WEB) await lim(r.startAudio(), 'Audio', 3000).catch(() => undefined);
        log('room ready → UI');
        joining = false;
        setRoom(r); hostCheck(); setError(''); setLink('connected');
      } catch (e) {
        if (dead) return;
        log(`${step} FAILED: ${errText(e)}`);
        void r.disconnect().catch(() => undefined);
        const msg = errText(e);
        final.current = step === 'Token' && FINAL_ERROR.test(msg);
        if (!final.current && rejoin()) return;
        setError(final.current ? msg : LOST);
        setLink('offline');
      }
    })();
    return () => {
      dead = true; setRoom(null); roomRef.current = null;
      const pv = previewRef.current; previewRef.current = null; setPreview(null);
      if (pv && !r.localParticipant.getTrackPublication(Track.Source.Camera)) pv.stop(); // unpublished preview: release camera
      audioEls.forEach((e) => e.remove()); audioEls.clear();
      prevLeave = r.disconnect(true).catch(() => undefined); // stops mic + camera tracks and frees listeners
      void setAudioSession(false);
    };
  }, [roomId, me, attempt]); // eslint-disable-line react-hooks/exhaustive-deps

  // Never an endless "connecting / reconnecting": a join that hangs is dropped after 32 s, and LiveKit's own repair of a running
  // live (keeps camera, mic and seats) gets 45 s; then a fresh join is made automatically.
  useEffect(() => {
    if (!me || link === 'connected' || link === 'offline') return undefined;
    const t = setTimeout(() => {
      if (rejoinT.current) return;
      log(`still ${link} → new join`);
      if (rejoin()) return;
      setError(LOST);
      setLink('offline');
      void roomRef.current?.disconnect().catch(() => undefined);
    }, link === 'connecting' ? 32_000 : 45_000);
    return () => clearTimeout(t);
  }, [link, me, attempt, log, rejoin]);

  // Browser autoplay policy: if audio is blocked, the first tap / key press anywhere on the page unlocks it (no extra UI).
  useEffect(() => {
    if (!IS_WEB || !room) return undefined;
    const unlock = () => { if (!room.canPlaybackAudio) void room.startAudio().catch(() => undefined); };
    const evs = ['pointerdown', 'touchend', 'keydown'] as const;
    evs.forEach((e) => document.addEventListener(e, unlock, { passive: true }));
    return () => evs.forEach((e) => document.removeEventListener(e, unlock));
  }, [room]);

  // Host gone (crash / lost network) for a whole grace period: ask the server, which re-checks and closes the live for everybody.
  useEffect(() => {
    fxMark('hostReap');
    if (!room || !hostId || me === hostId) return undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const arm = () => {
      if (timer) clearTimeout(timer);
      timer = undefined;
      if (room.getParticipantByIdentity(hostId)) return;
      timer = setTimeout(() => {
        if (room.getParticipantByIdentity(hostId) || room.state !== ConnectionState.Connected) { arm(); return; }
        void reapLive(roomId).then((r) => { if (!r.ended) arm(); }).catch(() => arm());
      }, HOST_GRACE_MS);
    };
    arm();
    room.on(RoomEvent.ParticipantConnected, arm).on(RoomEvent.ParticipantDisconnected, arm);
    return () => { if (timer) clearTimeout(timer); room.off(RoomEvent.ParticipantConnected, arm).off(RoomEvent.ParticipantDisconnected, arm); };
  }, [room, roomId, hostId, me]);

  // Seat taken / left: let the server move my permissions, then (un)publish. No reconnect.
  useEffect(() => {
    fxMark('syncPermissions');
    if (!room) return;
    // The audio session is the same for every role, so a seat change never re-routes (or interrupts) the audio.
    void syncLivePermissions(roomId).catch(() => undefined);
  }, [room, roomId, canPublish]);

  // Web beauty: "None" publishes the raw camera (no processor at all); any level inserts the beauty processor into the
  // already-published track. Toggling swaps the sender's track in place, so there is no reconnect and no republish.
  const chain = useRef<Promise<void>>(Promise.resolve());
  const applyWebBeauty = useCallback(() => {
    chain.current = chain.current.then(async () => {
      const track = room?.localParticipant.getTrackPublication(Track.Source.Camera)?.videoTrack as LocalVideoTrack | undefined;
      if (!track) return;
      const lv = beautyRef.current;
      const on = lv.smoothing > 0 || lv.whitening > 0;
      if (on && !track.getProcessor()) {
        const pr = webBeauty.current ?? (webBeauty.current = new WebBeautyProcessor());
        pr.setLevels(lv);
        await track.setProcessor(pr as unknown as Parameters<typeof track.setProcessor>[0]);
        if (pr.unsupported) {
          await track.stopProcessor().catch(() => undefined); // raw camera keeps publishing, never a black frame
          setError('Beauty is not supported on this browser — your normal camera is used.');
        }
      } else if (!on && track.getProcessor()) await track.stopProcessor();
      else if (on) webBeauty.current?.setLevels(lv);
    }).catch((e) => { console.warn('beauty processor', e); }); // beauty is optional: on failure the raw camera keeps publishing
  }, [room]);
  // Native: the beauty frame processor is attached only while beauty is ON and fully removed when OFF (raw camera, zero cost).
  // The preview track gets it too, so the very first frames (host's own view and the stream) already carry the filter.
  const applyNativeBeauty = useCallback(() => {
    fx(room?.localParticipant.getTrackPublication(Track.Source.Camera)?.videoTrack ?? previewRef.current);
  }, [room, fx]);
  useEffect(() => {
    fxMark('beauty');
    beautyRef.current = beauty;
    setLiveBeauty(beauty); // native: the frame effect reads these levels (0/0 = untouched frames)
    if (IS_WEB) applyWebBeauty(); else applyNativeBeauty();
  }, [beauty, applyWebBeauty, applyNativeBeauty]);

  // Publish state follows the UI state. ONE serialized, idempotent pass per change: each track is published once (the camera
  // reuses the preview track, no 2nd capture); afterwards only mute/unmute (muting the camera also releases it).
  // Before: the preview track was published and then setCameraEnabled(true) ran again ("camera enable"), and every state
  // change re-ran setMicrophoneEnabled / setCameraEnabled even when nothing had to change.
  const pubChain = useRef<Promise<void>>(Promise.resolve());
  useEffect(() => {
    fxMark('publish');
    if (!room || link !== 'connected') return undefined;
    const lp = room.localParticipant;
    const wantMic = canPublish && micOn && !muted;
    const wantCam = canPublish && video && camOn && !muted && appActive;
    let cancelled = false;
    const pass = async () => {
      if (cancelled) return; // a newer pass is already queued
      // Permissions were granted before the live (Go Live screen / before taking a seat): no check or dialog here.
      const mic = lp.getTrackPublication(Track.Source.Microphone);
      try {
        if (!mic) { if (wantMic) { log('mic: publish'); await lim(lp.setMicrophoneEnabled(true), 'Microphone'); } }
        else if (wantMic === mic.isMuted) { log(`mic: ${wantMic ? 'unmute' : 'mute'}`); await lim((wantMic ? mic.unmute() : mic.mute()) as Promise<unknown>, 'Microphone'); }
      } catch (e) { log(`mic FAILED: ${errText(e)}`); if (wantMic) setError(`Microphone: ${errText(e)}`); }
      if (cancelled) return;
      try {
        const cam = lp.getTrackPublication(Track.Source.Camera);
        const pv = previewRef.current;
        if (!cam) {
          if (wantCam) {
            if (!pv) setCamStatus('starting');
            log(pv ? 'camera: publish preview track' : 'camera: publish');
            await lim((pv ? lp.publishTrack(pv, { source: Track.Source.Camera }) : lp.setCameraEnabled(true, capture())) as Promise<unknown>, 'Camera');
          } else if (pv) { pv.stop(); previewRef.current = null; setPreview(null); } // never published: release the camera
        } else if (wantCam === cam.isMuted) { log(`camera: ${wantCam ? 'unmute' : 'mute'}`); await lim((wantCam ? cam.unmute() : cam.mute()) as Promise<unknown>, 'Camera'); }
        const now = lp.getTrackPublication(Track.Source.Camera);
        if (now?.track && previewRef.current === now.track) { previewRef.current = null; setPreview(null); } // the publication owns it now
        const on = !!now?.track && !now.isMuted;
        setCamStatus(wantCam ? (on ? 'on' : 'error') : 'off');
        if (on) { if (IS_WEB) applyWebBeauty(); else applyNativeBeauty(); }
      } catch (e) { log(`camera FAILED: ${errText(e)}`); if (wantCam) { setCamStatus('error'); setError(`Camera: ${errText(e)}`); } }
    };
    // Small delay: the server-side permission update must land before publishing.
    const t = setTimeout(() => { pubChain.current = pubChain.current.then(pass).catch(() => undefined); }, canPublish ? 350 : 0);
    return () => { cancelled = true; clearTimeout(t); };
  }, [room, link, canPublish, micOn, camOn, video, muted, appActive, applyWebBeauty, permRev]); // eslint-disable-line react-hooks/exhaustive-deps

  // Backgrounded app / hidden tab: stop pulling video (audio keeps flowing). Signals only on real changes, never per re-render.
  useEffect(() => {
    fxMark('videoPaused');
    if (!room) return;
    if (appActive && !videoPaused.current) return;
    videoPaused.current = !appActive;
    room.remoteParticipants.forEach((p) => p.videoTrackPublications.forEach((pub) => pub.setSubscribed(appActive)));
  }, [room, appActive, rev]);

  const videoOf = useCallback((uid: string): VideoTrack | undefined => {
    if (!room) return uid === me && preview ? preview : undefined;
    const p = uid === me ? room.localParticipant : room.getParticipantByIdentity(uid);
    const pubn = p?.getTrackPublication(Track.Source.Camera);
    const live = pubn && !pubn.isMuted ? (pubn.videoTrack as VideoTrack | undefined) : undefined;
    return live ?? (uid === me ? preview ?? undefined : undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room, me, rev, preview]);

  const send = useCallback((topic: string, msg: Record<string, unknown>, reliable = true) => {
    if (!room || link !== 'connected') return;
    void room.localParticipant.publishData(new TextEncoder().encode(JSON.stringify(msg)), { reliable, topic }).catch(() => undefined);
  }, [room, link]);

  const on = useCallback((topic: string, cb: DataCb) => {
    (listeners.current[topic] ??= new Set()).add(cb);
    return () => { listeners.current[topic]?.delete(cb); };
  }, []);

  /** Front ↔ back camera during the live: the running capture is restarted in place (same publication, no republish, no
   *  reconnect), then the beauty filter is put on the new capture. */
  const flipping = useRef(false);
  const flipCamera = useCallback(async () => {
    const track = (roomRef.current?.localParticipant.getTrackPublication(Track.Source.Camera)?.videoTrack ?? previewRef.current) as LocalVideoTrack | null | undefined;
    if (!track || flipping.current) return;
    flipping.current = true;
    const next: Facing = facingRef.current === 'user' ? 'environment' : 'user';
    try {
      await lim(track.restartTrack({ ...ROOM_OPTS.videoCaptureDefaults, facingMode: next }), 'Camera flip', 8000);
      facingRef.current = next; startFacing = next; setFacing(next);
      if (IS_WEB) applyWebBeauty(); else fx(track);
      setRev((n) => n + 1);
    } catch (e) { setError(`Camera: ${errText(e)}`); } finally { flipping.current = false; }
  }, [applyWebBeauty, fx]);

  /** Beauty slider being dragged: straight to the running filter, no React render. The released value arrives as `beauty`. */
  const tuneBeauty = useCallback((l: BeautyLevels) => { if (IS_WEB) webBeauty.current?.setLevels(l); else setLiveBeauty(l); }, []);

  // Stable API object: only changes when its parts change (screens may safely list `lk` in effect deps).
  const count = useMemo(() => (room ? room.numParticipants : 0), [room, rev]); // eslint-disable-line react-hooks/exhaustive-deps
  return useMemo(() => ({ room, link, quality, speaking, videoOf, send, on, error, participants: count, ended, dropped, camStatus, retry, hostHere, facing, flipCamera, tuneBeauty }),
    [room, link, quality, speaking, videoOf, send, on, error, count, ended, dropped, camStatus, retry, hostHere, facing, flipCamera, tuneBeauty]);
}
