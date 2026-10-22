// One LiveKit room per live. Publishing follows the DB state the UI already has (host / seated guest = publish,
// viewer = subscribe only); the server enforces the same rule in the token. Mic/camera state mirrors real tracks.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';
import {
  ConnectionQuality, ConnectionState, Room, RoomEvent, Track, VideoPresets, type RemoteParticipant, type VideoTrack,
} from 'livekit-client';
import { fetchLiveToken, initLiveKit, syncLivePermissions } from '../../lib/livekit';
import { attachLiveBeauty, setLiveBeauty, type BeautyLevels } from '../../../modules/gpupixel-camera';
import { useAppActive } from '../../lib/appActive';
import { WebBeautyProcessor } from './webBeautyProcessor';

export type LiveLink = 'connecting' | 'connected' | 'reconnecting' | 'offline';
type DataCb = (from: string, msg: Record<string, unknown>) => void;

interface Opts {
  roomId: string; me: string;
  canPublish: boolean;      // host or seated guest
  micOn: boolean;           // desired mic state (seat.muted / host toggle)
  camOn: boolean;           // desired camera state (video lives only)
  video: boolean;           // video live (false = audio live: never open the camera)
  muted: boolean;           // live paused by host: everything off
  beauty: BeautyLevels;     // camera beauty (0/0 = untouched frames, zero cost)
}

// ~24 kbps speech Opus + DTX + RED; 720p/24fps simulcast so viewers on weak links drop to a lower layer.
const ROOM_OPTS = {
  adaptiveStream: true, dynacast: true, stopLocalTrackOnUnpublish: true,
  audioCaptureDefaults: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
  videoCaptureDefaults: { resolution: VideoPresets.h720.resolution, facingMode: 'user' as const },
  publishDefaults: {
    dtx: true, red: true, simulcast: true, audioPreset: { maxBitrate: 24_000 },
    videoEncoding: { maxBitrate: 1_400_000, maxFramerate: 24 },
    videoSimulcastLayers: [VideoPresets.h180, VideoPresets.h360],
  },
};

async function setAudioSession(on: boolean, publishing: boolean) {
  if (Platform.OS === 'web') return;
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
  const { roomId, me, canPublish, micOn, camOn, video, muted, beauty } = o;
  const appActive = useAppActive(); // backgrounded: release the camera and stop pulling video (battery + data)
  useEffect(() => { setLiveBeauty(beauty); beautyRef.current = beauty; webBeauty.current?.setLevels(beauty); }, [beauty]);
  const beautyRef = useRef(beauty);
  const webBeauty = useRef<WebBeautyProcessor | null>(null);
  const [room, setRoom] = useState<Room | null>(null);
  const [link, setLink] = useState<LiveLink>('connecting');
  const [quality, setQuality] = useState<ConnectionQuality>(ConnectionQuality.Unknown);
  const [speaking, setSpeaking] = useState<Set<string>>(new Set());
  const [rev, setRev] = useState(0); // bumps when tracks / mute state change → re-render video + indicators
  const [error, setError] = useState('');
  const listeners = useRef<Record<string, Set<DataCb>>>({});
  const pub = useRef(canPublish); pub.current = canPublish;

  useEffect(() => {
    if (!me) return undefined;
    initLiveKit();
    let dead = false;
    const r = new Room(ROOM_OPTS);
    const bump = () => setRev((n) => n + 1);
    r.on(RoomEvent.ActiveSpeakersChanged, (s) => setSpeaking(new Set(s.map((p) => p.identity))))
      .on(RoomEvent.ConnectionQualityChanged, (q, p) => { if (p.isLocal) setQuality(q); })
      .on(RoomEvent.ConnectionStateChanged, (s) => setLink(s === ConnectionState.Connected ? 'connected' : s === ConnectionState.Disconnected ? 'offline' : 'reconnecting'))
      .on(RoomEvent.TrackSubscribed, bump).on(RoomEvent.TrackUnsubscribed, bump)
      .on(RoomEvent.TrackMuted, bump).on(RoomEvent.TrackUnmuted, bump)
      .on(RoomEvent.LocalTrackPublished, bump).on(RoomEvent.LocalTrackUnpublished, bump)
      .on(RoomEvent.ParticipantConnected, bump).on(RoomEvent.ParticipantDisconnected, bump)
      .on(RoomEvent.DataReceived, (payload, p: RemoteParticipant | undefined, _k, topic) => {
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
      void r.disconnect(true).catch(() => undefined); // stops mic + camera tracks and frees listeners
      void setAudioSession(false, false);
    };
  }, [roomId, me]);

  // Seat taken / left: let the server move my permissions, then (un)publish. No reconnect.
  useEffect(() => {
    if (!room) return;
    void syncLivePermissions(roomId).catch(() => undefined);
    void setAudioSession(true, canPublish);
  }, [room, roomId, canPublish]);

  // Publish state follows the UI state; when publishing stops the hardware is released (battery + privacy).
  useEffect(() => {
    if (!room || link !== 'connected') return;
    const lp = room.localParticipant;
    const wantMic = canPublish && micOn && !muted;
    const wantCam = canPublish && video && camOn && !muted && appActive;
    const t = setTimeout(() => { // small delay: the server-side permission update must land before publishing
      void lp.setMicrophoneEnabled(wantMic).catch((e) => setError(wantMic ? `Microphone: ${(e as Error).message}` : ''));
      void lp.setCameraEnabled(wantCam).then(async (p) => {
        if (!p?.track) return;
        if (Platform.OS === 'web') { // browser build: publish the beauty-processed canvas track, never the raw camera
          if (!webBeauty.current) webBeauty.current = new WebBeautyProcessor();
          webBeauty.current.setLevels(beautyRef.current);
          if (!p.track.getProcessor()) await p.track.setProcessor(webBeauty.current as unknown as Parameters<typeof p.track.setProcessor>[0]).catch(() => undefined);
        } else if (p.track.mediaStreamTrack) attachLiveBeauty(p.track.mediaStreamTrack);
      }).catch((e) => setError(wantCam ? `Camera: ${(e as Error).message}` : ''));
    }, canPublish ? 350 : 0);
    return () => clearTimeout(t);
  }, [room, link, canPublish, micOn, camOn, video, muted, appActive]);

  // Viewers in the background stop receiving video (audio keeps its own subscription rules).
  useEffect(() => {
    if (!room) return;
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
  return { room, link, quality, speaking, videoOf, send, on, error, participants: count };
}
