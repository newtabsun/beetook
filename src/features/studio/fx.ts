// Everything that moves: transitions between two shots, effects over a stretch of time, text animations.
// Pure functions of time that answer React Native transforms. The preview draws them with Views; bake.ts turns the same answers
// into the drawing list of the exported file. So whatever is added here looks the same in the editor, the feed and the download.
import { mergeFx, TRANSITIONS as BASE, transitionOf as baseOf, type Fx, type Transition } from '../editor/motion';

export type { Fx };
/** `both`: old and new shot are on screen together (photos). Videos have one player, so there the old one leaves, then the new one enters. */
export interface Trans extends Transition { both?: boolean }

const eo = (p: number) => 1 - Math.pow(1 - p, 3);
const ei = (p: number) => p * p * p;
const io = (p: number) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const tint = (c: string, a: number) => ({ backgroundColor: c, opacity: clamp(a) });

const NEW: Trans[] = [
  { id: 'fadeX', name: 'Crossfade', both: true, in: (p) => ({ opacity: p }), out: () => ({}) },
  { id: 'push', name: 'Push', both: true, in: (p, W) => ({ transform: [{ translateX: W * (1 - io(p)) }] }), out: (p, W) => ({ transform: [{ translateX: -W * io(p) }] }) },
  { id: 'pushUp', name: 'Push Up', both: true, in: (p, _W, H) => ({ transform: [{ translateY: H * (1 - io(p)) }] }), out: (p, _W, H) => ({ transform: [{ translateY: -H * io(p) }] }) },
  { id: 'cover', name: 'Slide Over', both: true, in: (p, W) => ({ transform: [{ translateX: W * (1 - eo(p)) }] }), out: (p) => ({ transform: [{ scale: 1 - 0.12 * eo(p) }], opacity: 1 - 0.5 * p }) },
  { id: 'through', name: 'Zoom Through', both: true, in: (p) => ({ transform: [{ scale: 0.55 + 0.45 * eo(p) }], opacity: clamp(p * 1.8) }), out: (p) => ({ transform: [{ scale: 1 + 1.4 * ei(p) }], opacity: 1 - ei(p) }) },
  { id: 'melt', name: 'Blur Melt', both: true, in: (p) => ({ opacity: p, filter: `blur(${(12 * (1 - p)).toFixed(1)}px)` }), out: (p) => ({ filter: `blur(${(12 * p).toFixed(1)}px)`, transform: [{ scale: 1 + 0.06 * p }] }) },
  { id: 'cube', name: 'Cube', both: true, in: (p, W) => ({ transform: [{ perspective: 1000 }, { translateX: W * (1 - io(p)) }, { rotateY: `${60 * (1 - io(p))}deg` }] }), out: (p, W) => ({ transform: [{ perspective: 1000 }, { translateX: -W * io(p) }, { rotateY: `${-60 * io(p)}deg` }] }) },
  { id: 'swing', name: 'Page Swing', both: true, in: (p, W) => ({ transform: [{ translateX: W * (1 - eo(p)) }, { rotate: `${18 * (1 - eo(p))}deg` }] }), out: (p, W) => ({ transform: [{ translateX: -W * 0.3 * p }, { rotate: `${-6 * p}deg` }], opacity: 1 - 0.6 * p }) },
];
export const TRANSITIONS: Trans[] = [...NEW, ...BASE];
export const transOf = (id?: string): Trans | undefined => (id ? TRANSITIONS.find((t) => t.id === id) ?? baseOf(id) : undefined);

/** t = seconds since the effect began, len = its length, beat = seconds between two beats of the music. */
type Run = (t: number, len: number, beat: number, W: number, H: number) => Fx & { bars?: number };
export interface Effect { id: string; name: string; icon: string; run: Run }
/** These hit on the beat of the music, so their clock is the video's clock, not the moment they were put in. */
const ON_BEAT = new Set(['beatZoom', 'beatFlash', 'bassShake', 'heart', 'disco', 'strobe', 'tilt', 'mirror', 'bounce', 'blurBeat'].map((x) => `e:${x}`));
export const onVideoClock = (id: string) => ON_BEAT.has(id);
const hit = (t: number, beat: number, k = 7) => Math.exp(-((t % beat) / beat) * k);
const nth = (t: number, beat: number) => Math.floor(t / beat + 1e-6);
const COLORS = ['#FF2D55', '#00E5FF', '#B6FF3B', '#FFB020', '#B388FF'];

