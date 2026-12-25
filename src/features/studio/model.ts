// The edited post as a timeline. Everything here is counted in OUTPUT time (seconds of the finished video), whatever was cut, moved
// or sped up in the source. No React in this file: the player, the editor, the exporter and the tests all use these functions.
import { nativeThemeFor, filterOf, mergeFx, type NativeTheme } from '../editor/motion';
import { cropOf, cropTransform } from '../editor/crop';
import type { MediaEdit, ObjOverlay, Seg } from '../editor/edit';
import { effectOf, onVideoClock, textAnim, transOf, type Fx } from './fx';

/** All positions and sizes are for a frame of 360 x 640; every screen and the file scale from it. */
export const FW = 360;
export const FH = 640;
export const MIN_CLIP = 0.3;
export const MAX_LEN = 600;
export const TRANS_LEN = 0.5;
const r3 = (v: number) => Math.round(v * 1000) / 1000;

export interface Clip extends Seg { /** Speed. */ sp: number; vol: number; /** Start and end in the finished video. */ a: number; b: number }

/** The clips of a video in playing order. `dur` = length of the source. */
export function clipsOf(e: MediaEdit | undefined | null, dur: number): Clip[] {
  const segs: Seg[] = e?.segments?.length ? e.segments : [{ s: e?.trimStart ?? 0, e: e?.trimEnd || dur }];
  let at = 0;
  return segs.map((g) => {
    const s = Math.max(0, g.s); const end = dur > 0 ? Math.min(g.e, dur) : g.e; const sp = (g.sp ?? 1) * (e?.speed ?? 1) || 1;
    const a = at; at += Math.max(0, end - s) / sp;
    return { ...g, s, e: end, sp, vol: g.vol ?? 1, a, b: at };
  });
}

/** Lengths of the photos of a photo post. */
export function photoLens(e: MediaEdit | undefined | null, n: number): number[] {
  const per = Math.max(0.2, e?.seconds ?? 2);
  return Array.from({ length: Math.max(1, n) }, (_, i) => Math.max(0.2, e?.lens?.[i] ?? per));
}
export function photoClips(e: MediaEdit | undefined | null, n: number): Clip[] {
  let at = 0;
  return photoLens(e, n).map((len, i) => { const a = at; at += len; return { s: 0, e: len, sp: 1, vol: 1, a, b: at, tr: e?.photoTr?.[i] }; });
}
export const lengthOf = (c: Clip[]) => (c.length ? c[c.length - 1].b : 0);
export const clipAt = (c: Clip[], t: number) => { const i = c.findIndex((x) => t < x.b - 1e-6); return i < 0 ? Math.max(0, c.length - 1) : i; };
/** Second of the source for a moment of the finished video, and back. */
export const toSource = (c: Clip[], t: number) => { const i = clipAt(c, t); const x = c[i]; return { i, t: x ? Math.min(x.e, x.s + Math.max(0, t - x.a) * x.sp) : 0 }; };
export const toOutput = (x: Clip, src: number) => x.a + Math.max(0, Math.min(x.e, src) - x.s) / x.sp;

/** Older edits (one text, times in source seconds) in the present form. */
export function upgrade(e: MediaEdit | undefined | null, dur: number): MediaEdit {
  if (!e) return { v: 2 };
  if (e.v === 2) return e;
  const c = clipsOf(e, dur);
  const map = (t: number) => { const x = c.find((g) => t >= g.s - 1e-3 && t <= g.e + 1e-3) ?? c.find((g) => g.s > t); return x ? r3(toOutput(x, Math.max(t, x.s))) : lengthOf(c); };
  const { text, ...rest } = e;
  const overlays = (e.overlays ?? []).map((o) => ({ ...o, start: o.start == null ? undefined : map(o.start), end: o.end == null ? undefined : map(o.end) }));
  if (text?.value) overlays.push({ id: 'text', kind: 'text', content: text.value, color: text.color, bg: text.bg ? 'box' : 'none', x: 50, y: 5 + text.y * 88, size: 22, opacity: 100, rotate: 0, start: undefined, end: undefined });
  return { ...rest, v: 2, overlays, fx: (e.fx ?? []).map((f) => ({ ...f, at: map(f.at) })) };
}

const beatOf = (e: MediaEdit) => (e.beat && e.beat > 0.15 ? e.beat : 0.5);

export interface Shot { /** Photo number; 0 for a video. */ i: number; fx: Fx }
export interface Scene { /** What is drawn, back to front. */ shots: Shot[]; tint: { c: string; a: number }[]; bars: number }

