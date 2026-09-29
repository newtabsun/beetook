// Video editor (MediaEditor video flow subset): trim in/out, speed, mute, live preview.
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { colors } from '../../theme';
import { Icon } from '../../components/Icons';
import { VIDEO_SPEEDS, type MediaEdit } from './edit';

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}.${Math.floor((s % 1) * 10)}`;

export function VideoEditorScreen({ uri, initial, onDone, onCancel }: {
  uri: string; initial?: MediaEdit; onDone: (e: MediaEdit) => void; onCancel: () => void;
}) {
  const { height } = useWindowDimensions();
  const player = useVideoPlayer(uri, (p) => { p.loop = true; p.play(); });
  const [dur, setDur] = useState(0);
  const [start, setStart] = useState(initial?.trimStart ?? 0);
  const [end, setEnd] = useState(initial?.trimEnd ?? 0);
  const [speed, setSpeed] = useState(initial?.speed ?? 1);
  const [muted, setMuted] = useState(!!initial?.muted);
  const [now, setNow] = useState(0);

  useEffect(() => {
    const t = setInterval(() => {
      if (!dur && player.duration > 0) { setDur(player.duration); if (!end) setEnd(player.duration); }
      const e = end || player.duration;
      if (player.currentTime < start || (e && player.currentTime >= e)) player.currentTime = start;
      setNow(player.currentTime);
    }, 150);
    return () => clearInterval(t);
  }, [player, dur, start, end]);
  useEffect(() => { player.playbackRate = speed; }, [player, speed]);
  useEffect(() => { player.muted = muted; }, [player, muted]);

  const step = (v: number, d: number, min: number, max: number) => Math.max(min, Math.min(max, Math.round((v + d) * 10) / 10));
  const Stepper = ({ label, value, set, min, max }: { label: string; value: number; set: (v: number) => void; min: number; max: number }) => (
    <View style={s.stepper}>
      <Text style={s.label}>{label}</Text>
      <Pressable style={s.btn} onPress={() => set(step(value, -0.5, min, max))}><Icon name="minus" size={16} color="#000" /></Pressable>
      <Text style={s.val}>{fmt(value)}</Text>
      <Pressable style={s.btn} onPress={() => set(step(value, 0.5, min, max))}><Icon name="plus" size={16} color="#000" /></Pressable>
    </View>
  );

  return (
    <View style={s.root}>
      <View style={s.head}>
        <Pressable onPress={onCancel} hitSlop={10}><Text style={s.headT}>Cancel</Text></Pressable>
        <Text style={s.headT}>Edit video</Text>
        <Pressable style={s.done} onPress={() => onDone({ trimStart: start, trimEnd: end && end < dur ? end : undefined, speed, muted })}>
          <Text style={s.doneT}>Done</Text>
        </Pressable>
      </View>
      <VideoView player={player} style={{ width: '100%', height: height * 0.5, backgroundColor: '#000' }} contentFit="contain" nativeControls={false} />
      <View style={s.bar}>
        {dur > 0 && (<>
          <View style={[s.sel, { left: `${(start / dur) * 100}%`, width: `${((end - start) / dur) * 100}%` }]} />
          <View style={[s.head2, { left: `${(now / dur) * 100}%` }]} />
        </>)}
      </View>
      <Text style={s.meta}>{fmt(now)} / {fmt(dur)} · clip {fmt(Math.max(0, end - start))}</Text>
      <Stepper label="Trim start" value={start} set={setStart} min={0} max={Math.max(0, end - 0.5)} />
      <Stepper label="Trim end" value={end} set={setEnd} min={start + 0.5} max={dur} />
      <View style={s.row}>
        <Text style={s.label}>Speed</Text>
        {VIDEO_SPEEDS.map((v) => (
          <Pressable key={v} onPress={() => setSpeed(v)} style={[s.chip, speed === v && s.on]}><Text style={[s.chipT, speed === v && s.onT]}>{v}×</Text></Pressable>
        ))}
      </View>
      <View style={s.row}>
        <Pressable onPress={() => setMuted(!muted)} style={[s.chip, muted && s.on]}><Text style={[s.chipT, muted && s.onT]}>{muted ? 'Muted' : 'Sound on'}</Text></Pressable>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 12 },
  headT: { color: '#fff', fontWeight: '800', fontSize: 16 },
  done: { backgroundColor: colors.primary, borderRadius: 99, paddingHorizontal: 16, paddingVertical: 6 },
  doneT: { color: '#000', fontWeight: '900' },
  bar: { height: 10, margin: 16, borderRadius: 5, backgroundColor: 'rgba(255,255,255,0.15)' },
  sel: { position: 'absolute', top: 0, bottom: 0, backgroundColor: colors.primary, borderRadius: 5 },
  head2: { position: 'absolute', top: -4, width: 2, height: 18, backgroundColor: '#fff' },
  meta: { color: 'rgba(255,255,255,0.6)', textAlign: 'center', fontSize: 12 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 6 },
  label: { color: 'rgba(255,255,255,0.7)', fontWeight: '700', width: 80 },
  btn: { width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' },
  btnT: { color: '#fff', fontSize: 18, fontWeight: '900' },
  val: { color: '#fff', fontWeight: '800', minWidth: 60, textAlign: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 6 },
  chip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 99, backgroundColor: 'rgba(255,255,255,0.1)' },
  chipT: { color: '#fff', fontWeight: '700' },
  on: { backgroundColor: colors.primary },
  onT: { color: '#000' },
});
