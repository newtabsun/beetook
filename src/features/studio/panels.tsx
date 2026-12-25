// Tool panels of the editor. They take the place of the timeline, never of the video.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, FlatList, Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Icon, type IconName } from '../../components/Icons';
import { isLowMemoryDevice } from '../../lib/device';
import { colors } from '../../theme';
import type { MediaEdit, ObjOverlay } from '../editor/edit';
import { FILTERS, NATIVE_THEMES } from '../editor/motion';
import { EMOJI_STICKERS, TEXT_STICKERS } from '../editor/ObjTools';
import { EFFECTS, TEXT_ANIMS, TRANSITIONS } from './fx';
import { FONTS } from './Mark';
import { clipsOf, lengthOf, photoClips } from './model';
import { Scene } from './Scene';
import { listSounds, niceTitle, type SoundRow } from './sound';
import { applyTemplate, TEMPLATES, themeLens } from './templates';

export function Slide({ label, value, min, max, step = 0.01, show, onChange, onStart, onEnd }: { label: string; value: number; min: number; max: number; step?: number; show?: (v: number) => string; onChange: (v: number) => void; onStart?: () => void; onEnd?: () => void }) {
  const w = useRef(1); const x0 = useRef(0); const v0 = useRef(0);
  const put = (x: number) => { const v = min + Math.max(0, Math.min(1, x / w.current)) * (max - min); onChange(Math.round(Math.round(v / step) * step * 1000) / 1000); };
  const p = Math.max(0, Math.min(1, (value - min) / (max - min)));
  return (
    <View style={s.slide}>
      <Text style={s.slideL}>{label}</Text>
      <View accessibilityLabel={label} testID={`slide-${label}`} style={s.slideT} onLayout={(e) => { w.current = Math.max(1, e.nativeEvent.layout.width); }}
        onStartShouldSetResponder={() => true} onMoveShouldSetResponder={() => true} onResponderTerminationRequest={() => false}
        onResponderGrant={(e) => { onStart?.(); x0.current = e.nativeEvent.pageX; v0.current = e.nativeEvent.locationX; put(e.nativeEvent.locationX); }}
        onResponderMove={(e) => put(v0.current + e.nativeEvent.pageX - x0.current)} onResponderRelease={() => onEnd?.()} onResponderTerminate={() => onEnd?.()}>
        <View pointerEvents="none" style={s.track}><View style={[s.fill, { width: `${p * 100}%` }]} /></View>
        <View pointerEvents="none" style={[s.knob, { left: `${p * 100}%` }]} />
      </View>
      <Text style={s.slideV}>{show ? show(value) : `${Math.round(value * 100)}%`}</Text>
    </View>
  );
}
export function Pill({ on, label, icon, onPress }: { on?: boolean; label: string; icon?: IconName; onPress: () => void }) {
  return <Pressable accessibilityLabel={label} onPress={onPress} style={[s.pill, on && s.on]}>{icon && <Icon name={icon} size={14} color={on ? '#000' : '#fff'} />}<Text style={[s.pillT, on && s.onT]}>{label}</Text></Pressable>;
}
export const Row = ({ children }: { children: ReactNode }) => <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={s.row} keyboardShouldPersistTaps="handled">{children}</ScrollView>;
export const Title = ({ children }: { children: string }) => <Text style={s.h}>{children}</Text>;

/** One clock for all small previews. */
function useTick(on: boolean) { const [t, set] = useState(0); useEffect(() => { if (!on) return undefined; const t0 = Date.now(); const i = setInterval(() => set((Date.now() - t0) / 1000), isLowMemoryDevice ? 140 : 70); return () => clearInterval(i); }, [on]); return t; }
const TW = 70; const TH = 112;
type Tile = { id: string; name: string; edit: MediaEdit; pics: string[]; photos: boolean };
/** Row of choices that play what they do, with the person's own pictures. */
export function Tiles({ items, value, onPick, testID }: { items: Tile[]; value?: string; onPick: (id: string) => void; testID?: string }) {
  const t = useTick(true);
  return (
    <FlatList testID={testID} horizontal data={items} keyExtractor={(x) => x.id} showsHorizontalScrollIndicator={false} initialNumToRender={7} windowSize={3} extraData={`${t}|${value}`} contentContainerStyle={{ gap: 9, paddingHorizontal: 12 }}
      renderItem={({ item }) => {
        const clips = item.photos ? photoClips(item.edit, item.pics.length) : clipsOf(item.edit, 6); const total = lengthOf(clips);
        return (
          <Pressable accessibilityLabel={item.name} onPress={() => onPick(item.id)} style={{ width: TW }}>
            <View style={[s.tile, value === item.id && s.tileOn]}>
              {item.pics.length ? <Scene edit={item.edit} clips={clips} t={total ? t % total : 0} photos={item.photos} width={TW} height={TH} media={(i, w, h) => <Image source={{ uri: item.pics[i < 0 ? -1 - i : i] ?? item.pics[0] }} style={{ width: w, height: h }} resizeMode="cover" fadeDuration={0} />} /> : null}
              {item.id === '' && <View style={s.none}><Icon name="ban" size={22} /></View>}
            </View>
            <Text numberOfLines={1} style={[s.tileT, value === item.id && { color: colors.primary }]}>{item.name}</Text>
          </Pressable>
        );
      }} />
  );
}

