// Android-first motion & color engine (pure RN views, no Skia):
// - TRANSITIONS: how ONE photo/video enters and exits (in/out pair).
// - NATIVE_THEMES: a full multi-photo edit (transition pair + beat-synced hold motion + look); 1 theme = 1 edited video.
// - FILTERS: color grades = RN `filter` (Android 12+ via RenderEffect) + tint/vignette layer (works on every device and over cameras).
import type { ViewStyle } from 'react-native';

export interface Fx { transform?: object[]; opacity?: number; filter?: string; overlay?: ViewStyle }
type Fn = (p: number, W: number, H: number) => Fx;
export interface Transition { id: string; name: string; in: Fn; out: Fn }

const eo = (p: number) => 1 - Math.pow(1 - p, 3);
const ei = (p: number) => p * p * p;
const bounce = (p: number) => {
  const n = 7.5625, d = 2.75;
  if (p < 1 / d) return n * p * p;
  if (p < 2 / d) return n * (p -= 1.5 / d) * p + 0.75;
  if (p < 2.5 / d) return n * (p -= 2.25 / d) * p + 0.9375;
  return n * (p -= 2.625 / d) * p + 0.984375;
};
const tint = (c: string, a: number): ViewStyle => ({ backgroundColor: c, opacity: Math.max(0, Math.min(1, a)) });

export const TRANSITIONS: Transition[] = [
  { id: 'zoomPunch', name: 'Zoom Punch', in: (p) => ({ transform: [{ scale: 1.6 - 0.6 * eo(p) }] }), out: (p) => ({ transform: [{ scale: 1 + 0.9 * ei(p) }], opacity: 1 - ei(p) }) },
  { id: 'pullBack', name: 'Pull Back', in: (p) => ({ transform: [{ scale: 0.55 + 0.45 * eo(p) }], opacity: eo(p) }), out: (p) => ({ transform: [{ scale: 1 - 0.45 * ei(p) }], opacity: 1 - p }) },
  { id: 'whip', name: 'Whip Pan', in: (p, W) => ({ transform: [{ translateX: W * (1 - eo(p)) }], overlay: tint('#fff', 0.25 * (1 - p)) }), out: (p, W) => ({ transform: [{ translateX: -W * ei(p) }], overlay: tint('#fff', 0.25 * p) }) },
  { id: 'swipe', name: 'Swipe Up', in: (p, _W, H) => ({ transform: [{ translateY: H * (1 - eo(p)) }] }), out: (p, _W, H) => ({ transform: [{ translateY: -H * ei(p) }] }) },
  { id: 'drop', name: 'Drop Bounce', in: (p, _W, H) => ({ transform: [{ translateY: -H * (1 - bounce(p)) }] }), out: (p, _W, H) => ({ transform: [{ translateY: H * ei(p) }] }) },
  { id: 'flash', name: 'Flash Cut', in: (p) => ({ overlay: tint('#fff', 1 - eo(p)) }), out: (p) => ({ overlay: tint('#fff', ei(p)) }) },
  { id: 'dip', name: 'Dip to Black', in: (p) => ({ overlay: tint('#000', 1 - p) }), out: (p) => ({ overlay: tint('#000', p) }) },
  { id: 'leak', name: 'Light Leak', in: (p) => ({ overlay: tint('#FF9A3C', 0.85 * (1 - p)) }), out: (p) => ({ overlay: tint('#FF5E3A', 0.85 * p) }) },
  { id: 'spin', name: 'Spin', in: (p) => ({ transform: [{ rotate: `${-200 * (1 - eo(p))}deg` }, { scale: 0.3 + 0.7 * eo(p) }] }), out: (p) => ({ transform: [{ rotate: `${200 * ei(p)}deg` }, { scale: 1 - 0.7 * ei(p) }] }) },
  { id: 'flip', name: '3D Flip', in: (p) => ({ transform: [{ perspective: 900 }, { rotateY: `${90 * (1 - eo(p))}deg` }] }), out: (p) => ({ transform: [{ perspective: 900 }, { rotateY: `${-90 * ei(p)}deg` }] }) },
  { id: 'stretch', name: 'Rubber Stretch', in: (p) => ({ transform: [{ scaleX: 2.2 - 1.2 * bounce(p) }, { scaleY: 0.3 + 0.7 * bounce(p) }] }), out: (p) => ({ transform: [{ scaleX: 1 - 0.8 * ei(p) }, { scaleY: 1 + 1.2 * ei(p) }] }) },
  { id: 'tilt', name: 'Tilt Swing', in: (p, W) => ({ transform: [{ translateX: -W * 0.6 * (1 - eo(p)) }, { rotate: `${-28 * (1 - eo(p))}deg` }] }), out: (p, W) => ({ transform: [{ translateX: W * 0.6 * ei(p) }, { rotate: `${28 * ei(p)}deg` }] }) },
  { id: 'shake', name: 'Shake', in: (p) => ({ transform: [{ translateX: Math.sin(p * 55) * 26 * (1 - p) }, { translateY: Math.cos(p * 47) * 16 * (1 - p) }] }), out: (p) => ({ transform: [{ translateX: Math.sin(p * 55) * 26 * p }, { translateY: Math.cos(p * 47) * 16 * p }] }) },
  { id: 'glitch', name: 'Glitch', in: (p) => ({ transform: [{ translateX: (Math.floor(p * 12) % 2 ? 1 : -1) * 22 * (1 - p) }, { skewX: `${(Math.floor(p * 9) % 2 ? 8 : -8) * (1 - p)}deg` }], overlay: tint('#FF0080', 0.35 * (1 - p) * (Math.floor(p * 10) % 2)) }), out: (p) => ({ transform: [{ translateX: (Math.floor(p * 12) % 2 ? 1 : -1) * 22 * p }], overlay: tint('#00F0FF', 0.35 * p * (Math.floor(p * 10) % 2)) }) },
  { id: 'stutter', name: 'Stutter Steps', in: (p) => ({ transform: [{ scale: 1 + 0.36 * (1 - Math.floor(p * 4) / 3) * (p < 1 ? 1 : 0) }] }), out: (p) => ({ opacity: Math.floor(p * 6) % 2 ? 0.25 : 1 }) },
  { id: 'blur', name: 'Blur Focus', in: (p) => ({ filter: `blur(${(14 * (1 - p)).toFixed(1)}px)`, opacity: 0.4 + 0.6 * p }), out: (p) => ({ filter: `blur(${(14 * p).toFixed(1)}px)`, opacity: 1 - 0.6 * p }) },
];

