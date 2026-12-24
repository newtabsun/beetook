// Every live seat layout in one place: Go Live, Live settings and the room itself all read this list (fewest seats first).
// The square layouts are described by their cells (fractions of the square), so the room and the small previews always match.
import { Pressable, ScrollView, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { colors } from '../../theme';

export type LayoutKey = 'fullscreen' | 'seats' | 'seats2' | 'seats3' | 'sq1' | 'sq2' | 'sq4' | 'sq6' | 'sq9' | 'sq11' | 'sq16';
export interface Cell { x: number; y: number; w: number; h: number }
export interface LayoutDef { k: LayoutKey; label: string; seats: number; cells?: Cell[] }

/** `cols` × `rows` equal cells inside the given box, row by row. */
const grid = (cols: number, rows: number, box: Cell = { x: 0, y: 0, w: 1, h: 1 }): Cell[] =>
  Array.from({ length: cols * rows }, (_, i) => ({ x: box.x + ((i % cols) * box.w) / cols, y: box.y + (Math.floor(i / cols) * box.h) / rows, w: box.w / cols, h: box.h / rows }));

/** `seats` counts the host. Must equal app_9e1318caf6_layout_seats() in the database. */
export const LAYOUTS: LayoutDef[] = [
  { k: 'fullscreen', label: 'Full screen', seats: 9 }, // the host's picture; up to 8 guests appear at the side when they join
  { k: 'sq1', label: 'Solo', seats: 1, cells: grid(1, 1) },
  { k: 'sq2', label: 'Duo', seats: 2, cells: grid(2, 1) },
  { k: 'sq4', label: '4 seats', seats: 4, cells: grid(2, 2) },
  { k: 'sq6', label: '6 seats', seats: 6, cells: grid(2, 3) },
  { k: 'seats2', label: 'Host + 8', seats: 9 },
  { k: 'sq9', label: '9 seats', seats: 9, cells: grid(3, 3) },
  { k: 'seats', label: 'Big 2 + 8', seats: 10 },
  { k: 'seats3', label: 'Top 1 + 9', seats: 10 },
  { k: 'sq11', label: '11 seats', seats: 11, cells: [
    { x: 0, y: 0, w: 1 / 3, h: 0.5 }, ...grid(2, 2, { x: 1 / 3, y: 0, w: 2 / 3, h: 0.5 }), ...grid(3, 2, { x: 0, y: 0.5, w: 1, h: 0.5 }),
  ] },
  { k: 'sq16', label: '16 seats', seats: 16, cells: [{ x: 0, y: 0, w: 1, h: 0.46 }, ...grid(5, 3, { x: 0, y: 0.46, w: 1, h: 0.54 })] },
];
export const layoutDef = (k?: string | null): LayoutDef => LAYOUTS.find((l) => l.k === k) ?? LAYOUTS[0];
/** Only the full-screen video has no room for a background picture. */
export const layoutHasBg = (k?: string | null) => layoutDef(k).k !== 'fullscreen';

const pct = (n: number) => `${n * 100}%` as const;
export const cellStyle = (c: Cell): ViewStyle => ({ position: 'absolute', left: pct(c.x), top: pct(c.y), width: pct(c.w), height: pct(c.h) });

export function LayoutThumb({ k }: { k: LayoutKey }) {
  const b = (on?: boolean): ViewStyle => ({ borderRadius: 2, backgroundColor: on ? 'rgba(255,165,0,0.85)' : 'rgba(255,255,255,0.3)' });
  const def = layoutDef(k);
  if (def.cells) return (
    <View style={{ aspectRatio: 0.75, justifyContent: 'center' }}>
      <View style={{ width: '100%', aspectRatio: 1 }}>
        {def.cells.map((c, i) => <View key={i} style={[cellStyle(c), { padding: 1 }]}><View style={[b(i === 0), { flex: 1 }]} /></View>)}
      </View>
    </View>
  );
  if (k === 'fullscreen') return <View style={[b(true), { width: '100%', aspectRatio: 0.75 }]} />;
  if (k === 'seats3') return (
    <View style={{ aspectRatio: 0.75, justifyContent: 'center', gap: 2 }}>
      {[[0], [1, 2, 3], [4, 5, 6], [7, 8, 9]].map((r) => <View key={r[0]} style={{ flexDirection: 'row', justifyContent: 'center', gap: 2 }}>{r.map((i) => <View key={i} style={[b(i === 0), { width: '28%', aspectRatio: 1 }]} />)}</View>)}
    </View>
  );
  if (k === 'seats') return (
    <View style={{ gap: 2, aspectRatio: 0.75, justifyContent: 'center' }}>
      <View style={{ flexDirection: 'row', gap: 2 }}><View style={[b(true), { flex: 1, aspectRatio: 1 }]} /><View style={[b(), { flex: 1, aspectRatio: 1 }]} /></View>
      {[0, 1].map((r) => <View key={r} style={{ flexDirection: 'row', gap: 2 }}>{[0, 1, 2, 3].map((i) => <View key={i} style={[b(), { flex: 1, aspectRatio: 1 }]} />)}</View>)}
    </View>
  );
  return (
    <View style={{ flexDirection: 'row', gap: 2, aspectRatio: 0.75 }}>
      <View style={[b(true), { flex: 1 }]} />
      <View style={{ flex: 1, gap: 2 }}>{[0, 1, 2, 3].map((r) => <View key={r} style={{ flex: 1, flexDirection: 'row', gap: 2 }}><View style={[b(), { flex: 1 }]} /><View style={[b(), { flex: 1 }]} /></View>)}</View>
    </View>
  );
}

export function LayoutPicker({ value, onPick, busy }: { value: LayoutKey; onPick: (k: LayoutKey) => void; busy?: boolean }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 16 }}>
      {LAYOUTS.map((l) => (
        <Pressable key={l.k} accessibilityLabel={`Layout ${l.label}`} accessibilityState={{ selected: value === l.k }} disabled={busy} onPress={() => onPick(l.k)} style={{ width: 66, opacity: busy ? 0.6 : 1 }}>
          <View style={[s.box, value === l.k && { borderColor: colors.primary }]}><LayoutThumb k={l.k} /></View>
          <Text numberOfLines={1} style={[s.t, value === l.k && { color: colors.primary }]}>{l.label}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  box: { padding: 6, borderRadius: 12, borderWidth: 2, borderColor: 'rgba(255,255,255,0.25)', backgroundColor: 'rgba(0,0,0,0.5)' },
  t: { color: '#fff', fontSize: 10, fontWeight: '700', textAlign: 'center', marginTop: 4 },
});