/** Picture part of the finished video at time t (without texts). */
export function sceneAt(e: MediaEdit, clips: Clip[], t: number, photos: boolean): Scene {
  const beat = beatOf(e);
  const i = clipAt(clips, t); const c = clips[i];
  const tints: Scene['tint'] = []; let bars = 0;
  if (!c) return { shots: [], tint: [], bars: 0 };
  const theme: NativeTheme | null = photos ? nativeThemeFor(e.themeId ?? 901) : null;
  const trans = (k: number) => (photos ? transOf(clips[k]?.tr ?? theme?.seq?.[(k + theme.seq.length - 1) % theme.seq.length] ?? theme?.tin) : transOf(clips[k]?.tr));
  const tout = (k: number) => (photos && !clips[k]?.tr && !theme?.seq ? transOf(theme?.tout) : trans(k));
  // Length of the transition at the start of clip k: never more than a good third of its neighbours.
  const tlen = (k: number) => (k > 0 && trans(k) ? Math.min(clips[k].td ?? (photos ? 0.45 : TRANS_LEN), (clips[k].b - clips[k].a) * 0.7, (clips[k - 1].b - clips[k - 1].a) * 0.7) : 0);
  const hold = (k: number, at: number): Fx => (theme?.hold && !clips[k].tr ? theme.hold(Math.max(0, Math.min(1, (at - clips[k].a) / (clips[k].b - clips[k].a))), k, FW, FH) : {});
  const take = (fx: Fx): Fx => { if (fx.overlay) tints.push({ c: String(fx.overlay.backgroundColor), a: Number(fx.overlay.opacity ?? 1) }); return { ...fx, overlay: undefined }; };
  const shots: Shot[] = [];
  const d = tlen(i); const T = trans(i); const u = t - c.a;
  if (photos && T?.both && u < d) {
    const p = u / d;
    shots.push({ i: i - 1, fx: take(mergeFx(T.out(p, FW, FH), hold(i - 1, clips[i - 1].b - 1e-3))) });
    shots.push({ i, fx: take(mergeFx(T.in(p, FW, FH), hold(i, t))) });
  } else {
    let fx = hold(i, t);
    if (T && !(photos && T.both) && u < d / 2) fx = mergeFx(fx, T.in(u / (d / 2), FW, FH));
    else {
      const n = i + 1; const dn = n < clips.length ? tlen(n) : 0; const N = n < clips.length ? tout(n) : undefined;
      if (N && !(photos && trans(n)?.both) && c.b - t < dn / 2) fx = mergeFx(fx, N.out(1 - (c.b - t) / (dn / 2), FW, FH));
    }
    shots.push({ i: photos ? i : 0, fx: take(fx) });
  }
  if (theme?.bars) bars = 0.12;
  for (const f of e.fx ?? []) {
    if (t < f.at || t >= f.at + f.dur) continue;
    const ef = effectOf(f.type);
    let add: Fx & { bars?: number };
    if (ef) add = ef.run(onVideoClock(f.type) ? t : t - f.at, f.dur, beat, FW, FH);
    else { const L = transOf(f.type); const p = (t - f.at) / f.dur; add = L ? (p < 0.5 ? L.out(p * 2, FW, FH) : L.in((p - 0.5) * 2, FW, FH)) : {}; }
    if (add.bars) bars = Math.max(bars, add.bars);
    const s = take(add);
    shots.forEach((x) => { x.fx = mergeFx(s, x.fx); });
  }
  return { shots, tint: tints.filter((x) => x.a > 0.004), bars };
}

export interface Mark { o: ObjOverlay; fx: Fx }
/** Texts, stickers and pictures on top at time t. */
export function marksAt(e: MediaEdit, t: number, total: number): Mark[] {
  return (e.overlays ?? []).filter((o) => t >= (o.start ?? 0) - 1e-3 && t < (o.end ?? Infinity) + 1e-3)
    .map((o) => ({ o, fx: textAnim(o.anim, o.anim === 'pulse' ? t : t - (o.start ?? 0), Math.max(0.3, Math.min(o.end ?? total, total) - (o.start ?? 0)), beatOf(e)) }));
}

/** Crop, turn and flip of the picture itself, in frame units. */
export function placeOf(e: MediaEdit): object[] {
  return [...cropTransform(cropOf(e), FW, FH), ...(e.rotate ? [{ rotate: `${e.rotate}deg` }] : []), ...(e.flipH ? [{ scaleX: -1 }] : []), ...(e.flipV ? [{ scaleY: -1 }] : [])];
}
/** Turned by a quarter: the picture is laid out in a lying frame first, so after the turn it fills the standing one. */
export const boxOf = (e: MediaEdit): [number, number] => ((e.rotate ?? 0) % 180 ? [FH, FW] : [FW, FH]);