export const EFFECTS: Effect[] = [
  { id: 'e:beatZoom', name: 'Beat Zoom', icon: 'zap', run: (t, _l, b) => ({ transform: [{ scale: 1 + 0.13 * hit(t, b) }] }) },
  { id: 'e:beatFlash', name: 'Beat Flash', icon: 'flash', run: (t, _l, b) => ({ overlay: tint('#fff', 0.55 * hit(t, b, 9)) }) },
  { id: 'e:bassShake', name: 'Bass Shake', icon: 'zap', run: (t, _l, b) => { const k = hit(t, b, 6); return { transform: [{ scale: 1.06 }, { translateX: Math.sin(t * 75) * 9 * k }, { translateY: Math.cos(t * 63) * 7 * k }] }; } },
  { id: 'e:heart', name: 'Heartbeat', icon: 'heart', run: (t, _l, b) => { const q = (t % (b * 2)) / (b * 2); return { transform: [{ scale: 1 + 0.09 * Math.exp(-q * 14) + (q > 0.22 ? 0.06 * Math.exp(-(q - 0.22) * 14) : 0) }] }; } },
  { id: 'e:disco', name: 'Disco', icon: 'sparkles', run: (t, _l, b) => ({ overlay: tint(COLORS[nth(t, b) % COLORS.length], 0.16 + 0.16 * hit(t, b)), transform: [{ scale: 1 + 0.05 * hit(t, b) }] }) },
  { id: 'e:strobe', name: 'Strobe', icon: 'flash', run: (t, _l, b) => ({ overlay: tint('#000', (t % (b / 2)) / (b / 2) > 0.62 ? 0.8 : 0) }) },
  { id: 'e:glitch', name: 'Glitch', icon: 'wand', run: (t) => { const k = Math.floor(t * 14); const on = (k * 7) % 5 < 2; return on ? { transform: [{ translateX: ((k * 13) % 17) - 8 }, { skewX: `${((k * 5) % 9) - 4}deg` }, { scale: 1.04 }], overlay: tint(k % 2 ? '#00F0FF' : '#FF0080', 0.14) } : {}; } },
  { id: 'e:tilt', name: 'Beat Tilt', icon: 'rotateR', run: (t, _l, b) => ({ transform: [{ scale: 1.12 }, { rotate: `${(nth(t, b) % 2 ? 3 : -3) * (0.35 + 0.65 * hit(t, b, 4))}deg` }] }) },
  { id: 'e:mirror', name: 'Mirror Beat', icon: 'columns', run: (t, _l, b) => ({ transform: [{ scaleX: nth(t, b) % 2 ? -1 : 1 }] }) },
  { id: 'e:bounce', name: 'Bounce', icon: 'zap', run: (t, _l, b, _W, H) => ({ transform: [{ scale: 1.08 }, { translateY: -H * 0.028 * Math.abs(Math.sin((t / b) * Math.PI)) }] }) },
  { id: 'e:blurBeat', name: 'Blur Beat', icon: 'wand', run: (t, _l, b) => ({ filter: `blur(${(9 * hit(t, b, 8)).toFixed(1)}px)`, transform: [{ scale: 1 + 0.05 * hit(t, b) }] }) },
  { id: 'e:zoomIn', name: 'Slow Zoom In', icon: 'plus', run: (t, l) => ({ transform: [{ scale: 1 + 0.22 * clamp(t / l) }] }) },
  { id: 'e:zoomOut', name: 'Slow Zoom Out', icon: 'minus', run: (t, l) => ({ transform: [{ scale: 1.22 - 0.22 * clamp(t / l) }] }) },
  { id: 'e:handheld', name: 'Handheld', icon: 'camera', run: (t) => ({ transform: [{ scale: 1.07 }, { translateX: 5 * Math.sin(t * 1.7) + 2 * Math.sin(t * 4.1) }, { translateY: 5 * Math.cos(t * 1.3) + 2 * Math.sin(t * 3.7) }, { rotate: `${(0.7 * Math.sin(t * 1.1)).toFixed(3)}deg` }] }) },
  { id: 'e:film', name: 'Old Film', icon: 'film', run: (t) => { const k = Math.floor(t * 12); return { overlay: tint('#C98A3A', 0.13 + 0.05 * ((k * 7) % 5) / 5), transform: [{ scale: 1.03 }, { translateY: ((k * 11) % 5) * 0.4 }] }; } },
  { id: 'e:leak', name: 'Light Leak', icon: 'sun', run: (t) => ({ overlay: tint('#FF9A3C', 0.10 + 0.14 * (0.5 + 0.5 * Math.sin(t * 1.9))) }) },
  { id: 'e:bars', name: 'Cinema Bars', icon: 'film', run: (t, l) => ({ bars: 0.11 * eo(clamp(Math.min(t, l - t) / 0.4)) }) },
  { id: 'e:fadeIn', name: 'Fade From Black', icon: 'moon', run: (t, l) => ({ overlay: tint('#000', 1 - clamp(t / l)) }) },
  { id: 'e:fadeOut', name: 'Fade To Black', icon: 'moon', run: (t, l) => ({ overlay: tint('#000', clamp(t / l)) }) },
];
export const effectOf = (id: string) => EFFECTS.find((e) => e.id === id);

export const TEXT_ANIMS = [['none', 'None'], ['fade', 'Fade'], ['pop', 'Pop'], ['rise', 'Rise'], ['slide', 'Slide'], ['drop', 'Drop'], ['spin', 'Spin'], ['pulse', 'Pulse'], ['wiggle', 'Wiggle']] as const;
/** How a text or sticker comes, stays and goes. t = seconds since it appeared, len = how long it stays. */
export function textAnim(id: string | undefined, t: number, len: number, beat: number): Fx {
  if (!id || id === 'none') return {};
  if (id === 'pulse') return { transform: [{ scale: 1 + 0.14 * hit(t, beat) }] };
  if (id === 'wiggle') return { transform: [{ rotate: `${(5 * Math.sin(t * 9)).toFixed(2)}deg` }] };
  const d = Math.min(0.35, len / 3);
  const p = clamp(t / d); const q = clamp((len - t) / Math.min(0.25, len / 3));
  const back = 1 + 2.7 * Math.pow(p - 1, 3) + 1.7 * Math.pow(p - 1, 2);
  const come: Record<string, Fx> = {
    fade: { opacity: p }, pop: { opacity: clamp(p * 3), transform: [{ scale: Math.max(0.01, back) }] }, rise: { opacity: p, transform: [{ translateY: 46 * (1 - eo(p)) }] },
    slide: { opacity: clamp(p * 2), transform: [{ translateX: -160 * (1 - eo(p)) }] }, drop: { opacity: clamp(p * 3), transform: [{ translateY: -120 * (1 - back) }] },
    spin: { opacity: p, transform: [{ rotate: `${(-180 * (1 - eo(p))).toFixed(2)}deg` }, { scale: Math.max(0.01, eo(p)) }] },
  };
  return mergeFx(come[id] ?? {}, { opacity: q });
}
