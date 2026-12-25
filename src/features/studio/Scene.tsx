// The picture of an edited post at one moment. Feed, editor and previews all use it, and bake.ts writes the same layers into the file.
import type { ReactNode } from 'react';
import { Image, Platform, StyleSheet, View, type ViewStyle } from 'react-native';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';
import type { MediaEdit } from '../editor/edit';
import { MarkBody, MarkBox } from './Mark';
import { boxOf, duetBoxes, FH, FW, lengthOf, lookOf, marksAt, placeOf, plainLook, sceneAt, type Box, type Clip, type LookSpec } from './model';

const fill = StyleSheet.absoluteFill;
function LookLayer({ look }: { look: LookSpec }) {
  const [r, g, b, a] = look.tint;
  return (<>
    {a > 0 && <View pointerEvents="none" style={[fill, { backgroundColor: `rgba(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)},${a})` }]} />}
    {look.vignette > 0 && (
      <Svg pointerEvents="none" style={fill} width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
        <Defs><RadialGradient id="vg" cx="50" cy="50" r="70.4" gradientUnits="userSpaceOnUse">
          <Stop offset="0.45" stopColor="#000" stopOpacity="0" /><Stop offset="0.72" stopColor="#000" stopOpacity={look.vignette * 0.375} /><Stop offset="1" stopColor="#000" stopOpacity={look.vignette * 0.75} />
        </RadialGradient></Defs>
        <Rect x="0" y="0" width="100" height="100" fill="url(#vg)" />
      </Svg>
    )}
  </>);
}
const boxStyle = (b: Box): ViewStyle => ({ position: 'absolute', left: FW / 2 + b.x - b.w / 2, top: FH / 2 + b.y - b.h / 2, width: b.w, height: b.h, borderRadius: b.r, overflow: 'hidden', backgroundColor: '#000' });

export interface SceneProps {
  edit: MediaEdit; clips: Clip[]; t: number; photos?: boolean; width: number; height: number;
  /** Whole frame visible (editor) instead of filling the screen (feed). */ contain?: boolean;
  /** The picture itself: photo number i, or the video. Must fill w x h. */
  media: (i: number, w: number, h: number, fit: 'cover' | 'contain') => ReactNode;
  /** Still picture for the blurred background. */ still?: string | null;
  /** The other video of a duet and its width/height. */ other?: ReactNode; otherAspect?: number;
  /** Replaces the plain texts and stickers (editor: movable ones). */ marks?: ReactNode;
  children?: ReactNode;
}

export function Scene({ edit, clips, t, photos, width, height, contain, media, still, other, otherAspect, marks, children }: SceneProps) {
  const k = contain ? Math.min(width / FW, height / FH) : Math.max(width / FW, height / FH);
  const sc = sceneAt(edit, clips, t, !!photos);
  const look = lookOf(edit);
  const css = plainLook(look) ? '' : `brightness(${look.b}) contrast(${look.c}) saturate(${look.s})`;
  const fit = edit.fit === 'fit' && !edit.duet;
  const place = placeOf(edit); const [bw, bh] = boxOf(edit);
  const duet = edit.duet && other ? duetBoxes(edit.duet, otherAspect) : null;
  const shots = photos ? [...sc.shots] : sc.shots;
  // The next photo is already there, invisible: no black flash when it comes.
  if (photos && shots.length) { const n = shots[shots.length - 1].i + 1; if (n < clips.length) shots.unshift({ i: n, fx: { opacity: 0 } }); }
  const picture = shots.map((x) => {
    const inner = (
      <View style={[{ position: 'absolute', left: (FW - bw) / 2, top: (FH - bh) / 2, width: bw, height: bh, overflow: 'hidden', transform: place as never }, css ? ({ filter: css } as ViewStyle) : null]}>
        {media(x.i, bw, bh, fit ? 'contain' : 'cover')}
      </View>
    );
    const style = { opacity: x.fx.opacity ?? 1, transform: (x.fx.transform ?? []) as never, ...(x.fx.filter ? { filter: x.fx.filter } : {}) } as ViewStyle;
    if (duet) {
      const m = duet.me; const only = ((x.fx.transform ?? []) as object[]).filter((o) => !('translateX' in o) && !('translateY' in o));
      return (
        <View key={photos ? x.i : 'v'} style={[boxStyle(m), { opacity: x.fx.opacity ?? 1, transform: only as never }]}>
          <View style={[fill, css ? ({ filter: css } as ViewStyle) : null, { transform: place.filter((o) => 'scaleX' in o || 'scaleY' in o) as never }]}>{media(x.i, m.w, m.h, 'cover')}</View>
          <LookLayer look={look} />
        </View>
      );
    }
    return <View key={photos ? x.i : 'v'} pointerEvents="none" style={[fill, style]}>{inner}<LookLayer look={look} /></View>;
  });
  const second = duet ? <View key="other" pointerEvents="none" style={boxStyle(duet.other)}>{other}</View> : null;
  return (
    <View style={{ width, height, overflow: 'hidden', backgroundColor: '#000' }}>
      <View style={{ position: 'absolute', left: (width - FW) / 2, top: (height - FH) / 2, width: FW, height: FH, overflow: 'hidden', transform: [{ scale: k }] }}>
        {fit && (photos ? <View key="back" style={fill}><View style={[fill, Platform.OS === 'web' ? ({ filter: 'blur(24px)', transform: [{ scale: 1.2 }] } as ViewStyle) : null]}>{media(-1 - (sc.shots[sc.shots.length - 1]?.i ?? 0), FW, FH, 'cover')}</View><View style={[fill, { backgroundColor: 'rgba(0,0,0,0.35)' }]} /></View>
          : <View key="back" style={[fill, { backgroundColor: '#1a1a1a' }]}>{still ? <Image source={{ uri: still }} blurRadius={Platform.OS === 'web' ? 20 : 14} style={{ width: FW, height: FH }} resizeMode="cover" /> : null}<View style={[fill, { backgroundColor: 'rgba(0,0,0,0.35)' }]} /></View>)}
        {duet?.top === 'me' && second}
        {picture}
        {duet?.top === 'other' && second}
        {sc.tint.map((x, i) => <View key={`t${i}`} pointerEvents="none" style={[fill, { backgroundColor: x.c, opacity: x.a }]} />)}
        {sc.bars > 0 && <><View style={[s.bar, { top: 0, height: FH * sc.bars }]} /><View style={[s.bar, { bottom: 0, height: FH * sc.bars }]} /></>}
        {marks ?? marksAt(edit, t, lengthOf(clips)).map(({ o, fx }) => (
          <View key={o.id} pointerEvents="none" style={[fill, { opacity: (fx.opacity ?? 1) * (o.opacity / 100) }]}><MarkBox o={o} extra={fx.transform}><MarkBody o={o} /></MarkBox></View>
        ))}
        {children}
      </View>
    </View>
  );
}
const s = StyleSheet.create({ bar: { position: 'absolute', left: 0, right: 0, backgroundColor: '#000' } });