export interface LookSpec { b: number; c: number; s: number; tint: [number, number, number, number]; vignette: number }
/** Filter + own adjustments as numbers for the preview, the file and the web export. */
export function lookOf(e: MediaEdit): LookSpec {
  const f = filterOf(e.filter);
  const rgb = (h: string) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16) / 255);
  let t: [number, number, number, number] = [0, 0, 0, 0];
  const over = (h: string, a: number) => { const c = rgb(h); const A = a + t[3] * (1 - a); t = [0, 1, 2].map((k) => (c[k] * a + t[k] * t[3] * (1 - a)) / A).concat(A) as typeof t; };
  if (f?.glow) over('#FFF4EC', f.glow * 0.3);
  if (f?.tint) over(f.tint, f.tintA ?? 0.15);
  return { b: r3((f?.b ?? 1) * (e.brightness ?? 1)), c: r3((f?.c ?? 1) * (e.contrast ?? 1)), s: r3((f?.s ?? 1) * (e.saturation ?? 1)), tint: t.map(r3) as typeof t, vignette: f?.vignette ?? 0 };
}
export const plainLook = (l: LookSpec) => l.b === 1 && l.c === 1 && l.s === 1 && !l.tint[3] && !l.vignette;

// ---- duet ----
export interface Box { x: number; y: number; w: number; h: number; r: number }
export type DuetMode = 'pip' | 'side' | 'stack' | 'react';
export const DUET_MODES: { id: DuetMode; name: string }[] = [{ id: 'side', name: 'Side' }, { id: 'stack', name: 'Top' }, { id: 'pip', name: 'Window' }, { id: 'react', name: 'React' }];
/** Where I and the other video are, in frame units (centre of the box). `aspect` = width/height of the other video. */
export function duetBoxes(d: NonNullable<MediaEdit['duet']>, aspect = 9 / 16): { me: Box; other: Box; top: 'me' | 'other' } {
  const full = { x: 0, y: 0, w: FW, h: FH, r: 0 };
  if (d.mode === 'side') return { me: { x: -FW / 4, y: 0, w: FW / 2, h: FW / 2 / 0.5625, r: 0 }, other: { x: FW / 4, y: 0, w: FW / 2, h: FW / 2 / 0.5625, r: 0 }, top: 'other' };
  if (d.mode === 'stack') return { me: { x: 0, y: FH / 4, w: FW, h: FH / 2, r: 0 }, other: { x: 0, y: -FH / 4, w: FW, h: FH / 2, r: 0 }, top: 'other' };
  const w = d.scale * FW; const small = (a: number) => ({ w, h: w / a, x: d.x * FW + w / 2 - FW / 2, y: d.y * FH + w / a / 2 - FH / 2, r: 14 });
  if (d.mode === 'react') return { me: small(9 / 16), other: full, top: 'me' };
  return { me: full, other: small(aspect), top: 'other' };
}

// ---- editing ----
export const bare = (c: Clip): Seg => ({ s: r3(c.s), e: r3(c.e), ...(c.sp !== 1 ? { sp: c.sp } : {}), ...(c.vol !== 1 ? { vol: c.vol } : {}), ...(c.tr ? { tr: c.tr } : {}), ...(c.td ? { td: c.td } : {}) });
/** Writes clips back. The overall speed is folded into the clips, so nothing is applied twice. */
export const withClips = (list: Seg[]): Partial<MediaEdit> => ({ segments: list, trimStart: undefined, trimEnd: undefined, speed: undefined });
/** Texts and effects follow the picture they were put on when a clip before them gets longer, shorter or is removed. */
export function shift(e: MediaEdit, from: number, by: number, total: number): Pick<MediaEdit, 'overlays' | 'fx'> {
  const mv = (t: number) => r3(Math.max(0, t >= from - 1e-3 ? Math.max(by < 0 ? from + by : from, t + by) : t));
  return {
    overlays: e.overlays?.map((o) => ({ ...o, start: o.start == null ? undefined : Math.min(mv(o.start), Math.max(0, total - 0.3)), end: o.end == null ? undefined : Math.min(Math.max(mv(o.end), mv(o.start ?? 0) + 0.3), total) })),
    fx: e.fx?.map((f) => ({ ...f, at: Math.min(mv(f.at), Math.max(0, total - 0.2)) })),
  };
}
export function splitAt(clips: Clip[], t: number): Seg[] | null {
  const i = clipAt(clips, t); const c = clips[i]; const at = c.s + (t - c.a) * c.sp;
  if (t - c.a < MIN_CLIP || c.b - t < MIN_CLIP) return null;
  const { tr: _t, td: _d, ...second } = bare(c);
  return [...clips.slice(0, i).map(bare), { ...bare(c), e: r3(at) }, { ...second, s: r3(at) }, ...clips.slice(i + 1).map(bare)];
}
/** Is there anything that the plain source file does not already show? */
export function isEdited(e: MediaEdit | undefined | null): boolean {
  if (!e) return false;
  return !!(e.segments?.length || e.trimStart || e.trimEnd || (e.speed && e.speed !== 1) || e.fx?.length || e.overlays?.length || e.text?.value || e.duet || e.soundUrl || e.muted
    || (e.volume != null && e.volume !== 1) || e.cropRect || e.crop || e.rotate || e.flipH || e.flipV || e.fit === 'fit' || !plainLook(lookOf(e)));
}
