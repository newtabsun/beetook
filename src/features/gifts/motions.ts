// How each kind of gift moves. A gift names one of these in the catalog (art.fx); an unknown name plays "pop".
import type { Animated } from 'react-native';
import { beat, curve, easeIn, easeOut, ring, smooth, span, spring, turn } from './fxMath';
import type { Swarm } from './Particles';

type P = Animated.Value;
type Move = Record<string, unknown>[];

/** Small gifts: one round of the loop (LANE_LOOP ms) while the banner is on the screen. */
export const LANE_LOOP = 1800;
export const LANE: Record<string, { move: (p: P, h: number) => Move; swarm?: Swarm }> = {
  pop: { move: (p) => [{ translateY: curve(p, (t) => -3 * Math.sin(t * 6.283)) }, { scale: curve(p, (t) => 1 + 0.05 * Math.sin(t * 6.283)) }] },
  // A flower in the wind: turns around its stem, petals sail down.
  bloom: { move: (p, h) => [{ translateY: h / 2 }, { rotate: turn(p, (t) => 7 * Math.sin(t * 6.283) + 2.5 * Math.sin(t * 12.566)) }, { translateY: -h / 2 }],
    swarm: { sprite: 'petal', n: 5, size: [9, 14], way: 'fall', from: 0, to: 0.5, life: 0.5, spin: 160 } },
  // A cup that is set down: almost still, steam rises.
  steam: { move: (p) => [{ rotate: turn(p, (t) => 1.6 * Math.sin(t * 6.283)) }, { translateY: curve(p, (t) => -1.5 * Math.sin(t * 6.283)) }],
    swarm: { sprite: 'puff', n: 6, size: [20, 32], way: 'rise', from: 0, to: 0.5, life: 0.5, alpha: 0.75 } },
  beat: { move: (p) => [{ scale: curve(p, (t) => 1 + 0.17 * beat(t * 2), 60) }],
    swarm: { sprite: 'heart', n: 6, size: [10, 18], way: 'rise', from: 0, to: 0.55, life: 0.45, spin: 20 } },
};

/** Medium gifts in the middle of the screen: one time line of `ms`. Entry about 0.6 s, exit about 0.4 s. */
export interface Stage { ms: number; glow: string; rays?: string; ringAt?: number; move: (p: P, w: number, h: number) => Move; fade: (t: number) => number; swarms: Swarm[] }
const inOut = (a: number, b: number) => (t: number) => smooth(span(t, 0, a)) * (1 - smooth(span(t, b, 1)));
export const STAGE: Record<string, Stage> = {
  pop: { ms: 2800, glow: '#FFD36B', fade: inOut(0.06, 0.88), swarms: [{ sprite: 'spark', n: 12, size: [12, 26], way: 'burst', from: 0.08, to: 0.12, life: 0.45, tint: '#FFE7A3' }],
    move: (p) => [{ translateY: curve(p, (t) => -50 * easeIn(span(t, 0.86, 1))) }, { scale: curve(p, (t) => 0.3 + 0.7 * spring(span(t, 0, 0.3)) + 0.02 * Math.sin(t * 16)) }] },
  // Thick honey: falls, squashes on landing, wobbles slowly; bees circle, drops run down.
  honey: { ms: 3600, glow: '#FFB020', fade: inOut(0.05, 0.9),
    swarms: [{ sprite: 'drop', n: 9, size: [10, 20], way: 'fall', from: 0.2, to: 0.65, life: 0.3 }, { sprite: 'bee', n: 3, size: [30, 40], way: 'orbit', from: 0.12, to: 0.16, life: 0.8 }],
    move: (p, _w, h) => {
      const jelly = (t: number) => ring(span(t, 0.13, 0.62), 3.2, 4.2) + 0.12 * Math.sin(t * 14) * span(t, 0.5, 0.6);
      return [{ translateY: curve(p, (t) => -h * 1.5 * (1 - easeIn(span(t, 0, 0.13))) - 46 * smooth(span(t, 0.88, 1)), 60) },
        { translateY: h / 2 }, { scaleY: curve(p, (t) => 1 - 0.24 * jelly(t), 60) }, { translateY: -h / 2 }, { scaleX: curve(p, (t) => 1 + 0.17 * jelly(t), 60) }, { scale: curve(p, (t) => 1 - 0.25 * easeIn(span(t, 0.88, 1))) }];
    } },
  // A shield slams down out of the screen: impact, shaking, golden rays; flies up at the end.
  hero: { ms: 3600, glow: '#FFD158', rays: '#FFD977', ringAt: 0.11, fade: inOut(0.05, 0.9),
    swarms: [{ sprite: 'spark', n: 16, size: [12, 30], way: 'burst', from: 0.11, to: 0.13, life: 0.4, tint: '#FFE08A' }, { sprite: 'spark', n: 10, size: [10, 20], way: 'rise', from: 0.3, to: 0.7, life: 0.26, tint: '#FFF3C4', spin: 60 }],
    move: (p, _w, h) => [{ translateX: curve(p, (t) => 16 * ring(span(t, 0.11, 0.38), 5, 4), 70) }, { translateY: curve(p, (t) => -4 * Math.sin(t * 12) * span(t, 0.35, 0.45) - h * 0.9 * easeIn(span(t, 0.88, 1)), 60) },
      { scale: curve(p, (t) => 3 - 2 * easeIn(span(t, 0, 0.11)) + 0.1 * ring(span(t, 0.11, 0.45), 2.5, 5) + 0.03 * Math.sin(t * 9) * span(t, 0.4, 0.5), 70) }] },
  // Fire: shoots up from below, flickers without rhythm, embers fly, burns out upwards.
  fire: { ms: 3800, glow: '#FF6A1A', fade: inOut(0.06, 0.88),
    swarms: [{ sprite: 'ember', n: 22, size: [8, 22], way: 'rise', from: 0.04, to: 0.72, life: 0.27 }, { sprite: 'puff', n: 5, size: [90, 140], way: 'rise', from: 0.1, to: 0.6, life: 0.36, tint: '#FF7A2A', alpha: 0.45 }],
    move: (p, _w, h) => {
      const lick = (t: number) => (Math.sin(t * 41) + 0.6 * Math.sin(t * 67 + 1) + 0.4 * Math.sin(t * 97 + 2)) / 2;
      return [{ translateY: curve(p, (t) => h * 0.8 * (1 - easeOut(span(t, 0, 0.16))) - 40 * easeIn(span(t, 0.86, 1)), 60) }, { translateY: h / 2 }, { rotate: turn(p, (t) => 1.1 * Math.sin(t * 23), 60) },
        { scaleY: curve(p, (t) => 0.35 + 0.65 * spring(span(t, 0, 0.3), 1.6) + 0.028 * lick(t) + 0.14 * easeIn(span(t, 0.86, 1)), 90) }, { translateY: -h / 2 }, { scaleX: curve(p, (t) => 0.7 + 0.3 * spring(span(t, 0, 0.3), 1.6) - 0.016 * lick(t), 90) }];
    } },
};
