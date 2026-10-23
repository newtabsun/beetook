// One LiveKit room per live. Publishing follows the DB state the UI already has (host / seated guest = publish,
// viewer = subscribe only); the server enforces the same rule in the token. Mic/camera state mirrors real tracks.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';
import {
  ConnectionQuality, ConnectionState, DisconnectReason, Room, RoomEvent, Track, VideoPresets,
  type LocalVideoTrack, type RemoteParticipant, type RemoteTrack, type VideoTrack,
} from 'livekit-client';
import { fetchLiveToken, initLiveKit, reapLive, syncLivePermissions } from '../../lib/livekit';
import { attachLiveBeauty, setLiveBeauty, type BeautyLevels } from '../../../modules/gpupixel-camera';
import { useAppActive } from '../../lib/appActive';
import { WebBeautyProcessor } from './webBeautyProcessor';
import { hasLivePermissions } from '../../lib/livePermissions';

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
/** A viewer asks the server to close the live when the host has been gone this long (the server double-checks). */
const HOST_GRACE_MS = 60_000;

// ~24 kbps speech Opus + DTX + RED; simulcast so viewers on weak links drop to a lower layer. maintain-framerate keeps motion
// smooth (and latency low) by lowering resolution instead of frame rate when the link or CPU is short.
const ROOM_OPTS = {
  adaptiveStream: true, dynacast: true, stopLocalTrackOnUnpublish: true,
  audioCaptureDefaults: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
  videoCaptureDefaults: { resolution: (IS_WEB ? VideoPresets.h720 : VideoPresets.h540).resolution, facingMode: 'user' as const },
  publishDefaults: {
    dtx: true, red: true, simulcast: true, audioPreset: { maxBitrate: 24_000 },
    videoEncoding: { maxBitrate: 1_400_000, maxFramerate: 24 },
    videoSimulcastLayers: [VideoPresets.h180, VideoPresets.h360],
    degradationPreference: 'maintain-framerate' as const,
  },
};

