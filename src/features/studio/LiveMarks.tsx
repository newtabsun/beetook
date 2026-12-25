// Texts, stickers and pictures in the editor: drag with one finger, size and turn with two fingers or the corner handle.
import { useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, View, type GestureResponderEvent } from 'react-native';
import { Icon } from '../../components/Icons';
import { colors } from '../../theme';
import type { MediaEdit, ObjOverlay } from '../editor/edit';
import { MarkBody, MarkBox } from './Mark';
import { FH, FW, marksAt } from './model';

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const limits = (o: ObjOverlay) => (o.kind === 'media' ? [8, 100] : [10, 160]);
type T2 = { pageX: number; pageY: number };

function One({ o, on, still, extra, opacity, k, onSelect, onStart, onLive, onEnd, onDelete, onGuide }: { o: ObjOverlay; on: boolean; still: boolean; extra?: object[]; opacity: number; k: number; onSelect: () => void; onStart: () => void; onLive: (p: Partial<ObjOverlay>) => void; onEnd: () => void; onDelete: () => void; onGuide: (g: { x: boolean; y: boolean } | null) => void }) {
  const st = useRef<{ o: ObjOverlay; x: number; y: number; d: number; a: number } | null>(null);
  const live = useRef(o); live.current = o;
  const box = useRef<View>(null); const mid = useRef({ x: 0, y: 0 });
  const two = (t: readonly T2[]) => ({ d: Math.hypot(t[0].pageX - t[1].pageX, t[0].pageY - t[1].pageY), a: Math.atan2(t[1].pageY - t[0].pageY, t[1].pageX - t[0].pageX) });
  const turn = (v: number) => { const r = ((Math.round(v) + 540) % 360) - 180; return Math.abs(r) < 5 ? 0 : r; };
  const body = {
    onStartShouldSetResponder: () => true, onMoveShouldSetResponder: () => true, onResponderTerminationRequest: () => false,
    onResponderGrant: (e: GestureResponderEvent) => { onSelect(); onStart(); st.current = { o: live.current, x: e.nativeEvent.pageX, y: e.nativeEvent.pageY, d: 0, a: 0 }; },
    onResponderMove: (e: GestureResponderEvent) => {
      const b = st.current; if (!b) return; const t = e.nativeEvent.touches; const [lo, hi] = limits(b.o);
      if (t && t.length >= 2) {
        const n = two(t as unknown as T2[]);
        if (!b.d) { st.current = { o: live.current, x: 0, y: 0, d: n.d, a: n.a }; return; }
        onLive({ size: Math.round(clamp((b.o.size * n.d) / b.d, lo, hi)), rotate: turn(b.o.rotate + ((n.a - b.a) * 180) / Math.PI) }); return;
      }
      if (b.d) { st.current = { o: live.current, x: e.nativeEvent.pageX, y: e.nativeEvent.pageY, d: 0, a: 0 }; return; }
      let x = clamp(b.o.x + ((e.nativeEvent.pageX - b.x) / k / FW) * 100, 2, 98); let y = clamp(b.o.y + ((e.nativeEvent.pageY - b.y) / k / FH) * 100, 2, 98);
      const g = { x: Math.abs(x - 50) < 1.6, y: Math.abs(y - 50) < 1.2 }; if (g.x) x = 50; if (g.y) y = 50;
      onGuide(g); onLive({ x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 });
    },
    onResponderRelease: () => { st.current = null; onGuide(null); onEnd(); }, onResponderTerminate: () => { st.current = null; onGuide(null); onEnd(); },
  };
  const corner = {
    onStartShouldSetResponder: () => true, onMoveShouldSetResponder: () => true, onResponderTerminationRequest: () => false,
    onResponderGrant: (e: GestureResponderEvent) => {
      onStart(); const { pageX: x, pageY: y } = e.nativeEvent;
      box.current?.measure((_x, _y, w, h, px, py) => { mid.current = { x: px + w / 2, y: py + h / 2 }; st.current = { o: live.current, x, y, d: Math.hypot(x - mid.current.x, y - mid.current.y), a: Math.atan2(y - mid.current.y, x - mid.current.x) }; });
    },
    onResponderMove: (e: GestureResponderEvent) => {
      const b = st.current; if (!b || !b.d) return; const [lo, hi] = limits(b.o); const dx = e.nativeEvent.pageX - mid.current.x; const dy = e.nativeEvent.pageY - mid.current.y;
      onLive({ size: Math.round(clamp((b.o.size * Math.hypot(dx, dy)) / b.d, lo, hi)), rotate: turn(b.o.rotate + ((Math.atan2(dy, dx) - b.a) * 180) / Math.PI) });
    },
    onResponderRelease: () => { st.current = null; onEnd(); }, onResponderTerminate: () => { st.current = null; onEnd(); },
  };
  const h = 24 / k; // handles keep their size on any screen
  return (
    <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, { opacity: on && still ? Math.max(0.35, opacity) : opacity, zIndex: on ? 9 : 1 }]}>
      <MarkBox o={o} extra={on && still ? undefined : extra}>
        <View>
          <View ref={box} collapsable={false} testID={`mark-${o.kind}`} accessibilityLabel={`Overlay ${o.kind}`} {...body}><MarkBody o={o} /></View>
          {on && still && <>
            <View pointerEvents="none" style={{ position: 'absolute', left: -5, right: -5, top: -5, bottom: -5, borderWidth: 1.5 / k, borderColor: '#fff', borderRadius: 6 }} />
            <Pressable accessibilityLabel="Remove" hitSlop={8} onPress={onDelete} style={[s.h, { width: h, height: h, borderRadius: h, left: -5 - h / 2, top: -5 - h / 2, backgroundColor: '#FF2D55' }]}><Icon name="x" size={h * 0.6} strokeWidth={3} /></Pressable>
            <View testID="mark-corner" accessibilityLabel="Resize and rotate" {...corner} style={[s.h, { width: h * 1.2, height: h * 1.2, borderRadius: h, right: -5 - h * 0.6, bottom: -5 - h * 0.6, backgroundColor: colors.primary }]}><Icon name="rotateR" size={h * 0.7} color="#000" strokeWidth={3} /></View>
          </>}
        </View>
      </MarkBox>
    </View>
  );
}