const some = (pics: string[], n = 4) => (pics.length ? Array.from({ length: Math.min(n, Math.max(2, pics.length)) }, (_, i) => pics[i % pics.length]) : []);
export function ThemePanel({ edit, pics, onPick }: { edit: MediaEdit; pics: string[]; onPick: (id: number) => void }) {
  const four = some(pics);
  const items = NATIVE_THEMES.map((t) => ({ id: String(t.id), name: t.name, photos: true, pics: four, edit: { v: 2, themeId: t.id, lens: themeLens(t.id, four.length) ?? four.map(() => 1.4), filter: t.look } as MediaEdit }));
  const cur = NATIVE_THEMES.find((t) => t.id === edit.themeId);
  return <><Title>{cur ? cur.desc : 'Pick a style for your photos'}</Title><Tiles testID="themes" items={items} value={String(edit.themeId ?? '')} onPick={(id) => onPick(Number(id))} /></>;
}
export function TemplatePanel({ edit, still, onPick }: { edit: MediaEdit; still: string[]; onPick: (id: string) => void }) {
  const items = [{ id: '', name: 'None', photos: false, pics: still, edit: { v: 2 } as MediaEdit }, ...TEMPLATES.map((t) => ({ id: t.id, name: t.name, photos: false, pics: still, edit: { v: 2, beat: 0.5, ...applyTemplate({ v: 2, beat: 0.5 }, 6, t) } as MediaEdit }))];
  const cur = TEMPLATES.find((t) => t.id === edit.template);
  return <><Title>{cur ? cur.desc : 'One tap edits the whole video'}</Title><Tiles testID="templates" items={items} value={edit.template ?? ''} onPick={onPick} /></>;
}
export function EffectPanel({ value, still, onPick }: { value?: string; still: string[]; onPick: (id: string) => void }) {
  return <Tiles testID="effects" value={value} onPick={onPick} items={EFFECTS.map((e) => ({ id: e.id, name: e.name, photos: false, pics: still, edit: { v: 2, beat: 0.5, segments: [{ s: 0, e: 2 }], fx: [{ id: 'x', type: e.id, at: 0, dur: 2 }] } as MediaEdit }))} />;
}
/** Photos show both pictures during the change; a video leaves and enters. */
export function TransPanel({ value, pics, photos, onPick }: { value?: string; pics: string[]; photos: boolean; onPick: (id: string) => void }) {
  const two = some(pics, 2);
  const list = TRANSITIONS.filter((t) => photos || !t.both);
  return <Tiles testID="transitions" value={value ?? ''} onPick={onPick} items={[{ id: '', name: photos ? 'Theme' : 'None', photos, pics: two, edit: { v: 2 } as MediaEdit }, ...list.map((t) => ({ id: t.id, name: t.name, photos, pics: two,
    edit: (photos ? { v: 2, lens: [0.9, 0.9], photoTr: [undefined, t.id] } : { v: 2, segments: [{ s: 0, e: 0.8 }, { s: 1, e: 1.8, tr: t.id, td: 0.7 }] }) as MediaEdit }))]} />;
}
export function FilterPanel2({ edit, still, onPick }: { edit: MediaEdit; still: string[]; onPick: (id: string) => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 9, paddingHorizontal: 12 }}>
      {FILTERS.map((f) => (
        <Pressable key={f.id} accessibilityLabel={f.name} onPress={() => onPick(f.id)} style={{ width: TW }}>
          <View style={[s.tile, (edit.filter ?? 'none') === f.id && s.tileOn]}>{still[0] ? <Scene edit={{ v: 2, filter: f.id }} clips={clipsOf({}, 1)} t={0} width={TW} height={TH} media={(_i, w, h) => <Image source={{ uri: still[0] }} style={{ width: w, height: h }} resizeMode="cover" />} /> : null}</View>
          <Text numberOfLines={1} style={[s.tileT, (edit.filter ?? 'none') === f.id && { color: colors.primary }]}>{f.name}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

const TEXT_COLORS = ['#FFFFFF', '#000000', '#FFA500', '#FFD400', '#FF3B30', '#FF4FD8', '#B388FF', '#0A84FF', '#00E5FF', '#34C759', '#B6FF3B'];
const TEXT_BG = [['none', 'Plain'], ['outline', 'Outline'], ['box', 'Box'], ['pill', 'Label'], ['neon', 'Neon']] as const;
export function TextPanel2({ o, focus, onChange }: { o: ObjOverlay; focus: boolean; onChange: (p: Partial<ObjOverlay>, key: string) => void }) {
  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 9, paddingBottom: 8 }}>
      {o.kind === 'text' && <TextInput testID="text-input" autoFocus={focus} value={o.content} onChangeText={(content) => onChange({ content }, 'text')} placeholder="Type here" placeholderTextColor="rgba(255,255,255,0.4)" multiline maxLength={160} style={s.input} />}
      {o.kind === 'text' && <Row>{TEXT_COLORS.map((c) => <Pressable key={c} accessibilityLabel={`Color ${c}`} onPress={() => onChange({ color: c }, 'color')} style={[s.dot, { backgroundColor: c }, o.color === c && s.dotOn]} />)}</Row>}
      {o.kind === 'text' && <Row>{TEXT_BG.map(([id, n]) => <Pill key={id} on={(o.bg ?? 'none') === id} label={n} onPress={() => onChange({ bg: id }, 'bg')} />)}<View style={s.sep} />{FONTS.map((f) => <Pill key={f.id} on={(o.font ?? 'bold') === f.id} label={f.name} onPress={() => onChange({ font: f.id }, 'font')} />)}</Row>}
      <Row>{TEXT_ANIMS.map(([id, n]) => <Pill key={id} on={(o.anim ?? 'none') === id} label={n} onPress={() => onChange({ anim: id }, 'anim')} />)}</Row>
      <Slide label="Size" value={o.size} min={o.kind === 'media' ? 8 : 10} max={o.kind === 'media' ? 100 : 160} step={1} show={(v) => String(v)} onChange={(size) => onChange({ size }, 'size')} />
      <Slide label="Opacity" value={o.opacity} min={10} max={100} step={1} show={(v) => `${v}%`} onChange={(opacity) => onChange({ opacity }, 'opacity')} />
    </ScrollView>
  );
}
export function StickerPanel2({ onAdd }: { onAdd: (o: Partial<ObjOverlay> & Pick<ObjOverlay, 'kind' | 'content'>) => void }) {
  return (
    <ScrollView contentContainerStyle={{ paddingHorizontal: 12, gap: 10, paddingBottom: 10 }}>
      <View style={s.wrap}>{EMOJI_STICKERS.map((e) => <Pressable key={e} accessibilityLabel={`Emoji ${e}`} onPress={() => onAdd({ kind: 'sticker', content: e, size: 64, anim: 'pop' })} style={s.emo}><Text style={{ fontSize: 26 }}>{e}</Text></Pressable>)}</View>
      <View style={s.wrap}>{TEXT_STICKERS.map((t) => <Pressable key={t.id} accessibilityLabel={`Sticker ${t.text}`} onPress={() => onAdd({ kind: 'label', content: t.text, styleId: t.id, size: 34, anim: 'pop' })} style={s.stk}><Text numberOfLines={1} style={[{ fontSize: 14, fontWeight: '900' }, t.style]}>{t.text}</Text></Pressable>)}</View>
    </ScrollView>
  );
}