export const LEGACY_FX: Record<string, string> = {
  zoomIn: 'zoomPunch', zoomOut: 'pullBack', fade: 'dip', mosh: 'glitch', rgb: 'glitch', seamless: 'pullBack', match: 'zoomPunch',
  light: 'leak', wipe: 'swipe', incam: 'tilt', blurIn: 'blur', bounce: 'drop',
};
export const transitionOf = (id?: string) => TRANSITIONS.find((t) => t.id === (LEGACY_FX[id ?? ''] ?? id));

/** Merges two Fx (transforms concatenated, opacity multiplied). */
export function mergeFx(a: Fx, b: Fx): Fx {
  return {
    transform: [...(a.transform ?? []), ...(b.transform ?? [])],
    opacity: (a.opacity ?? 1) * (b.opacity ?? 1),
    filter: [a.filter, b.filter].filter(Boolean).join(' ') || undefined,
    overlay: b.overlay ?? a.overlay,
  };
}

/** Timed in/out on a video: first half = current shot exits, second half = next shot enters. */
export function transitionFrame(id: string, p: number, W = 400, H = 710): Fx {
  const t = transitionOf(id);
  if (!t) return {};
  return p < 0.5 ? t.out(p * 2, W, H) : t.in((p - 0.5) * 2, W, H);
}

// ---------- Themes ----------
type Hold = (q: number, beat: number, W: number, H: number) => Fx;
export interface NativeTheme { id: number; name: string; cat: string; desc: string; tin: string; tout: string; hold?: Hold; bars?: boolean }
const pulse = (q: number, amt: number) => ({ transform: [{ scale: 1 + amt * Math.exp(-q * 9) }] });
const DISCO = ['#FF2D55', '#00E5FF', '#B6FF3B', '#FFB020', '#B388FF'];

