// Drawing list for the exporters (Android: StudioEffect.kt, web: webRender.ts), made with the same functions as the preview.
import type { MediaEdit } from '../editor/edit';
import { boxOf, duetBoxes, FH, FW, marksAt, placeOf, sceneAt, type Box, type Clip } from './model';
import type { Fx } from './fx';

export const STRIDE = 17;
export const FPS = 30;
type M = number[]; // 4x4, row by row
const I = (): M => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const mul = (a: M, b: M): M => { const o = new Array<number>(16).fill(0); for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) for (let k = 0; k < 4; k++) o[r * 4 + c] += a[r * 4 + k] * b[k * 4 + c]; return o; };
const rad = (v: unknown) => (typeof v === 'string' ? (v.endsWith('rad') ? parseFloat(v) : (parseFloat(v) * Math.PI) / 180) : Number(v));

/** React Native transform list → matrix. Same order and signs as the views use. */
export function matrixOf(list: object[] | undefined): M {
  let m = I();
  for (const t of list ?? []) for (const [k, v] of Object.entries(t)) {
    const n = I(); const x = Number(v);
    if (k === 'translateX') n[3] = x; else if (k === 'translateY') n[7] = x;
    else if (k === 'scale') { n[0] = x; n[5] = x; } else if (k === 'scaleX') n[0] = x; else if (k === 'scaleY') n[5] = x;
    else if (k === 'rotate') { const a = rad(v); n[0] = Math.cos(a); n[1] = -Math.sin(a); n[4] = Math.sin(a); n[5] = Math.cos(a); }
    else if (k === 'rotateY') { const a = rad(v); n[0] = Math.cos(a); n[2] = Math.sin(a); n[8] = -Math.sin(a); n[10] = Math.cos(a); }
    else if (k === 'skewX') n[1] = Math.tan(rad(v));
    else if (k === 'perspective') n[14] = -1 / x;
    m = mul(m, n);
  }
  return m;
}
/** What the flat picture (z = 0) becomes: 3x3, row by row. */
const flat = (m: M) => [m[0], m[1], m[3], m[4], m[5], m[7], m[12], m[13], m[15]];
const blurOf = (fx: Fx) => { const b = /blur\(([\d.]+)px\)/g; let s = 0; for (let r = b.exec(fx.filter ?? ''); r; r = b.exec(fx.filter ?? '')) s += Number(r[1]); return s; };
const hex = (c: string) => { const h = c.length === 4 ? c.slice(1).split('').map((x) => x + x).join('') : c.slice(1, 7); return [0, 2, 4].map((k) => parseInt(h.slice(k, k + 2), 16) / 255); };

export type Layer = number[];
const layer = (kind: number, tex: number, opacity: number, blur: number, h: number[], extra = 0, w = FW, hh = FH, r = 0): Layer => [kind, tex, opacity, blur, ...h, extra, w, hh, r];
const ID = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const at = (b: Box) => ({ translateX: b.x, translateY: b.y });

export interface BakeInput { edit: MediaEdit; clips: Clip[]; photos: boolean; /** First bitmap that is a text/sticker picture. */ marks0: number; /** Picture number of an overlay. */ markIds: string[]; /** Width/height of picture overlays; these are drawn as they are, not as a photo of the whole frame. */ ratio?: Record<string, number>; otherAspect?: number }

/** Layers of the finished picture at time t, back to front. */
export function layersAt(b: BakeInput, t: number, total: number): Layer[] {
  const { edit, clips, photos } = b;
  const out: Layer[] = [];
  const sc = sceneAt(edit, clips, t, photos);
  const place = placeOf(edit);
  const fit = edit.fit === 'fit';
  const duet = edit.duet && !photos ? duetBoxes(edit.duet, b.otherAspect) : null;
  const other = () => { if (duet) { const x = duet.other; out.push(layer(0, -2, 1, 0, flat(matrixOf([{ translateX: x.x }, { translateY: x.y }])), 0, x.w, x.h, x.r)); } };
  if (fit && !duet) out.push(layer(5, photos ? sc.shots[sc.shots.length - 1]?.i ?? 0 : -1, 1, 0, ID, 0.35));
  if (duet?.top === 'me') other();
  for (const s of sc.shots) {
    const box = duet?.me;
    // Inside a duet the effects play within my own box.
    const m = box ? matrixOf([{ translateX: at(box).translateX }, { translateY: at(box).translateY }, ...((s.fx.transform ?? []) as object[]).filter((x) => !('translateX' in x) && !('translateY' in x)), ...place.filter((x) => 'scaleX' in x || 'scaleY' in x)])
      : matrixOf([...((s.fx.transform ?? []) as object[]), ...place]);
    out.push(layer(fit && !duet ? 1 : 0, photos ? s.i : -1, s.fx.opacity ?? 1, blurOf(s.fx), flat(m), 0, box?.w ?? boxOf(edit)[0], box?.h ?? boxOf(edit)[1], box?.r ?? 0));
  }
  if (duet?.top === 'other') other();
  for (const x of sc.tint) { const c = hex(x.c); out.push(layer(3, 0, x.a, 0, [...c, 0, 0, 0, 0, 0, 1])); }
  if (sc.bars > 0) out.push(layer(4, 0, 1, 0, ID, sc.bars));
  for (const { o, fx } of marksAt(edit, t, total)) {
    const k = b.markIds.indexOf(o.id);
    if (k < 0) continue;
    const cx = (o.x / 100 - 0.5) * FW; const cy = (o.y / 100 - 0.5) * FH; const a = (fx.opacity ?? 1) * (o.opacity / 100);
    const r = b.ratio?.[o.id];
    if (r) {
      const side = (FW * o.size) / 100;
      out.push(layer(2, b.marks0 + k, a, 0, flat(matrixOf([{ translateX: cx }, { translateY: cy }, ...((fx.transform ?? []) as object[]), { rotate: `${o.rotate}deg` }])), 0, r >= 1 ? side : side * r, r >= 1 ? side / r : side));
    } else out.push(layer(2, b.marks0 + k, a, 0, flat(matrixOf([{ translateX: cx }, { translateY: cy }, ...((fx.transform ?? []) as object[]), { translateX: -cx }, { translateY: -cy }]))));
  }
  return out;
}

/** The whole video as one block of numbers (see DrawList in StudioEffect.kt). */
export function framesOf(b: BakeInput, total: number, fps = FPS): Float32Array {
  const n = Math.max(1, Math.ceil(total * fps) + 1);
  const all: number[] = [];
  for (let i = 0; i < n; i++) { const l = layersAt(b, Math.min(i / fps, total - 1e-4), total); all.push(l.length); for (const x of l) all.push(...x); }
  return Float32Array.from(all);
}
export function base64Of(f: Float32Array): string {
  const u = new Uint8Array(f.buffer); let s = '';
  for (let i = 0; i < u.length; i += 0x6000) s += String.fromCharCode(...u.subarray(i, i + 0x6000));
  return btoa(s);
}
