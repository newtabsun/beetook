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
  // Hops like a toy: down on the ground it squashes a little.
  hop: { move: (p, h) => [{ translateY: curve(p, (t) => -13 * Math.abs(Math.sin(t * 6.283)), 60) }, { translateY: h / 2 }, { scaleY: curve(p, (t) => 1 - 0.13 * Math.exp(-((Math.abs(Math.sin(t * 6.283)) / 0.22) ** 2)), 60) }, { translateY: -h / 2 }, { rotate: turn(p, (t) => 5 * Math.sin(t * 6.283)) }] },
  twinkle: { move: (p) => [{ rotate: turn(p, (t) => 9 * Math.sin(t * 6.283)) }, { scale: curve(p, (t) => 1 + 0.07 * Math.sin(t * 12.566)) }],
    swarm: { sprite: 'spark', n: 7, size: [10, 20], way: 'burst', from: 0, to: 0.55, life: 0.42, tint: '#FFF1B8', spin: 60 } },
  spin: { move: (p) => [{ rotate: turn(p, (t) => 360 * smooth(t)) }], swarm: { sprite: 'spark', n: 5, size: [8, 16], way: 'burst', from: 0.3, to: 0.6, life: 0.38, tint: '#FFD977' } },
  // Trembles, shoots up out of the banner and comes back from below.
  launch: { move: (p, h) => [{ translateX: curve(p, (t) => (t < 0.45 ? 1.8 * Math.sin(t * 160) * span(t, 0.05, 0.4) : 0), 90) }, { translateY: curve(p, (t) => (t < 0.45 ? 0 : t < 0.72 ? -h * 1.5 * easeIn(span(t, 0.45, 0.72)) : h * 0.5 * (1 - easeOut(span(t, 0.72, 1)))), 90) }, { scale: curve(p, (t) => (t < 0.72 ? 1 - 0.5 * span(t, 0.5, 0.72) : 0.4 + 0.6 * easeOut(span(t, 0.72, 1))), 90) }],
    swarm: { sprite: 'puff', n: 6, size: [18, 30], way: 'fall', from: 0.05, to: 0.55, life: 0.4, alpha: 0.7 } },
  // Wings: rises and sinks, a little narrower with every stroke.
  fly: { move: (p) => [{ translateY: curve(p, (t) => -8 * Math.sin(t * 12.566), 50) }, { scaleX: curve(p, (t) => 1 - 0.14 * (0.5 + 0.5 * Math.sin(t * 25.13)), 70) }, { rotate: turn(p, (t) => 4 * Math.sin(t * 6.283)) }] },
  flicker: { move: (p, h) => [{ translateY: h / 2 }, { scaleY: curve(p, (t) => 1 + 0.045 * Math.sin(t * 37.7) + 0.035 * Math.sin(t * 62.83), 80) }, { translateY: -h / 2 }, { scaleX: curve(p, (t) => 1 - 0.03 * Math.sin(t * 37.7), 60) }],
    swarm: { sprite: 'ember', n: 7, size: [7, 14], way: 'rise', from: 0, to: 0.55, life: 0.45 } },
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
  // Crowns, castles, thrones: rises slowly and heavily out of the ground, stands still in golden light.
  royal: { ms: 3800, glow: '#FFD158', rays: '#FFE3A0', fade: inOut(0.07, 0.9),
    swarms: [{ sprite: 'spark', n: 14, size: [10, 24], way: 'fall', from: 0.16, to: 0.7, life: 0.28, tint: '#FFE08A', spin: 180 }],
    move: (p, _w, h) => [{ translateX: curve(p, (t) => 3 * Math.sin(t * 190) * (1 - span(t, 0.1, 0.24)), 90) }, { translateY: curve(p, (t) => h * 0.75 * (1 - easeOut(span(t, 0, 0.26))) - 26 * smooth(span(t, 0.9, 1)), 60) }, { scale: curve(p, (t) => 0.86 + 0.14 * easeOut(span(t, 0, 0.26)) + 0.018 * Math.sin(t * 11) * span(t, 0.3, 0.4), 60) }] },
  // Ships: sails in from the left, rocks on the waves, sails on.
  sail: { ms: 4000, glow: '#5AC8FF', fade: inOut(0.06, 0.94),
    swarms: [{ sprite: 'puff', n: 9, size: [50, 90], way: 'burst', from: 0.1, to: 0.7, life: 0.28, tint: '#CFF1FF', alpha: 0.5 }],
    move: (p, w) => [{ translateX: curve(p, (t) => -w * 1.3 * (1 - easeOut(span(t, 0, 0.3))) + w * 1.4 * easeIn(span(t, 0.76, 1)), 70) }, { translateY: curve(p, (t) => 7 * Math.sin(t * 17), 60) }, { rotate: turn(p, (t) => 5 * Math.sin(t * 17 + 1), 60) }] },
  // Birds, dragons, comets: sweeps in along a wide curve, hovers, shoots away over the corner.
  soar: { ms: 4000, glow: '#FF8A3D', fade: inOut(0.05, 0.95),
    swarms: [{ sprite: 'ember', n: 20, size: [8, 20], way: 'burst', from: 0.14, to: 0.72, life: 0.27 }],
    move: (p, w, h) => [{ translateX: curve(p, (t) => w * 1.2 * (1 - easeOut(span(t, 0, 0.3))) - w * 1.5 * easeIn(span(t, 0.8, 1)) + 10 * Math.sin(t * 13) * span(t, 0.28, 0.4), 80) }, { translateY: curve(p, (t) => -h * 1.3 * (1 - smooth(span(t, 0, 0.3))) - h * 1.2 * easeIn(span(t, 0.8, 1)) - 12 * Math.sin(t * 24) * span(t, 0.28, 0.4), 80) },
      { rotate: turn(p, (t) => 26 * (1 - easeOut(span(t, 0, 0.34))) - 24 * easeIn(span(t, 0.8, 1)), 60) }, { scale: curve(p, (t) => 0.55 + 0.45 * easeOut(span(t, 0, 0.32)), 60) }] },
  // Planets, gems, rings: comes out of the depth turning, floats, sparkles run around it.
  cosmos: { ms: 4200, glow: '#A78BFA', rays: '#D9CCFF', fade: inOut(0.08, 0.88),
    swarms: [{ sprite: 'spark', n: 7, size: [16, 28], way: 'orbit', from: 0.1, to: 0.2, life: 0.75, tint: '#E9DDFF' }, { sprite: 'spark', n: 14, size: [8, 18], way: 'burst', from: 0.14, to: 0.6, life: 0.36, tint: '#FFFFFF' }],
    move: (p) => [{ translateY: curve(p, (t) => -9 * Math.sin(t * 10)) }, { rotate: turn(p, (t) => -200 * (1 - easeOut(span(t, 0, 0.32))) + 4 * Math.sin(t * 9), 60) }, { scale: curve(p, (t) => 0.05 + 0.95 * easeOut(span(t, 0, 0.32)) + 0.7 * easeIn(span(t, 0.88, 1)), 60) }] },
};

/** Gifts that still have an emoji instead of a picture. They leave this list one by one as pictures and videos arrive. */
const EMOJI: Record<string, string> = {
  clover: 'bloom', heart: 'beat', icecream: 'hop', beer: 'hop', starlight: 'twinkle', perfume: 'bloom', cake: 'hop', moonbeam: 'twinkle', teddy: 'hop', sunburst: 'spin', fireworks: 'twinkle',
  diamond: 'twinkle', ember: 'flicker', rocket: 'launch', wings: 'fly', crown: 'twinkle',
  castle: 'royal', ship: 'sail', shield: 'hero', phoenix: 'soar', sapphire: 'cosmos', throne: 'royal', comet: 'soar', palace: 'royal', dragon: 'fire', emperor: 'hero', universe: 'cosmos', eternity: 'cosmos', majesty: 'royal',
};
export const fxOf = (g: { id: string; art: { fx?: string } | null }) => g.art?.fx ?? EMOJI[g.id] ?? 'pop';