export function MusicList({ busy, onFile, onPick }: { busy: boolean; onFile: () => void; onPick: (x: SoundRow) => void }) {
  const [q, setQ] = useState(''); const [list, setList] = useState<SoundRow[] | null>(null); const [err, setErr] = useState('');
  useEffect(() => { let on = true; const t = setTimeout(() => { setErr(''); listSounds(q).then((r) => { if (on) setList(r); }, (e: Error) => { if (on) { setErr(e.message); setList([]); } }); }, q ? 350 : 0); return () => { on = false; clearTimeout(t); }; }, [q]);
  return (
    <View style={{ flex: 1, gap: 8 }}>
      <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 12 }}>
        <TextInput value={q} onChangeText={setQ} placeholder="Search sounds" placeholderTextColor="rgba(255,255,255,0.4)" style={[s.input, { flex: 1, marginHorizontal: 0, minHeight: 40 }]} />
        <Pressable accessibilityLabel="From phone" disabled={busy} onPress={onFile} style={[s.pill, s.on, { height: 40 }]}>{busy ? <ActivityIndicator size="small" color="#000" /> : <Icon name="music" size={14} color="#000" />}<Text style={s.onT}>From phone</Text></Pressable>
      </View>
      {list === null ? <ActivityIndicator color={colors.primary} /> : (
        <FlatList data={list} keyExtractor={(x) => x.id} keyboardShouldPersistTaps="handled" ListEmptyComponent={<Text style={s.empty}>{err || 'No sound found'}</Text>}
          renderItem={({ item }) => <Pressable accessibilityLabel={`Use ${niceTitle(item.title)}`} onPress={() => onPick(item)} style={s.song}><View style={s.disc}><Icon name="music" size={15} /></View><Text numberOfLines={1} style={s.songT}>{niceTitle(item.title)}</Text><Text style={s.use}>Use</Text></Pressable>} />
      )}
    </View>
  );
}

