// Live game duel: the two competitors stream from two different LiveKit rooms, so a viewer of one room never receives the
// other competitor's camera or voice. While a game runs, this hook adds a second, subscribe-only connection (never
// publishing) to the OTHER room: the competitor cards show the real live video, and the other side's voices (the other
// player and his seated guests) play here too, so both players and their audiences hear each other for every game.
import { useCallback, useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { Room, RoomEvent, Track, type RemoteTrack, type RemoteTrackPublication, type VideoTrack } from 'livekit-client';
import { fetchPeerToken, initLiveKit } from '../../lib/livekit';

const IS_WEB = Platform.OS === 'web';

export function usePeerVideo(roomId: string, enabled: boolean) {
  const [room, setRoom] = useState<Room | null>(null);
  const [rev, setRev] = useState(0);

  useEffect(() => {
    if (!enabled) return undefined;
    initLiveKit();
    let dead = false;
    const r = new Room({ adaptiveStream: true, dynacast: true });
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
        await r.connect(t.url, t.token, { autoSubscribe: false });
        if (dead) { void r.disconnect(); return; }
        r.remoteParticipants.forEach((p) => p.trackPublications.forEach(want));
        if (IS_WEB) await r.startAudio().catch(() => undefined);
        setRoom(r);
      } catch { /* best effort: the card keeps showing the avatar */ }
    })();
    return () => {
      dead = true; setRoom(null);
      audioEls.forEach((e) => e.remove()); audioEls.clear();
      void r.disconnect().catch(() => undefined);
    };
  }, [roomId, enabled]);

  const videoOf = useCallback((uid: string): VideoTrack | undefined => {
    if (!room) return undefined;
    const pub = room.getParticipantByIdentity(uid)?.getTrackPublication(Track.Source.Camera);
    return pub && !pub.isMuted ? (pub.videoTrack as VideoTrack | undefined) : undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room, rev]);

  return { videoOf };
}
