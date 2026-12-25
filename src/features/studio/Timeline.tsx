// Timeline of the editor: the needle stands in the middle, the strip moves under it. Clips, effects, texts and sound each have a lane.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Image, Platform, Pressable, ScrollView, StyleSheet, Text, View, type GestureResponderEvent } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Icon } from '../../components/Icons';
import { colors } from '../../theme';
import type { MediaEdit } from '../editor/edit';
import type { Wave } from './beats';
import type { Film } from './film';
import { effectOf, transOf } from './fx';
import type { Clip } from './model';

export type Sel = { k: 'clip'; i: number } | { k: 'cut'; i: number } | { k: 'mark'; id: string } | { k: 'fx'; id: string } | { k: 'sound' } | null;
const CLIP_H = 54; const BAR_H = 24;
const same = (a: Sel, b: Sel) => JSON.stringify(a) === JSON.stringify(b);

/** Takes a horizontal drag away from the strip. */
function useDrag(move: (dx: number) => void, end: (dx: number) => void, lock: (on: boolean) => void) {
  const x0 = useRef(0); const dx = useRef(0);
  return {
    onStartShouldSetResponder: () => true, onMoveShouldSetResponder: () => true, onResponderTerminationRequest: () => false,
    onResponderGrant: (e: GestureResponderEvent) => { x0.current = e.nativeEvent.pageX; dx.current = 0; lock(true); },
    onResponderMove: (e: GestureResponderEvent) => { dx.current = e.nativeEvent.pageX - x0.current; move(dx.current); },
    onResponderRelease: () => { lock(false); end(dx.current); }, onResponderTerminate: () => { lock(false); end(0); },
  };
}

/** A bar (effect, text, sticker) that can be moved and made longer or shorter. */
function Bar({ from, to, pps, total, top, color, label, on, snaps, onPress, onChange, lock }: { from: number; to: number; pps: number; total: number; top: number; color: string; label: string; on: boolean; snaps: number[]; onPress: () => void; onChange: (a: number, b: number) => void; lock: (on: boolean) => void }) {
  const [d, setD] = useState<{ a: number; b: number } | null>(null);
  const snap = (v: number) => { const n = snaps.find((x) => Math.abs(x - v) * pps < 7); return n ?? v; };
  const calc = (how: 'l' | 'r' | 'm', dx: number) => {
    const t = dx / pps;
    if (how === 'l') return { a: Math.max(0, Math.min(to - 0.2, snap(from + t))), b: to };
    if (how === 'r') return { a: from, b: Math.min(total, Math.max(from + 0.2, snap(to + t))) };
    const len = to - from; const a = Math.max(0, Math.min(total - len, snap(from + t))); return { a, b: a + len };
  };
  const drag = (how: 'l' | 'r' | 'm') => useDrag((dx) => setD(calc(how, dx)), (dx) => { setD(null); if (Math.abs(dx) < 4) { if (how === 'm') onPress(); return; } const r = calc(how, dx); onChange(r.a, r.b); }, lock); // eslint-disable-line react-hooks/rules-of-hooks
  const L = drag('l'); const R = drag('r'); const M = drag('m');
  const x = d ?? { a: from, b: to }; const w = Math.max(14, (x.b - x.a) * pps);
  return (
    <View style={[s.bar, { left: x.a * pps, top, width: w, backgroundColor: color }, on && s.barOn]}>
      {on ? <View {...M} accessibilityLabel={label} style={s.barBody}><Text numberOfLines={1} style={s.barT}>{label}</Text></View>
        : <Pressable accessibilityLabel={label} onPress={onPress} style={s.barBody}><Text numberOfLines={1} style={s.barT}>{label}</Text></Pressable>}
      {on && <><View {...L} style={[s.grip, { left: -13 }]}><View style={s.gripIn} /></View><View {...R} style={[s.grip, { right: -13 }]}><View style={s.gripIn} /></View></>}
    </View>
  );
}

