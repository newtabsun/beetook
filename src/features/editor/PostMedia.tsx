// Renders a post's media with every edit applied (filters/adjust/crop/text/stickers/overlays/transitions, trim/speed/sound, 105 photo themes).
import { useVideoPlayer, VideoView } from 'expo-video';
import { createElement, useEffect, useRef, useState, type ComponentProps } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Icon } from '../../components/Icons';
import { DEFAULT_THEME_ID, type MediaEdit } from './edit';
import { EditedFrame } from './EditTools';
import { activeFx, fxFrame } from './ObjTools';
import { Theme105Stage } from './themes105/Theme105Stage';

type Editable = ComponentProps<typeof EditedFrame>['editable'];
type VideoProps = { uri: string; edit?: MediaEdit; width: number; height: number; onProgress?: (now: number, dur: number) => void; editable?: Editable };

const rateAt = (edit: MediaEdit | undefined, t: number) => {
  const f = activeFx(edit?.fx, t);
  return Math.min(16, Math.max(0.1, (edit?.speed ?? 1) * (f ? (fxFrame(f.type, (t - f.at) / f.dur).rate ?? 1) : 1)));
};

/** Web: native <video> element; a rAF loop enforces trim, speed ramps and feeds time to timed FX/overlays. */
function WebVideo({ uri, edit, width, height, onProgress, editable }: VideoProps) {
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const ref = useRef<HTMLVideoElement | null>(null);
  const [soundOn, setSoundOn] = useState(false);
  const [now, setNow] = useState(0);
  const cfg = useRef({ edit, onProgress });
  cfg.current = { edit, onProgress };
  useEffect(() => { if (ref.current) ref.current.muted = !!edit?.muted || !soundOn; }, [edit?.muted, soundOn]);
  useEffect(() => {
    const v = ref.current;
    if (!v) return undefined;
    void v.play().catch(() => undefined);
    let raf = 0;
    let last = -1;
    const loop = () => {
      const { edit: e, onProgress: cb } = cfg.current;
      const start = e?.trimStart ?? 0;
      if (v.currentTime < start - 0.05 || (e?.trimEnd && v.currentTime >= e.trimEnd)) v.currentTime = start;
      const r = rateAt(e, v.currentTime);
      if (Math.abs(v.playbackRate - r) > 0.01) v.playbackRate = r;
      if (Math.abs(v.currentTime - last) > 0.03) {
        last = v.currentTime;
        setNow(last);
        cb?.(last, Number.isFinite(v.duration) ? v.duration : 0);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [uri]);
  return (
    <EditedFrame edit={edit} width={width} height={height} time={now} editable={editable}>
      {createElement('video', { ref, src: uri, key: `${uri}#${retry}`, autoPlay: true, muted: true, loop: true, playsInline: true, onError: () => setFailed(true), onPlaying: () => setFailed(false), style: { width, height, objectFit: 'contain', background: '#000' } })}
      {failed && (
        <Pressable onPress={() => { setFailed(false); setRetry((n) => n + 1); }} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: '#000' }}>
          <Text style={{ color: '#fff', fontWeight: '800' }}>This video can't be played</Text>
          <Text style={{ color: '#FFA500', fontWeight: '800', marginTop: 6 }}>Tap to retry</Text>
        </Pressable>
      )}
      {!edit?.muted && !editable && (
        <Pressable accessibilityLabel={soundOn ? 'Mute' : 'Unmute'} onPress={() => setSoundOn(!soundOn)} style={s.sound}>
          <Icon name={soundOn ? 'volume' : 'mute'} size={16} />
        </Pressable>
      )}
    </EditedFrame>
  );
}

export function EditedVideo(props: VideoProps) {
  return Platform.OS === 'web' ? <WebVideo {...props} /> : <NativeVideo {...props} />;
}

function NativeVideo({ uri, edit, width, height, onProgress, editable }: VideoProps) {
  const [soundOn, setSoundOn] = useState(true);
  const [now, setNow] = useState(0);
  const player = useVideoPlayer(uri, (p) => { p.loop = true; p.muted = true; p.play(); });
  const cfg = useRef({ edit, onProgress });
  cfg.current = { edit, onProgress };
  useEffect(() => { player.muted = !!edit?.muted || !soundOn; }, [player, edit?.muted, soundOn]);
  useEffect(() => {
    const t = setInterval(() => {
      const { edit: e, onProgress: cb } = cfg.current;
      const start = e?.trimStart ?? 0;
      if (player.currentTime < start || (e?.trimEnd && player.currentTime >= e.trimEnd)) player.currentTime = start;
      player.playbackRate = rateAt(e, player.currentTime);
      if (!player.playing) player.play();
      setNow(player.currentTime);
      cb?.(player.currentTime, player.duration || 0);
    }, 100);
    return () => clearInterval(t);
  }, [player]);
  return (
    <EditedFrame edit={edit} width={width} height={height} time={now} editable={editable}>
      <VideoView player={player} style={{ width, height }} contentFit="contain" nativeControls={false} />
      {!edit?.muted && !editable && (
        <Pressable accessibilityLabel={soundOn ? 'Mute' : 'Unmute'} onPress={() => setSoundOn(!soundOn)} style={s.sound}>
          <Icon name={soundOn ? 'volume' : 'mute'} size={16} />
        </Pressable>
      )}
    </EditedFrame>
  );
}

export function PostMedia({ kind, sources, edit, width, height }: {
  kind: 'photos' | 'video'; sources: string[]; edit?: MediaEdit; width: number; height: number;
}) {
  if (kind === 'video') return <EditedVideo uri={sources[0]} edit={edit} width={width} height={height} />;
  const w = Math.min(width, (height * 720) / 1280);
  return (
    <EditedFrame edit={edit} width={width} height={height}>
      <Theme105Stage sources={sources} themeId={edit?.themeId ?? DEFAULT_THEME_ID} seconds={edit?.seconds ?? 2} width={w} />
    </EditedFrame>
  );
}

const s = StyleSheet.create({
  sound: { position: 'absolute', right: 10, bottom: 10, width: 32, height: 32, borderRadius: 16, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center' },
});