export const NATIVE_THEMES: NativeTheme[] = [
  { id: 2001, cat: 'beat', name: 'Punch Pop', desc: 'Hard zoom punch on every beat', tin: 'zoomPunch', tout: 'stutter', hold: (q) => pulse(q, 0.08) },
  { id: 2002, cat: 'beat', name: 'Flash Drop', desc: 'White flash then the photo drops in', tin: 'drop', tout: 'flash' },
  { id: 2003, cat: 'beat', name: 'Bass Shake', desc: 'Camera shake on the kick', tin: 'shake', tout: 'shake', hold: (q) => ({ transform: [{ translateX: Math.sin(q * 70) * 6 * Math.exp(-q * 6) }, { scale: 1.05 }] }) },
  { id: 2004, cat: 'beat', name: 'Heartbeat', desc: 'Lub-dub double pulse', tin: 'pullBack', tout: 'dip', hold: (q) => ({ transform: [{ scale: 1 + 0.07 * Math.exp(-((q * 4) % 1) * 8) * (q < 0.5 ? 1 : 0) }] }) },
  { id: 2005, cat: 'beat', name: 'Mirror Beat', desc: 'Mirror flips on each half beat', tin: 'zoomPunch', tout: 'whip', hold: (q) => ({ transform: [{ scaleX: Math.floor(q * 2) % 2 ? -1 : 1 }] }) },
  { id: 2006, cat: 'smooth', name: 'Swipe Stack', desc: 'Vertical feed-style swipes', tin: 'swipe', tout: 'swipe', hold: (q) => ({ transform: [{ scale: 1.02 + 0.04 * q }] }) },
  { id: 2007, cat: 'smooth', name: 'Dream Blur', desc: 'Soft focus pulls with slow zoom', tin: 'blur', tout: 'blur', hold: (q) => ({ transform: [{ scale: 1.04 + 0.08 * q }] }) },
  { id: 2008, cat: 'smooth', name: 'Whip Run', desc: 'Fast whip pans left to right', tin: 'whip', tout: 'whip', hold: (q, _b, W) => ({ transform: [{ scale: 1.1 }, { translateX: W * 0.04 * (0.5 - q) }] }) },
  { id: 2009, cat: 'cinematic', name: 'Ken Burns', desc: 'Documentary pan & zoom, alternating', tin: 'dip', tout: 'pullBack', hold: (q, b, W) => ({ transform: [{ scale: 1.08 + 0.12 * q }, { translateX: (b % 2 ? 1 : -1) * W * 0.05 * q }] }) },
  { id: 2010, cat: 'cinematic', name: 'Movie Bars', desc: 'Widescreen bars with slow push-in', tin: 'dip', tout: 'dip', bars: true, hold: (q) => ({ transform: [{ scale: 1.05 + 0.07 * q }] }) },
  { id: 2011, cat: 'cinematic', name: 'Flip Card', desc: '3D card flips between photos', tin: 'flip', tout: 'flip' },
  { id: 2012, cat: 'cinematic', name: 'Golden Leak', desc: 'Warm film light leaks', tin: 'leak', tout: 'leak', hold: (q) => ({ transform: [{ scale: 1.03 + 0.05 * q }], overlay: tint('#FFB45A', 0.12) }) },
  { id: 2013, cat: 'glitch', name: 'Glitch Hop', desc: 'Digital jitter and color tears', tin: 'glitch', tout: 'glitch', hold: (q) => (q < 0.12 ? { transform: [{ translateX: (Math.floor(q * 80) % 2 ? 8 : -8) }] } : {}) },
  { id: 2014, cat: 'glitch', name: 'Stutter Cut', desc: 'Stepped zoom stutters', tin: 'stutter', tout: 'stutter', hold: (q) => ({ transform: [{ scale: 1 + 0.04 * Math.floor(q * 4) }] }) },
  { id: 2015, cat: 'glitch', name: 'Strobe', desc: 'Club strobe blackouts', tin: 'flash', tout: 'stutter', hold: (q) => (q > 0.7 && Math.floor(q * 30) % 3 === 0 ? { overlay: tint('#000', 0.85) } : {}) },
  { id: 2016, cat: 'party', name: 'Spin Party', desc: 'Spinning entries and exits', tin: 'spin', tout: 'spin', hold: (q) => pulse(q, 0.05) },
  { id: 2017, cat: 'party', name: 'Rubber Band', desc: 'Elastic squash & stretch', tin: 'stretch', tout: 'stretch', hold: (q) => ({ transform: [{ scaleY: 1 + 0.05 * Math.sin(q * Math.PI * 4) }] }) },
  { id: 2018, cat: 'party', name: 'Pendulum', desc: 'Swinging photos', tin: 'tilt', tout: 'tilt', hold: (q) => ({ transform: [{ scale: 1.12 }, { rotate: `${6 * Math.sin(q * Math.PI * 2)}deg` }] }) },
  { id: 2019, cat: 'party', name: 'Disco Tint', desc: 'Color wash changes every beat', tin: 'zoomPunch', tout: 'flash', hold: (q, b) => ({ ...pulse(q, 0.06), overlay: tint(DISCO[b % DISCO.length], 0.22) }) },
  { id: 2020, cat: 'party', name: 'Drop Zone', desc: 'Photos bounce down, exit sideways', tin: 'drop', tout: 'tilt', hold: (q) => pulse(q, 0.04) },
];
export const NATIVE_THEME_CATS: Record<string, string> = { beat: 'Beat', smooth: 'Smooth', cinematic: 'Cinematic', glitch: 'Glitch', party: 'Party' };
export const nativeThemeFor = (id: number) => NATIVE_THEMES.find((t) => t.id === id) ?? NATIVE_THEMES[Math.abs(id) % NATIVE_THEMES.length];