async function setAudioSession(on: boolean, publishing: boolean) {
  if (IS_WEB) return;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { AudioSession, AndroidAudioTypePresets } = require('@livekit/react-native') as typeof import('@livekit/react-native');
  try {
    if (!on) { await AudioSession.stopAudioSession(); return; }
    // Publishers need the platform echo canceller (communication mode); pure viewers use the loud media stream.
    await AudioSession.configureAudio({
      android: { preferredOutputList: ['bluetooth', 'headset', 'speaker'], audioTypeOptions: publishing ? AndroidAudioTypePresets.communication : AndroidAudioTypePresets.media },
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
  const fxTracks = useRef(new WeakMap<object, boolean>()); // native beauty effect state per camera track
  const [camStatus, setCamStatus] = useState<'off' | 'starting' | 'on' | 'error'>('off');
  const videoPaused = useRef(false);
  const listeners = useRef<Record<string, Set<DataCb>>>({});
  const pub = useRef(canPublish); pub.current = canPublish;
  const hostRef = useRef(hostId); hostRef.current = hostId;

  useEffect(() => {
    if (!me) return undefined;
    initLiveKit();
    let dead = false;
    const r = new Room(ROOM_OPTS);
    const bump = () => setRev((n) => n + 1);
    const audioEls = new Map<string, HTMLMediaElement>();
    r.on(RoomEvent.ActiveSpeakersChanged, (s) => setSpeaking(new Set(s.map((p) => p.identity))))
      .on(RoomEvent.ConnectionQualityChanged, (q, p) => { if (p.isLocal) setQuality(q); })
      .on(RoomEvent.ConnectionStateChanged, (s) => setLink(s === ConnectionState.Connected ? 'connected' : s === ConnectionState.Disconnected ? 'offline' : 'reconnecting'))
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
      .on(RoomEvent.ParticipantPermissionsChanged, (_prev, p) => { if (p.isLocal) setPermRev((n) => n + 1); })
      .on(RoomEvent.Disconnected, (reason?: DisconnectReason) => {
        if (dead) return; // our own cleanup
        if (reason === DisconnectReason.ROOM_DELETED) setEnded(true); else setDropped((n) => n + 1);
      })
      .on(RoomEvent.DataReceived, (payload, p: RemoteParticipant | undefined, _k, topic) => {
        if (topic === 'live_ended') { if (!p || p.identity === hostRef.current) setEnded(true); return; }
        const set = topic ? listeners.current[topic] : undefined;
        if (!set?.size) return;
        try { const msg = JSON.parse(new TextDecoder().decode(payload)) as Record<string, unknown>; set.forEach((cb) => cb(p?.identity ?? '', msg)); } catch { /* ignore */ }
      })
      .on(RoomEvent.AudioPlaybackStatusChanged, () => { if (!r.canPlaybackAudio) void r.startAudio().catch(() => undefined); });
    void (async () => {
      try {
        await setAudioSession(true, pub.current);
        const t = await fetchLiveToken(roomId);
        if (dead) return;
        r.prepareConnection(t.url, t.token);
        await r.connect(t.url, t.token, { autoSubscribe: true });
        if (dead) { void r.disconnect(); return; }
        await r.startAudio().catch(() => undefined);
        setRoom(r); setError(''); setLink('connected');
      } catch (e) { if (!dead) { setError(e instanceof Error ? e.message : 'Could not join the live'); setLink('offline'); } }
    })();
    return () => {
      dead = true; setRoom(null);
      audioEls.forEach((e) => e.remove()); audioEls.clear();
      void r.disconnect(true).catch(() => undefined); // stops mic + camera tracks and frees listeners
      void setAudioSession(false, false);
    };
  }, [roomId, me]);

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
    if (!room) return;
    void syncLivePermissions(roomId).catch(() => undefined);
    void setAudioSession(true, canPublish);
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
  // Native: the GPUPixel frame processor is attached only while beauty is ON and fully removed when OFF (raw camera, zero cost).
  const applyNativeBeauty = useCallback(() => {
    if (IS_WEB) return;
    const track = room?.localParticipant.getTrackPublication(Track.Source.Camera)?.videoTrack;
    const mst = track?.mediaStreamTrack;
    if (!track || !mst) return;
    const on = beautyRef.current.smoothing > 0 || beautyRef.current.whitening > 0;
    if (fxTracks.current.get(track) === on) return;
    fxTracks.current.set(track, on);
    attachLiveBeauty(mst, on);
  }, [room]);
  useEffect(() => {
    beautyRef.current = beauty;
    setLiveBeauty(beauty); // native: the frame effect reads these levels (0/0 = untouched frames)
    if (IS_WEB) applyWebBeauty(); else applyNativeBeauty();
  }, [beauty, applyWebBeauty, applyNativeBeauty]);

  // Publish state follows the UI state; when publishing stops the hardware is released (battery + privacy).
  useEffect(() => {
    if (!room || link !== 'connected') return undefined;
    const lp = room.localParticipant;
    const wantMic = canPublish && micOn && !muted;
    const wantCam = canPublish && video && camOn && !muted && appActive;
    let cancelled = false;
    const lim = <T,>(p: Promise<T>, what: string) => Promise.race([p, new Promise<never>((_, rej) => setTimeout(() => rej(new Error(`${what} did not start (timeout)`)), 10_000))]);
    const t = setTimeout(() => { void (async () => { // small delay: the server-side permission update must land before publishing
      // Never trigger an Android permission dialog inside the room (it pauses the activity → black camera): check only.
      if ((wantMic || wantCam) && !(await hasLivePermissions(wantCam))) {
        if (!cancelled) { setCamStatus('error'); setError('Camera / microphone permission is off. Allow it in Settings, then start the live again.'); }
        return;
      }
      if (cancelled) return;
      void lim(lp.setMicrophoneEnabled(wantMic), 'Microphone').catch((e) => setError(wantMic ? `Microphone: ${(e as Error).message}` : ''));
      if (wantCam) setCamStatus('starting');
      void lim(lp.setCameraEnabled(wantCam), 'Camera').then((p) => {
        setCamStatus(wantCam ? (p?.track ? 'on' : 'error') : 'off');
        if (!p?.track) return;
        if (IS_WEB) applyWebBeauty(); else applyNativeBeauty();
      }).catch((e) => { if (wantCam) { setCamStatus('error'); setError(`Camera: ${(e as Error).message}`); } });
    })(); }, canPublish ? 350 : 0);
    return () => { cancelled = true; clearTimeout(t); };
  }, [room, link, canPublish, micOn, camOn, video, muted, appActive, applyWebBeauty, permRev]); // eslint-disable-line react-hooks/exhaustive-deps

  // Backgrounded app / hidden tab: stop pulling video (audio keeps flowing). Signals only on real changes, never per re-render.
  useEffect(() => {
    if (!room) return;
    if (appActive && !videoPaused.current) return;
    videoPaused.current = !appActive;
    room.remoteParticipants.forEach((p) => p.videoTrackPublications.forEach((pub) => pub.setSubscribed(appActive)));
  }, [room, appActive, rev]);

  const videoOf = useCallback((uid: string): VideoTrack | undefined => {
    if (!room) return undefined;
    const p = uid === me ? room.localParticipant : room.getParticipantByIdentity(uid);
    const pubn = p?.getTrackPublication(Track.Source.Camera);
    return pubn && !pubn.isMuted ? (pubn.videoTrack as VideoTrack | undefined) : undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room, me, rev]);

  const send = useCallback((topic: string, msg: Record<string, unknown>, reliable = true) => {
    if (!room || link !== 'connected') return;
    void room.localParticipant.publishData(new TextEncoder().encode(JSON.stringify(msg)), { reliable, topic }).catch(() => undefined);
  }, [room, link]);

  const on = useCallback((topic: string, cb: DataCb) => {
    (listeners.current[topic] ??= new Set()).add(cb);
    return () => { listeners.current[topic]?.delete(cb); };
  }, []);

  const count = useMemo(() => (room ? room.numParticipants : 0), [room, rev]); // eslint-disable-line react-hooks/exhaustive-deps
  return { room, link, quality, speaking, videoOf, send, on, error, participants: count, ended, dropped, camStatus };
}