function ClipBox({ c, pps, film, photo, on, onPress, onTrim, lock }: { c: Clip; pps: number; film: Film; photo?: string; on: boolean; onPress: () => void; onTrim: (side: 'l' | 'r', sec: number) => void; lock: (on: boolean) => void }) {
  const [d, setD] = useState({ l: 0, r: 0 });
  const L = useDrag((dx) => setD({ l: dx, r: 0 }), (dx) => { setD({ l: 0, r: 0 }); if (Math.abs(dx) > 2) onTrim('l', dx / pps); }, lock);
  const R = useDrag((dx) => setD({ l: 0, r: dx }), (dx) => { setD({ l: 0, r: 0 }); if (Math.abs(dx) > 2) onTrim('r', dx / pps); }, lock);
  const w = Math.max(6, (c.b - c.a) * pps); const n = Math.max(1, Math.ceil(w / 42));
  const shown = Math.max(12, w - d.l + d.r);
  return (
    <View style={[s.clip, { left: c.a * pps + 1 + d.l, width: shown - 2 }, on && s.clipOn]}>
      <Pressable accessibilityLabel="Clip" onPress={onPress} style={s.clipIn}>
        <View style={{ flexDirection: 'row', marginLeft: -d.l, width: n * 42 }}>
          {Array.from({ length: n }, (_, i) => { const u = photo ?? film.at(c.s + ((i + 0.5) / n) * (c.e - c.s)); return u ? <Image key={i} source={{ uri: u }} style={s.cell} resizeMode="cover" fadeDuration={0} /> : <View key={i} style={s.cell} />; })}
        </View>
        <Text style={s.len}>{(c.b - c.a).toFixed(1)}s{c.sp !== 1 ? ` · ${Math.round(c.sp * 100) / 100}x` : ''}{c.vol === 0 ? ' · muted' : ''}</Text>
      </Pressable>
      {on && <><View testID="trim-left" {...L} style={[s.grip, { left: -14, height: CLIP_H }]}><View style={[s.gripIn, { height: 26 }]} /></View><View testID="trim-right" {...R} style={[s.grip, { right: -14, height: CLIP_H }]}><View style={[s.gripIn, { height: 26 }]} /></View></>}
    </View>
  );
}

/** Sound wave of the added music as it lies under the video. */
function WaveLane({ wave, start, loop, total, pps }: { wave: Wave; start: number; loop: boolean; total: number; pps: number }) {
  const d = useMemo(() => {
    const max = wave.all.reduce((a, b) => Math.max(a, b), 0.01); const len = wave.all.length / wave.rate; let p = '';
    const step = 3; const n = Math.min(4000, Math.floor((total * pps) / step));
    for (let i = 0; i < n; i++) { let t = start + (i * step) / pps; if (t >= len) { if (!loop) break; t %= len; } const h = Math.max(1, (wave.all[Math.floor(t * wave.rate)] / max) * 18); p += `M${i * step} ${12 - h / 2}v${h.toFixed(1)}`; }
    return p;
  }, [wave, start, loop, total, pps]);
  return <Svg pointerEvents="none" width={total * pps} height={BAR_H} style={{ position: 'absolute', left: 0, top: 0 }}><Path d={d} stroke="rgba(255,255,255,0.55)" strokeWidth={1.6} /></Svg>;
}

