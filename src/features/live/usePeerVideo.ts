// Live game duel: the two competitors stream from two different LiveKit rooms, so a viewer of one room never receives the
// other competitor's camera or voice. While a game runs, this hook adds a second, subscribe-only connection (never
// publishing) to the OTHER room: the competitor cards show the real live video, and the other side's voices (the other
// player and his seated guests) play here too, so both players and their audiences hear each other for every game.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { Room, RoomEvent, Track, type RemoteTrack, type RemoteTrackPublication, type VideoTrack } from 'livekit-client';
import { fetchPeerToken, initLiveKit } from '../../lib/livekit';
import { guardVoices } from '../../lib/liveAudio';

const IS_WEB = Platform.OS === 'web';

export function usePeerVideo(roomId: string, enabled: boolean) {
  const [room, setRoom] = useState<Room | null>(null);
  const [rev, setRev] = useState(0);
  const [speaking, setSpeaking] = useState(false); // somebody in the other room is talking
  const [attempt, setAttempt] = useState(0);
  const tries = useRef(0);

  useEffect(() => {
    if (!enabled) return undefined;
    initLiveKit();
    let dead = false; let timer: ReturnType<typeof setTimeout> | null = null; let ok: ReturnType<typeof setTimeout> | null = null;
    // The two players must hear each other for the whole game: a link that fails or drops is made again until the game ends.
    const again = () => {
      if (dead || timer) return;
      timer = setTimeout(() => setAttempt((n) => n + 1), Math.min(8000, 700 * 2 ** tries.current));
      tries.current += 1;
    };
    const r = new Room({ adaptiveStream: true, dynacast: true });
    const unguard = guardVoices(r, 'other side');
    r.on(RoomEvent.Disconnected, () => { setSpeaking(false); again(); })
      .on(RoomEvent.ActiveSpeakersChanged, (l) => setSpeaking(l.length > 0));
    const audioEls = new Map<string, HTMLMediaElement>();
    const bump = () => setRev((n) => n + 1);
    const want = (pub: RemoteTrackPublication) => {
      if (pub.kind === Track.Kind.Video || pub.kind === Track.Kind.Audio) pub.setSubscribed(true);
    };
    r.on(RoomEvent.TrackPublished, (pub) => { want(pub); bump(); })
      .on(RoomEvent.ParticipantConnected, (p) => { p.trackPublications.forEach(want); bump(); })
      .on(RoomEvent.TrackSubscribed, (t: RemoteTrack) => {
        // Native plays remote audio by itself; browsers need an element per audio track.
        if (IS_WEB && t.kind === Track.Kind.Audio) {
          const el = t.attach(); el.style.display = 'none'; document.body.appendChild(el); audioEls.set(t.sid ?? '', el);
        }
        bump();
      })
      .on(RoomEvent.TrackUnsubscribed, (t: RemoteTrack) => {
        if (IS_WEB && t.kind === Track.Kind.Audio) { t.detach().forEach((e) => e.remove()); audioEls.delete(t.sid ?? ''); }
        bump();
      })
      .on(RoomEvent.TrackMuted, bump).on(RoomEvent.TrackUnmuted, bump).on(RoomEvent.ParticipantDisconnected, bump);
    void (async () => {
      try {
        const t = await fetchPeerToken(roomId);
        if (dead) return;
        await r.connect(t.url, t.token, { autoSubscribe: false, websocketTimeout: 10_000, peerConnectionTimeout: 12_000, rtcConfig: (IS_WEB ? undefined : { enableSctpSnap: false }) as RTCConfiguration | undefined });
        if (dead) { void r.disconnect(); return; }
        r.remoteParticipants.forEach((p) => p.trackPublications.forEach(want));
        if (IS_WEB) await r.startAudio().catch(() => undefined);
        setRoom(r);
        ok = setTimeout(() => { tries.current = 0; }, 15_000);
      } catch { again(); /* until then the card shows the avatar */ }
    })();
    return () => {
      dead = true; setRoom(null); setSpeaking(false);
      if (timer) clearTimeout(timer);
      if (ok) clearTimeout(ok);
      unguard();
      audioEls.forEach((e) => e.remove()); audioEls.clear();
      void r.disconnect().catch(() => undefined);
    };
  }, [roomId, enabled, attempt]);

  const videoOf = useCallback((uid: string): VideoTrack | undefined => {
    if (!room) return undefined;
    const pub = room.getParticipantByIdentity(uid)?.getTrackPublication(Track.Source.Camera);
    return pub && !pub.isMuted ? (pub.videoTrack as VideoTrack | undefined) : undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room, rev]);

  return { videoOf, speaking };
}