export const s = StyleSheet.create({
  h: { color: 'rgba(255,255,255,0.6)', fontSize: 12, fontWeight: '700', paddingHorizontal: 12, paddingBottom: 7 },
  row: { gap: 8, paddingHorizontal: 12, alignItems: 'center' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pill: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 34, paddingHorizontal: 13, borderRadius: 17, backgroundColor: 'rgba(255,255,255,0.11)' },
  pillT: { color: '#fff', fontWeight: '800', fontSize: 12 },
  on: { backgroundColor: colors.primary }, onT: { color: '#000', fontWeight: '800', fontSize: 12 },
  sep: { width: 1, height: 20, backgroundColor: 'rgba(255,255,255,0.25)' },
  slide: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, gap: 12 },
  slideL: { color: 'rgba(255,255,255,0.75)', fontWeight: '700', fontSize: 12, width: 72 },
  slideT: { flex: 1, height: 32, justifyContent: 'center' },
  slideV: { color: '#fff', fontWeight: '800', fontSize: 12, width: 46, textAlign: 'right' },
  track: { height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.2)', overflow: 'hidden' }, fill: { height: 4, backgroundColor: colors.primary },
  knob: { position: 'absolute', width: 18, height: 18, borderRadius: 9, marginLeft: -9, backgroundColor: '#fff' },
  tile: { width: TW, height: TH, borderRadius: 10, overflow: 'hidden', backgroundColor: '#242428', borderWidth: 2, borderColor: 'transparent' }, tileOn: { borderColor: colors.primary },
  tileT: { color: '#fff', fontSize: 11, fontWeight: '700', textAlign: 'center', marginTop: 4 },
  none: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.5)' },
  input: { backgroundColor: 'rgba(255,255,255,0.1)', color: '#fff', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 9, marginHorizontal: 12, fontSize: 15, fontWeight: '700', maxHeight: 84 },
  dot: { width: 28, height: 28, borderRadius: 14, borderWidth: 2, borderColor: 'rgba(255,255,255,0.3)' }, dotOn: { borderColor: colors.primary, transform: [{ scale: 1.18 }] },
  emo: { width: 46, height: 46, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.07)', alignItems: 'center', justifyContent: 'center' },
  stk: { height: 42, paddingHorizontal: 12, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.07)', alignItems: 'center', justifyContent: 'center' },
  song: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 7 },
  disc: { width: 34, height: 34, borderRadius: 17, backgroundColor: 'rgba(255,165,0,0.25)', alignItems: 'center', justifyContent: 'center' },
  songT: { color: '#fff', flex: 1, fontWeight: '700' }, use: { color: colors.primary, fontWeight: '900' },
  empty: { color: 'rgba(255,255,255,0.5)', textAlign: 'center', padding: 20 },
});
