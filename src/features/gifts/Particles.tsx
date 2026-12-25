// Petals, hearts, steam, embers … around a gift. All of them share one time line and are moved by the native driver.
import { useMemo } from 'react';
import { Animated, type ImageSourcePropType } from 'react-native';
import { random, smooth, span } from './fxMath';

export const SPRITE = {
  petal: require('../../../assets/gifts/petal.png'), heart: require('../../../assets/gifts/heart.png'), spark: require('../../../assets/gifts/spark.png'),
  ember: require('../../../assets/gifts/ember.png'), puff: require('../../../assets/gifts/puff.png'), drop: require('../../../assets/gifts/drop.png'),
  confetti: require('../../../assets/gifts/confetti.png'), flake: require('../../../assets/gifts/flake.png'), blossom: require('../../../assets/gifts/blossom.png'),
  bee: require('../../../assets/gifts/bee.png'), glow: require('../../../assets/gifts/glow.png'), bokeh: require('../../../assets/gifts/bokeh.png'),
} satisfies Record<string, ImageSourcePropType>;

export interface Swarm {
  sprite: keyof typeof SPRITE; n: number; size: [number, number]; tint?: string | string[];
  /** rise: up from the bottom · fall: down from the top · burst: out of the middle once · orbit: around the picture. */
  way: 'rise' | 'fall' | 'burst' | 'orbit';
  /** Part of the time line in which they start, and how long one lives (0…1). */
  from: number; to: number; life: number;
  spin?: number; alpha?: number;
}

const STEPS = 14;
interface Path { at: number[]; x: number[]; y: number[]; r: string[]; s: number[]; o: number[]; size: number }

function path(w: Swarm, i: number, rnd: () => number, W: number, H: number): Path {
  const start = w.from + ((i + rnd() * 0.8) / w.n) * (w.to - w.from); const life = Math.min(w.life * (0.8 + rnd() * 0.4), 0.999 - start);
  const size = w.size[0] + rnd() * (w.size[1] - w.size[0]); const alpha = w.alpha ?? 1;
  const x0 = (rnd() - 0.5) * W * 0.86; const sway = 8 + rnd() * W * 0.06; const ph = rnd() * 6.28; const a = (i / w.n) * 6.283 + rnd() * 0.5; const far = 0.45 + rnd() * 0.3; const dir = rnd() > 0.5 ? 1 : -1;
  const p: Path = { at: [], x: [], y: [], r: [], s: [], o: [], size };
  for (let k = 0; k <= STEPS; k++) {
    const t = k / STEPS; let x = 0; let y = 0; let s = 1; let o = Math.min(1, t * 6) * (1 - smooth(span(t, 0.65, 1)));
    let r = (w.spin ?? 0) * t * dir;
    if (w.way === 'rise') { x = x0 * (1 + t * 0.25) + Math.sin(ph + t * 5) * sway * t; y = H * (0.34 - 0.95 * t ** 0.85); s = w.sprite === 'puff' ? 0.5 + t * 1.3 : 0.6 + 0.5 * Math.sin(Math.min(1, t * 2) * 1.57); }
    else if (w.way === 'fall') { x = x0 + Math.sin(ph + t * 6) * sway * 1.6; y = H * (-0.5 + 1.05 * t); r += Math.sin(ph + t * 6) * 40; }
    else if (w.way === 'burst') { const d = 1 - (1 - t) ** 3; x = Math.cos(a) * W * far * d; y = Math.sin(a) * H * far * d + H * 0.16 * t * t; s = 1.1 - 0.6 * t; o = 1 - smooth(span(t, 0.45, 1)); }
    else { const g = ph + t * 7 * dir; x = Math.cos(g) * W * 0.46; y = Math.sin(g) * H * 0.4 + Math.sin(t * 22) * 5; s = 0.85 + 0.2 * Math.sin(g); o = Math.min(1, t * 8) * (1 - smooth(span(t, 0.88, 1))); r = Math.sin(t * 22) * 10; }
    p.at.push(start + life * t); p.x.push(x); p.y.push(y); p.r.push(`${r.toFixed(1)}deg`); p.s.push(Math.max(0.01, s)); p.o.push(k === 0 ? 0 : o * alpha);
  }
  return p;
}

export function Particles({ p, swarm, w, h, seed, dx = 0, dy = 0 }: { p: Animated.Value; swarm: Swarm; w: number; h: number; seed: number; dx?: number; dy?: number }) {
  const list = useMemo(() => { const rnd = random(seed + swarm.n); return Array.from({ length: swarm.n }, (_, i) => path(swarm, i, rnd, w, h)); }, [swarm, w, h, seed]);
  return (
    <>
      {list.map((q, i) => {
        const go = (v: number[]) => p.interpolate({ inputRange: q.at, outputRange: v, extrapolate: 'clamp' });
        return <Animated.Image key={i} source={SPRITE[swarm.sprite]} resizeMode="contain" style={{ position: 'absolute', left: dx + w / 2 - q.size / 2, top: dy + h / 2 - q.size / 2, width: q.size, height: q.size,
          ...(swarm.tint ? { tintColor: typeof swarm.tint === 'string' ? swarm.tint : swarm.tint[i % swarm.tint.length] } : null), opacity: go(q.o),
          transform: [{ translateX: go(q.x) }, { translateY: go(q.y) }, { rotate: p.interpolate({ inputRange: q.at, outputRange: q.r, extrapolate: 'clamp' }) }, { scale: go(q.s) }] }} />;
      })}
    </>
  );
}