export function Timeline({ width, height, edit, clips, photos, total, now, film, wave, beats, sel, onSel, onSeek, onTrim, onMark, onFx, onAdd, addLabel, soundTitle }: {
  width: number; height: number; edit: MediaEdit; clips: Clip[]; photos?: string[]; total: number; now: number; film: Film; wave: Wave | null; beats: number[]; sel: Sel;
  onSel: (s: Sel) => void; onSeek: (t: number) => void; onTrim: (i: number, side: 'l' | 'r', sec: number) => void;
  onMark: (id: string, a: number, b: number) => void; onFx: (id: string, a: number, b: number) => void; onAdd?: () => void; addLabel?: string; soundTitle?: string;
}) {
  const [zoom, setZoom] = useState(1);
  const [lockOn, setLock] = useState(false);
  const pps = Math.max(8, Math.min(200, (total > 0 ? Math.max(40, (width * 1.1) / Math.max(4, total)) : 60) * zoom));
  const ref = useRef<ScrollView>(null);
  const put = useRef(0);
  const mine = useRef(false); // a finger is moving the strip
  useEffect(() => { if (mine.current) return; const x = now * pps; if (Math.abs(x - put.current) < 0.7) return; put.current = x; ref.current?.scrollTo({ x, animated: false }); }, [now, pps]);
  const locked = useRef(false);
  const lock = (on: boolean) => { locked.current = on; setLock(on); };
  // Browser: only a wheel, a finger or the mouse moves the needle. Scroll events also come when the strip is laid out again.
  const byHand = useRef(0);
  useEffect(() => {
    if (Platform.OS !== 'web') return undefined;
    const el = (ref.current as unknown as { getScrollableNode?: () => HTMLElement } | null)?.getScrollableNode?.(); if (!el) return undefined;
    const hand = () => { byHand.current = Date.now(); };
    let drag: { x: number; at: number } | null = null;
    const down = (e: PointerEvent) => { if (e.pointerType === 'mouse' && !(e.target as HTMLElement).closest('[data-testid^="trim"]')) drag = { x: e.clientX, at: el.scrollLeft }; };
    const mv = (e: PointerEvent) => { if (!drag || locked.current) return; if (Math.abs(e.clientX - drag.x) > 4) { hand(); el.scrollLeft = drag.at - (e.clientX - drag.x); } };
    const up = () => { drag = null; };
    el.addEventListener('wheel', hand, { passive: true }); el.addEventListener('touchmove', hand, { passive: true }); el.addEventListener('pointerdown', down); window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
    return () => { el.removeEventListener('wheel', hand); el.removeEventListener('touchmove', hand); el.removeEventListener('pointerdown', down); window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); };
  }, []);

  // Bars that overlap in time go to different rows.
  const rows = <X extends { a: number; b: number }>(list: X[]) => { const ends: number[] = []; return list.map((x) => { let r = ends.findIndex((e) => e <= x.a + 0.01); if (r < 0) { r = ends.length; ends.push(0); } ends[r] = x.b; return { ...x, r }; }); };
  const fx = rows((edit.fx ?? []).map((f) => ({ id: f.id, a: f.at, b: Math.min(total, f.at + f.dur), label: effectOf(f.type)?.name ?? transOf(f.type)?.name ?? 'Effect' })).sort((x, y) => x.a - y.a));
  const marks = rows((edit.overlays ?? []).map((o) => ({ id: o.id, a: o.start ?? 0, b: Math.min(total, o.end ?? total), label: o.kind === 'media' ? 'Picture' : o.content.replace(/\n/g, ' ') })).sort((x, y) => x.a - y.a));
  const fxH = Math.max(0, ...fx.map((x) => x.r + 1)) * (BAR_H + 3); const mkH = Math.max(0, ...marks.map((x) => x.r + 1)) * (BAR_H + 3);
  const snaps = [now, ...clips.map((c) => c.a), total, ...beats];
  const every = [0.5, 1, 2, 5, 10, 30, 60].find((x) => x * pps > 46) ?? 60;
  let y = 22;
  const lane = (h: number, node: ReactNode) => { const el = <View key={y} style={{ position: 'absolute', left: 0, right: 0, top: y, height: h }}>{node}</View>; y += h + 5; return el; };
  const body: ReactNode[] = [];
  body.push(lane(CLIP_H, <>
    {clips.map((c, i) => <ClipBox key={`${i}-${c.s}`} c={c} pps={pps} film={film} photo={photos?.[i]} on={sel?.k === 'clip' && sel.i === i} onPress={() => onSel(sel?.k === 'clip' && sel.i === i ? null : { k: 'clip', i })} onTrim={(side, sec) => onTrim(i, side, sec)} lock={lock} />)}
    {clips.slice(1).map((c, i) => <Pressable key={`c${i}`} testID={`cut-${i + 1}`} accessibilityLabel="Transition" hitSlop={6} onPress={() => onSel({ k: 'cut', i: i + 1 })} style={[s.cut, { left: c.a * pps - 11 }, (c.tr || (sel?.k === 'cut' && sel.i === i + 1)) && { backgroundColor: colors.primary }]}><Icon name={c.tr ? 'wand' : 'plus'} size={12} color="#000" strokeWidth={3} /></Pressable>)}
    {onAdd && <Pressable accessibilityLabel={addLabel ?? 'Add clip'} onPress={onAdd} style={[s.add, { left: total * pps + 12 }]}><Icon name="plus" size={20} color="#000" strokeWidth={3} /></Pressable>}
  </>));
  if (fxH) body.push(lane(fxH, fx.map((f) => <Bar key={f.id} from={f.a} to={f.b} pps={pps} total={total} top={f.r * (BAR_H + 3)} color="#7A3CFF" label={f.label} snaps={snaps} on={same(sel, { k: 'fx', id: f.id })} onPress={() => onSel({ k: 'fx', id: f.id })} onChange={(a, b) => onFx(f.id, a, b)} lock={lock} />)));
  if (mkH) body.push(lane(mkH, marks.map((m) => <Bar key={m.id} from={m.a} to={m.b} pps={pps} total={total} top={m.r * (BAR_H + 3)} color="#D9480F" label={m.label} snaps={snaps} on={same(sel, { k: 'mark', id: m.id })} onPress={() => onSel({ k: 'mark', id: m.id })} onChange={(a, b) => onMark(m.id, a, b)} lock={lock} />)));
  body.push(lane(BAR_H, (
    <Pressable accessibilityLabel="Sound lane" onPress={() => onSel({ k: 'sound' })} style={[s.sound, { width: Math.max(130, total * pps) }, !edit.soundUrl && s.soundOff, sel?.k === 'sound' && s.barOn]}>
      {edit.soundUrl && wave ? <WaveLane wave={wave} start={edit.soundStart ?? 0} loop={edit.soundLoop !== false} total={total} pps={pps} /> : null}
      <Icon name="music" size={12} /><Text numberOfLines={1} style={s.barT}>{edit.soundUrl ? soundTitle : 'Add music'}</Text>
    </Pressable>
  )));
  return (
    <View style={{ height, backgroundColor: '#101012' }}>
      <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false} scrollEnabled={!lockOn} nestedScrollEnabled>
        <ScrollView ref={ref} testID="timeline" horizontal showsHorizontalScrollIndicator={false} scrollEnabled={!lockOn} scrollEventThrottle={32} nestedScrollEnabled
          onScrollBeginDrag={() => { mine.current = true; }} onScrollEndDrag={(e) => { if (!e.nativeEvent.velocity?.x) mine.current = false; }} onMomentumScrollEnd={() => { mine.current = false; }}
          onScroll={(e) => { const x = e.nativeEvent.contentOffset.x; if (Math.abs(x - put.current) < 2 || (Platform.OS === 'web' ? Date.now() - byHand.current > 900 : !mine.current)) return; put.current = x; onSeek(Math.max(0, Math.min(total, x / pps))); }}
          contentContainerStyle={{ width: total * pps + width, height: Math.max(height, y + 6) }}>
          <View style={{ position: 'absolute', left: width / 2, top: 0, width: total * pps + 60, height: y }}>
            {Array.from({ length: Math.min(400, Math.floor(total / every) + 1) }, (_, i) => <Text key={i} style={[s.tick, { left: i * every * pps - 20 }]}>{every < 1 ? (i * every).toFixed(1) : `${Math.floor((i * every) / 60)}:${String(Math.round((i * every) % 60)).padStart(2, '0')}`}</Text>)}
            {pps > 24 && beats.length < 500 && beats.map((b, i) => <View key={`b${i}`} pointerEvents="none" style={[s.beat, { left: b * pps - 1.5 }]} />)}
            {body}
          </View>
        </ScrollView>
      </ScrollView>
      <View pointerEvents="none" style={[s.needle, { left: width / 2 - 1 }]} />
      <View style={s.zoom}>
        <Pressable accessibilityLabel="Zoom out" hitSlop={6} onPress={() => setZoom((z) => Math.max(0.25, z / 1.6))} style={s.zb}><Icon name="minus" size={13} /></Pressable>
        <Pressable accessibilityLabel="Zoom in" hitSlop={6} onPress={() => setZoom((z) => Math.min(8, z * 1.6))} style={s.zb}><Icon name="plus" size={13} /></Pressable>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  tick: { position: 'absolute', top: 3, width: 40, textAlign: 'center', color: 'rgba(255,255,255,0.45)', fontSize: 10, fontWeight: '700' },
  beat: { position: 'absolute', top: 17, width: 3, height: 3, borderRadius: 2, backgroundColor: colors.primary },
  clip: { position: 'absolute', top: 0, height: CLIP_H, borderRadius: 7, backgroundColor: '#2a2a2e' },
  clipOn: { borderWidth: 2, borderColor: '#fff', zIndex: 4 },
  clipIn: { flex: 1, overflow: 'hidden', borderRadius: 6 },
  cell: { width: 42, height: CLIP_H, backgroundColor: '#2a2a2e' },
  len: { position: 'absolute', left: 5, top: 3, color: '#fff', fontSize: 10, fontWeight: '800', backgroundColor: 'rgba(0,0,0,0.55)', paddingHorizontal: 4, borderRadius: 4, overflow: 'hidden' },
  cut: { position: 'absolute', top: 16, width: 22, height: 22, borderRadius: 6, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', zIndex: 3 },
  add: { position: 'absolute', top: 7, width: 40, height: 40, borderRadius: 10, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  bar: { position: 'absolute', height: BAR_H, borderRadius: 6 },
  barOn: { borderWidth: 2, borderColor: '#fff', zIndex: 4 },
  barBody: { flex: 1, justifyContent: 'center', paddingHorizontal: 7, overflow: 'hidden' },
  barT: { color: '#fff', fontSize: 11, fontWeight: '800' },
  grip: { position: 'absolute', top: -2, width: 26, height: BAR_H, alignItems: 'center', justifyContent: 'center', zIndex: 6 },
  gripIn: { width: 9, height: 18, borderRadius: 4, backgroundColor: '#fff', borderWidth: 1, borderColor: 'rgba(0,0,0,0.35)' },
  sound: { height: BAR_H, borderRadius: 6, backgroundColor: '#0B7285', flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 7, overflow: 'hidden' },
  soundOff: { backgroundColor: 'rgba(255,255,255,0.08)' },
  needle: { position: 'absolute', top: 0, bottom: 0, width: 2, backgroundColor: '#fff' },
  zoom: { position: 'absolute', right: 6, bottom: 6, flexDirection: 'row', gap: 6 },
  zb: { width: 28, height: 28, borderRadius: 14, backgroundColor: 'rgba(60,60,66,0.95)', alignItems: 'center', justifyContent: 'center' },
});
