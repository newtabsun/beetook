// Small motion helpers: any curve is sampled once and handed to the native driver, so nothing is computed while it plays.
import type { Animated } from 'react-native';

type V = Animated.Value | Animated.AnimatedInterpolation<number>;
/** fn(t) for t = 0…1, sampled at n points. */
export const curve = (p: V, fn: (t: number) => number, n = 40) => {
  const at = Array.from({ length: n + 1 }, (_, i) => i / n);
  return p.interpolate({ inputRange: at, outputRange: at.map(fn) });
};
export const turn = (p: V, fn: (t: number) => number, n = 40) => {
  const at = Array.from({ length: n + 1 }, (_, i) => i / n);
  return p.interpolate({ inputRange: at, outputRange: at.map((t) => `${fn(t).toFixed(2)}deg`) });
};
export const clamp = (v: number) => Math.min(1, Math.max(0, v));
/** Part of the time line: 0 before a, 1 after b. */
export const span = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
export const easeOut = (t: number) => 1 - (1 - t) ** 3;
export const easeIn = (t: number) => t ** 3;
export const smooth = (t: number) => t * t * (3 - 2 * t);
/** A body on a spring: 0 → 1 with a natural overshoot that dies away. */
export const spring = (t: number, swings = 2.2, damp = 5) => (t <= 0 ? 0 : t >= 1 ? 1 : 1 - Math.exp(-damp * t) * Math.cos(swings * 2 * Math.PI * t) * (1 - t));
/** A push that rings out: 0 → swings around 0 → 0. */
export const ring = (t: number, swings = 3, damp = 5) => (t <= 0 || t >= 1 ? 0 : Math.exp(-damp * t) * Math.sin(swings * 2 * Math.PI * t) * (1 - t));
/** Two quick beats, then rest. */
export const beat = (t: number) => { const x = t % 1; const hit = (c: number, w: number) => Math.exp(-(((x - c) / w) ** 2)); return hit(0.12, 0.06) + 0.6 * hit(0.34, 0.07); };
export function random(seed: number) { let s = (seed * 9301 + 49297) % 233280; return () => { s = (s * 9301 + 49297) % 233280; return s / 233280; }; }
