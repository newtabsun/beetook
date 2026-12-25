// Ready-made edits for people who do not want to edit: one tap sets colours, cuts, transitions, speed and effects, all on the beat.
import { uid, type MediaEdit, type Seg, type VideoFx } from '../editor/edit';
import { nativeThemeFor } from '../editor/motion';
import { bare, clipsOf, lengthOf, type Clip } from './model';

export interface Template { id: string; name: string; desc: string; look: string;
  /** New cut every n beats. */ cut?: number; trs?: string[]; td?: number; /** Speed of one cut after the other. */ speeds?: number[];
  /** Effects one after the other, each n beats long; '' = a pause. */ cycle?: string[]; beats?: number;
  /** Effects over the whole video. */ all?: string[]; fade?: boolean }
export const TEMPLATES: Template[] = [
  { id: 'beatcut', name: 'Beat Cut', desc: 'Cuts on the beat with zoom hits', look: 'vivid', cut: 4, trs: ['zoomPunch', 'whip', 'flash'], td: 0.36, all: ['e:beatZoom'] },
  { id: 'cinematic', name: 'Cinematic', desc: 'Film look, wide bars, slow zoom', look: 'cinema', cut: 12, trs: ['dip'], cycle: ['e:zoomIn', 'e:zoomOut'], beats: 12, all: ['e:bars'], fade: true },
  { id: 'hype', name: 'Hype', desc: 'Shake, flash and fast changes', look: 'vivid', cut: 4, trs: ['whip', 'zoomPunch', 'spin', 'flash'], td: 0.32, cycle: ['e:bassShake', 'e:beatFlash', 'e:beatZoom', 'e:tilt'], beats: 4 },
  { id: 'velocity', name: 'Velocity', desc: 'Fast and slow in turn', look: 'clear', cut: 2, speeds: [2, 0.6], trs: [], cycle: ['', 'e:zoomIn'], beats: 2 },
  { id: 'dream', name: 'Soft Dream', desc: 'Bright, calm and warm', look: 'glow', cut: 12, trs: ['leak'], td: 0.8, cycle: ['e:zoomIn', 'e:zoomOut'], beats: 8, all: ['e:leak'], fade: true },
  { id: 'party', name: 'Night Party', desc: 'Colours moving with the music', look: 'velvet', cut: 8, trs: ['flash', 'spin'], cycle: ['e:disco', 'e:disco', 'e:strobe', 'e:bounce'], beats: 4 },
  { id: 'retro', name: 'Retro Film', desc: 'Old film with a light flicker', look: 'honey', cut: 12, trs: ['leak'], all: ['e:film', 'e:handheld'], fade: true },
  { id: 'glitch', name: 'Glitch Wave', desc: 'Short digital breaks', look: 'cinema', cut: 8, trs: ['glitch'], cycle: ['', 'e:glitch', '', 'e:mirror'], beats: 2, all: ['e:beatZoom'] },
  { id: 'travel', name: 'Travel', desc: 'Whips between places, handheld', look: 'bright', cut: 8, trs: ['whip', 'swipe'], all: ['e:handheld'], fade: true },
  { id: 'heart', name: 'Love Story', desc: 'Heartbeat zoom in soft pink', look: 'rosy', cut: 16, trs: ['dip', 'leak'], all: ['e:heart'], fade: true },
  { id: 'dance', name: 'Dance', desc: 'Bounce and tilt on every beat', look: 'clear', cut: 8, trs: ['zoomPunch'], cycle: ['e:bounce', 'e:tilt', 'e:beatZoom', 'e:mirror'], beats: 8 },
  { id: 'mono', name: 'Mono Drama', desc: 'Black and white, slow and strong', look: 'lux', cut: 12, trs: ['dip'], cycle: ['e:zoomIn'], beats: 12, fade: true },
];
export const templateOf = (id?: string) => TEMPLATES.find((t) => t.id === id);
const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** Clips without the cuts, speeds and transitions a template made. */
export function joined(clips: Clip[], own: boolean): Seg[] {
  const out: Seg[] = [];
  for (const c of clips) {
    const last = out[out.length - 1]; const b = bare(c);
    if (own) { delete b.tr; delete b.td; delete b.sp; }
    if (own && last && Math.abs(last.e - b.s) < 0.02 && (last.vol ?? 1) === (b.vol ?? 1)) last.e = b.e; else out.push(b);
  }
  return out;
}
/** Applies a template; null takes it off again. The person's own texts, sound and cuts stay. */
export function applyTemplate(edit: MediaEdit, dur: number, t: Template | null): Partial<MediaEdit> {
  const beat = edit.beat && edit.beat > 0.15 ? edit.beat : 0.5;
  // Slow songs and very fast ones: count in steps of about half a second.
  const step = beat < 0.38 ? beat * 2 : beat;
  const base = joined(clipsOf(edit, dur), !!edit.template);
  const none = { template: undefined, filter: 'none', fx: [], segments: base, trimStart: undefined, trimEnd: undefined, speed: undefined };
  if (!t) return none;
  const segs: Seg[] = []; let k = 0;
  const want = (t.cut ?? 1e6) * step; const long = base.reduce((n, g) => n + (g.e - g.s) / (g.sp ?? 1), 0);
  const every = Math.max(want, step * Math.ceil(long / 60 / step)); // never more than about 60 cuts
  let left = every; let at = 0;
  for (const g of base) {
    let s = g.s; let first = true;
    while (g.e - s > 0.02) {
      const sp = t.speeds ? t.speeds[k % t.speeds.length] : g.sp ?? 1;
      let len = Math.min(left, (g.e - s) / sp);
      if (g.e - s - len * sp < 0.8) len = (g.e - s) / sp; // no tiny rest
      const cut = at > 0 && (first || left === every);
      segs.push({ s: r3(s), e: r3(Math.min(g.e, s + len * sp)), ...(sp !== 1 ? { sp } : {}), ...(g.vol != null && g.vol !== 1 ? { vol: g.vol } : {}), ...(cut && t.trs?.length ? { tr: t.trs[(k + t.trs.length - 1) % t.trs.length], ...(t.td ? { td: t.td } : {}) } : {}) });
      s += len * sp; at += len; left -= len; first = false;
      if (left < 0.02) { left = every; k++; }
    }
  }
  const total = lengthOf(clipsOf({ v: 2, segments: segs }, dur));
  const fx: VideoFx[] = [];
  const add = (type: string, a: number, d: number) => { if (type && d > 0.15) fx.push({ id: uid('fx'), type, at: r3(a), dur: r3(d) }); };
  for (const type of t.all ?? []) add(type, 0, total);
  if (t.cycle) { const len = (t.beats ?? 4) * step; for (let i = 0; i * len < total - 0.1 && i < 120; i++) add(t.cycle[i % t.cycle.length], i * len, Math.min(len, total - i * len)); }
  if (t.fade && total > 2) { add('e:fadeIn', 0, 0.6); add('e:fadeOut', total - 0.8, 0.8); }
  return { ...none, template: t.id, filter: t.look, segments: segs, fx };
}

/** Photo theme: how long every photo stays follows the theme's rhythm. */
export function themeLens(id: number, n: number, beat = 0.5): number[] | undefined {
  const t = nativeThemeFor(id); if (!t.pace) return undefined;
  const step = beat < 0.38 ? beat * 2 : beat;
  const mean = (t.pace.reduce((a, b) => a + b, 0) / t.pace.length) * step;
  const k = mean < 0.9 ? Math.ceil(0.9 / mean) : 1; // people need about a second to see a photo
  return Array.from({ length: n }, (_, i) => r3(t.pace![i % t.pace!.length] * step * k));
}
export function applyTheme(edit: MediaEdit, id: number, n: number): Partial<MediaEdit> {
  const t = nativeThemeFor(id); const lens = themeLens(id, n, edit.beat);
  return { themeId: id, photoTr: undefined, lens, filter: t.look ?? 'none', ...(lens ? {} : { seconds: edit.seconds ?? 2 }) };
}