export function LiveMarks({ edit, t, total, playing, k, sel, onSelect, onStart, onLive, onEnd, onDelete }: { edit: MediaEdit; t: number; total: number; playing: boolean; k: number; sel: string | null; onSelect: (id: string) => void; onStart: () => void; onLive: (id: string, p: Partial<ObjOverlay>) => void; onEnd: () => void; onDelete: (id: string) => void }) {
  const [guide, setGuide] = useState<{ x: boolean; y: boolean } | null>(null);
  const list = marksAt(edit, t, total);
  const line = useMemo(() => ({ position: 'absolute' as const, backgroundColor: '#00E5FF' }), []);
  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      {list.map(({ o, fx }) => <One key={o.id} o={o} on={sel === o.id} still={!playing} extra={fx.transform} opacity={(fx.opacity ?? 1) * (o.opacity / 100)} k={k}
        onSelect={() => onSelect(o.id)} onStart={onStart} onLive={(p) => onLive(o.id, p)} onEnd={onEnd} onDelete={() => onDelete(o.id)} onGuide={setGuide} />)}
      {/* Outside this frame tall phones cut the sides off, and the feed has its buttons and caption there. */}
      {guide && <View pointerEvents="none" style={s.safe} />}
      {guide?.x && <View pointerEvents="none" style={[line, { left: FW / 2 - 0.75, top: 0, bottom: 0, width: 1.5 }]} />}
      {guide?.y && <View pointerEvents="none" style={[line, { top: FH / 2 - 0.75, left: 0, right: 0, height: 1.5 }]} />}
    </View>
  );
}
const s = StyleSheet.create({
  h: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  safe: { position: 'absolute', left: FW * 0.09, right: FW * 0.09, top: FH * 0.09, bottom: FH * 0.17, borderWidth: 1, borderStyle: 'dashed', borderColor: 'rgba(255,255,255,0.7)' },
});