/** Frame of a slideshow at time t: which photo is visible and its combined motion. */
export function slideFrame(t: number, per: number, n: number, W: number, H: number, theme: NativeTheme, trans?: string) {
  const slide = Math.max(0, Math.floor(t / per));
  const idx = n ? slide % n : 0;
  const u = t - slide * per;
  const half = Math.min(0.45, per * 0.35) / 2;
  const tin = transitionOf(trans ?? theme.tin);
  const tout = transitionOf(trans ?? theme.tout);
  let fx: Fx = trans ? {} : (theme.hold?.(u / per, slide, W, H) ?? {});
  if (u < half && tin) fx = mergeFx(fx, tin.in(u / half, W, H));
  else if (u > per - half && tout) fx = mergeFx(fx, tout.out((u - (per - half)) / half, W, H));
  return { idx, fx, bars: !trans && !!theme.bars };
}

// ---------- Filters ----------
export interface FilterDef { id: string; name: string; css: string; tint?: string; tintA?: number; vignette?: number }
export const FILTERS: FilterDef[] = [
  { id: 'none', name: 'Original', css: '' },
  { id: 'vivid', name: 'Vivid', css: 'saturate(1.55) contrast(1.12)', tint: '#FF3D7F', tintA: 0.05 },
  { id: 'warm', name: 'Golden', css: 'sepia(0.25) saturate(1.3) brightness(1.04)', tint: '#FFA040', tintA: 0.16 },
  { id: 'cool', name: 'Ice', css: 'saturate(0.9) hue-rotate(12deg) brightness(1.05)', tint: '#3FA9FF', tintA: 0.16 },
  { id: 'mono', name: 'Mono', css: 'grayscale(1) contrast(1.1)', tint: '#808080', tintA: 0.35 },
  { id: 'noir', name: 'Noir', css: 'grayscale(1) contrast(1.5) brightness(0.9)', tint: '#000000', tintA: 0.25, vignette: 0.75 },
  { id: 'vintage', name: 'Vintage', css: 'sepia(0.55) contrast(0.9) saturate(0.85)', tint: '#C89B5A', tintA: 0.2, vignette: 0.5 },
  { id: 'fade', name: 'Matte', css: 'contrast(0.82) brightness(1.08) saturate(0.85)', tint: '#FFFFFF', tintA: 0.1 },
  { id: 'drama', name: 'Drama', css: 'contrast(1.45) saturate(0.8)', tint: '#0B1630', tintA: 0.14, vignette: 0.6 },
  { id: 'teal', name: 'Teal & Orange', css: 'saturate(1.25) contrast(1.15) hue-rotate(-8deg)', tint: '#008C9E', tintA: 0.13 },
  { id: 'pink', name: 'Pink Pop', css: 'saturate(1.35) brightness(1.06)', tint: '#FF4FD8', tintA: 0.15 },
  { id: 'neon', name: 'Cyber Neon', css: 'saturate(1.8) contrast(1.2) hue-rotate(-25deg)', tint: '#7A00FF', tintA: 0.17, vignette: 0.4 },
  { id: 'sunset', name: 'Sunset', css: 'saturate(1.3) contrast(1.05)', tint: '#FF5E3A', tintA: 0.18 },
  { id: 'emerald', name: 'Emerald', css: 'saturate(1.2) hue-rotate(-18deg)', tint: '#00C27A', tintA: 0.14 },
];
export const filterOf = (id?: string) => FILTERS.find((f) => f.id === id);
