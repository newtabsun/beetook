// One text, sticker or picture lying on the video, drawn in frame units (360 x 640). The same view is shown and photographed for the file.
import { Image, Platform, Text, View, type TextStyle } from 'react-native';
import type { ObjOverlay } from '../editor/edit';
import { TEXT_STICKERS } from '../editor/ObjTools';
import { FH, FW } from './model';

const web = Platform.OS === 'web';
export const FONTS: { id: NonNullable<ObjOverlay['font']>; name: string; family?: string; weight: TextStyle['fontWeight'] }[] = [
  { id: 'bold', name: 'Bold', family: undefined, weight: '900' },
  { id: 'serif', name: 'Serif', family: web ? 'Georgia, serif' : 'serif', weight: '700' },
  { id: 'script', name: 'Script', family: web ? 'cursive' : 'cursive', weight: '700' },
  { id: 'mono', name: 'Mono', family: web ? 'monospace' : 'monospace', weight: '700' },
];
export const fontOf = (id?: string) => FONTS.find((f) => f.id === id) ?? FONTS[0];
/** Black or white, whichever can be read on this colour. */
export const readable = (hex: string) => { const n = parseInt(hex.slice(1), 16); return ((n >> 16) & 255) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114 > 150 ? '#000000' : '#FFFFFF'; };

export function textStyle(o: ObjOverlay): TextStyle {
  const c = o.color ?? '#FFFFFF'; const f = fontOf(o.font);
  const base: TextStyle = { fontSize: o.size, lineHeight: Math.round(o.size * 1.25), fontWeight: f.weight, textAlign: 'center', ...(f.family ? { fontFamily: f.family } : {}), color: c };
  if (o.bg === 'box') return { ...base, backgroundColor: 'rgba(0,0,0,0.55)', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8, overflow: 'hidden' };
  if (o.bg === 'pill') return { ...base, color: readable(c), backgroundColor: c, paddingHorizontal: 14, paddingVertical: 4, borderRadius: 14, overflow: 'hidden' };
  if (o.bg === 'neon') return { ...base, color: '#FFFFFF', textShadowColor: c, textShadowOffset: { width: 0, height: 0 }, textShadowRadius: 14 };
  if (o.bg === 'outline') return { ...base, textShadowColor: readable(c), textShadowOffset: { width: 1.5, height: 1.5 }, textShadowRadius: 1.5 };
  return { ...base, textShadowColor: 'rgba(0,0,0,0.45)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 3 };
}

/** The content alone, without position. */
export function MarkBody({ o, onReady }: { o: ObjOverlay; onReady?: () => void }) {
  if (o.kind === 'media') {
    const w = (FW * o.size) / 100;
    return <Image accessibilityLabel="Overlay image" source={{ uri: o.content }} style={{ width: w, height: w }} resizeMode="contain" fadeDuration={0} onLoad={onReady} onError={onReady} />;
  }
  if (o.kind === 'text') return <Text style={[textStyle(o), { maxWidth: FW - 24 }]}>{o.content}</Text>;
  const st = TEXT_STICKERS.find((x) => x.id === o.styleId)?.style;
  return <Text style={[{ fontSize: o.size, fontWeight: '900' }, st]} numberOfLines={1}>{o.content}</Text>;
}

/** Height of the box a text is laid out in. In a box without height Android gives its text no height either. */
const ROOM = 900;
/** Positioned in the frame; `extra` = movement of its animation. */
export function MarkBox({ o, extra, children }: { o: ObjOverlay; extra?: object[]; children: React.ReactNode }) {
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: (o.x / 100) * FW - FW / 2, top: (o.y / 100) * FH - ROOM / 2, width: FW, height: ROOM, alignItems: 'center', justifyContent: 'center', transform: (extra ?? []) as never }}>
      <View pointerEvents="box-none" style={{ transform: [{ rotate: `${o.rotate}deg` }] }}>{children}</View>
    </View>
  );
}
