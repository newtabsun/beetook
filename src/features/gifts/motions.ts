// How each kind of gift moves. A gift names one of these in the catalog (art.fx); an unknown name plays "pop".
import type { Animated } from 'react-native';
import { beat, curve, easeIn, easeOut, ring, smooth, span, spring, turn } from './fxMath';
import type { Swarm } from './Particles';

type P = Animated.Value;
type Move = Record<string, unknown>[];

const CONFETTI = ['#FF4D6D', '#FFC93C', '#3DDC97', '#4CC9F0', '#B57BFF', '#FF8A3D'];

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
  // Fruit on a string.
  swing: { move: (p, h) => [{ translateY: -h / 2 }, { rotate: turn(p, (t) => 11 * Math.sin(t * 6.283)) }, { translateY: h / 2 }] },
  // Rolls to and fro without sliding, with a little hop.
  roll: { move: (p) => [{ translateX: curve(p, (t) => -12 * Math.cos(t * 6.283)) }, { translateY: curve(p, (t) => -9 * Math.abs(Math.sin(t * 6.283)), 50) }, { rotate: turn(p, (t) => -70 * Math.cos(t * 6.283)) }] },
  cheer: { move: (p) => [{ scale: curve(p, (t) => 1 + 0.09 * beat(t), 60) }, { rotate: turn(p, (t) => 4 * Math.sin(t * 12.566)) }],
    swarm: { sprite: 'confetti', n: 9, size: [6, 10], way: 'burst', from: 0.08, to: 0.4, life: 0.5, spin: 300, tint: CONFETTI } },
  petals: { move: (p) => [{ rotate: turn(p, (t) => 3 * Math.sin(t * 6.283)) }, { scale: curve(p, (t) => 1 + 0.04 * Math.sin(t * 6.283)) }],
    swarm: { sprite: 'blossom', n: 6, size: [9, 15], way: 'fall', from: 0, to: 0.5, life: 0.5, spin: 200 } },
  ice: { move: (p) => [{ translateX: curve(p, (t) => (t < 0.3 ? 1.6 * Math.sin(t * 190) * (1 - t / 0.3) : 0), 90) }],
    swarm: { sprite: 'flake', n: 7, size: [9, 16], way: 'fall', from: 0, to: 0.5, life: 0.5, spin: 120, tint: '#DDF4FF' } },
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
export type Snd = 'hero' | 'fire' | 'royal' | 'love' | 'party' | 'magic' | 'frost' | 'harp' | 'punch' | 'shine' | 'soar' | 'honey' | 'sail';
export interface Stage { ms: number; snd: Snd; glow: string; /** Moves behind the picture, on top of the soft light. */ behind?: Swarm[]; move: (p: P, w: number, h: number) => Move; fade: (t: number) => number; swarms: Swarm[] }
const inOut = (a: number, b: number) => (t: number) => smooth(span(t, 0, a)) * (1 - smooth(span(t, b, 1)));
/** A cloud thrown up by a landing at time `at`. */
const dust = (tint: string, at: number): Swarm => ({ sprite: 'puff', n: 12, size: [80, 150], way: 'burst', from: at, to: at + 0.02, life: 0.3, tint, alpha: 0.9 });
/** Round, out-of-focus lights. */
const lights = (way: 'rise' | 'fall', tint: string[], n: number): Swarm => ({ sprite: 'bokeh', n, size: [14, 46], way, from: 0.04, to: 0.62, life: 0.36, tint, alpha: 0.75 });
export const STAGE: Record<string, Stage> = {
  pop: { ms: 2800, snd: 'shine', glow: '#FFD36B', fade: inOut(0.06, 0.88), swarms: [{ sprite: 'spark', n: 12, size: [12, 26], way: 'burst', from: 0.08, to: 0.12, life: 0.45, tint: '#FFE7A3' }],
    move: (p) => [{ translateY: curve(p, (t) => -50 * easeIn(span(t, 0.86, 1))) }, { scale: curve(p, (t) => 0.3 + 0.7 * spring(span(t, 0, 0.3)) + 0.02 * Math.sin(t * 16)) }] },
  // Thick honey: falls, squashes on landing, wobbles slowly; bees circle, drops run down.
  honey: { ms: 3600, snd: 'honey', glow: '#FFB020', fade: inOut(0.05, 0.9),
    swarms: [{ sprite: 'drop', n: 9, size: [10, 20], way: 'fall', from: 0.2, to: 0.65, life: 0.3 }, { sprite: 'bee', n: 3, size: [30, 40], way: 'orbit', from: 0.12, to: 0.16, life: 0.8 }],
    move: (p, _w, h) => {
      const jelly = (t: number) => ring(span(t, 0.13, 0.62), 3.2, 4.2) + 0.12 * Math.sin(t * 14) * span(t, 0.5, 0.6);
      return [{ translateY: curve(p, (t) => -h * 1.5 * (1 - easeIn(span(t, 0, 0.13))) - 46 * smooth(span(t, 0.88, 1)), 60) },
        { translateY: h / 2 }, { scaleY: curve(p, (t) => 1 - 0.24 * jelly(t), 60) }, { translateY: -h / 2 }, { scaleX: curve(p, (t) => 1 + 0.17 * jelly(t), 60) }, { scale: curve(p, (t) => 1 - 0.25 * easeIn(span(t, 0.88, 1))) }];
    } },
  // A shield slams down out of the screen: impact, shaking, a cloud of golden dust; flies up at the end.
  hero: { ms: 3600, snd: 'hero', glow: '#FFD158', behind: [dust('#FFD98A', 0.1), lights('rise', ['#FFD977', '#FFF0C2'], 8)], fade: inOut(0.05, 0.9),
    swarms: [{ sprite: 'spark', n: 16, size: [12, 30], way: 'burst', from: 0.11, to: 0.13, life: 0.4, tint: '#FFE08A' }, { sprite: 'spark', n: 10, size: [10, 20], way: 'rise', from: 0.3, to: 0.7, life: 0.26, tint: '#FFF3C4', spin: 60 }],
    move: (p, _w, h) => [{ translateX: curve(p, (t) => 16 * ring(span(t, 0.11, 0.38), 5, 4), 70) }, { translateY: curve(p, (t) => -4 * Math.sin(t * 12) * span(t, 0.35, 0.45) - h * 0.9 * easeIn(span(t, 0.88, 1)), 60) },
      { scale: curve(p, (t) => 3 - 2 * easeIn(span(t, 0, 0.11)) + 0.1 * ring(span(t, 0.11, 0.45), 2.5, 5) + 0.03 * Math.sin(t * 9) * span(t, 0.4, 0.5), 70) }] },
  // Fire: shoots up from below, flickers without rhythm, embers fly, burns out upwards.
  fire: { ms: 3800, snd: 'fire', glow: '#FF6A1A', fade: inOut(0.06, 0.88),
    swarms: [{ sprite: 'ember', n: 22, size: [8, 22], way: 'rise', from: 0.04, to: 0.72, life: 0.27 }, { sprite: 'puff', n: 5, size: [90, 140], way: 'rise', from: 0.1, to: 0.6, life: 0.36, tint: '#FF7A2A', alpha: 0.45 }],
    move: (p, _w, h) => {
      const lick = (t: number) => (Math.sin(t * 41) + 0.6 * Math.sin(t * 67 + 1) + 0.4 * Math.sin(t * 97 + 2)) / 2;
      return [{ translateY: curve(p, (t) => h * 0.8 * (1 - easeOut(span(t, 0, 0.16))) - 40 * easeIn(span(t, 0.86, 1)), 60) }, { translateY: h / 2 }, { rotate: turn(p, (t) => 1.1 * Math.sin(t * 23), 60) },
        { scaleY: curve(p, (t) => 0.35 + 0.65 * spring(span(t, 0, 0.3), 1.6) + 0.028 * lick(t) + 0.14 * easeIn(span(t, 0.86, 1)), 90) }, { translateY: -h / 2 }, { scaleX: curve(p, (t) => 0.7 + 0.3 * spring(span(t, 0, 0.3), 1.6) - 0.016 * lick(t), 90) }];
    } },
  // Crowns, castles, thrones: rises slowly and heavily out of the ground, stands still in golden light.
  royal: { ms: 3800, snd: 'royal', glow: '#FFD158', behind: [lights('fall', ['#FFD977', '#FFB94A', '#FFF3CF'], 16)], fade: inOut(0.07, 0.9),
    swarms: [{ sprite: 'spark', n: 14, size: [10, 24], way: 'fall', from: 0.16, to: 0.7, life: 0.28, tint: '#FFE08A', spin: 180 }],
    move: (p, _w, h) => [{ translateX: curve(p, (t) => 3 * Math.sin(t * 190) * (1 - span(t, 0.1, 0.24)), 90) }, { translateY: curve(p, (t) => h * 0.75 * (1 - easeOut(span(t, 0, 0.26))) - 26 * smooth(span(t, 0.9, 1)), 60) }, { scale: curve(p, (t) => 0.86 + 0.14 * easeOut(span(t, 0, 0.26)) + 0.018 * Math.sin(t * 11) * span(t, 0.3, 0.4), 60) }] },
  // Ships: sails in from the left, rocks on the waves, sails on.
  sail: { ms: 4000, snd: 'sail', glow: '#5AC8FF', fade: inOut(0.06, 0.94),
    swarms: [{ sprite: 'puff', n: 9, size: [50, 90], way: 'burst', from: 0.1, to: 0.7, life: 0.28, tint: '#CFF1FF', alpha: 0.5 }],
    move: (p, w) => [{ translateX: curve(p, (t) => -w * 1.3 * (1 - easeOut(span(t, 0, 0.3))) + w * 1.4 * easeIn(span(t, 0.76, 1)), 70) }, { translateY: curve(p, (t) => 7 * Math.sin(t * 17), 60) }, { rotate: turn(p, (t) => 5 * Math.sin(t * 17 + 1), 60) }] },
  // Birds, dragons, comets: sweeps in along a wide curve, hovers, shoots away over the corner.
  soar: { ms: 4000, snd: 'soar', glow: '#FF8A3D', fade: inOut(0.05, 0.95),
    swarms: [{ sprite: 'ember', n: 20, size: [8, 20], way: 'burst', from: 0.14, to: 0.72, life: 0.27 }],
    move: (p, w, h) => [{ translateX: curve(p, (t) => w * 1.2 * (1 - easeOut(span(t, 0, 0.3))) - w * 1.5 * easeIn(span(t, 0.8, 1)) + 10 * Math.sin(t * 13) * span(t, 0.28, 0.4), 80) }, { translateY: curve(p, (t) => -h * 1.3 * (1 - smooth(span(t, 0, 0.3))) - h * 1.2 * easeIn(span(t, 0.8, 1)) - 12 * Math.sin(t * 24) * span(t, 0.28, 0.4), 80) },
      { rotate: turn(p, (t) => 26 * (1 - easeOut(span(t, 0, 0.34))) - 24 * easeIn(span(t, 0.8, 1)), 60) }, { scale: curve(p, (t) => 0.55 + 0.45 * easeOut(span(t, 0, 0.32)), 60) }] },
  // Planets, gems, rings: comes out of the depth turning, floats, sparkles run around it.
  cosmos: { ms: 4200, snd: 'magic', glow: '#A78BFA', behind: [{ sprite: 'puff', n: 6, size: [150, 230], way: 'orbit', from: 0.04, to: 0.1, life: 0.86, tint: ['#8B6CFF', '#4C9BFF', '#D96BFF'], alpha: 0.75 }], fade: inOut(0.08, 0.88),
    swarms: [{ sprite: 'spark', n: 7, size: [16, 28], way: 'orbit', from: 0.1, to: 0.2, life: 0.75, tint: '#E9DDFF' }, { sprite: 'spark', n: 14, size: [8, 18], way: 'burst', from: 0.14, to: 0.6, life: 0.36, tint: '#FFFFFF' }],
    move: (p) => [{ translateY: curve(p, (t) => -9 * Math.sin(t * 10)) }, { rotate: turn(p, (t) => -200 * (1 - easeOut(span(t, 0, 0.32))) + 4 * Math.sin(t * 9), 60) }, { scale: curve(p, (t) => 0.05 + 0.95 * easeOut(span(t, 0, 0.32)) + 0.7 * easeIn(span(t, 0.88, 1)), 60) }] },
};

// ---- more entries, for the picture gifts ----
const twist = (t: number, a: number, n: number) => a * ring(span(t, 0.1, 0.6), n, 4);
Object.assign(STAGE, {
  // Swells up like a heart that fills, beats twice, hearts rise.
  love: { ms: 3600, snd: 'love', glow: '#FF6B9D', fade: inOut(0.08, 0.88), swarms: [{ sprite: 'heart', n: 16, size: [14, 34], way: 'rise', from: 0.08, to: 0.68, life: 0.3, spin: 24 }],
    move: (p) => [{ translateY: curve(p, (t) => 40 * (1 - easeOut(span(t, 0, 0.3))) - 6 * Math.sin(t * 10) - 50 * easeIn(span(t, 0.88, 1))) }, { rotate: turn(p, (t) => 2.5 * Math.sin(t * 10)) }, { scale: curve(p, (t) => 0.4 + 0.6 * easeOut(span(t, 0, 0.3)) + (t > 0.3 && t < 0.88 ? 0.07 * beat((t - 0.3) * 3.45) : 0), 90) }] },
  beat: { ms: 3400, snd: 'love', glow: '#FF4D6D', behind: [dust('#FF9DB5', 0.13), lights('rise', ['#FF8FAB', '#FFD0DC'], 8)], fade: inOut(0.05, 0.9), swarms: [{ sprite: 'heart', n: 18, size: [12, 30], way: 'burst', from: 0.13, to: 0.6, life: 0.36, spin: 40 }],
    move: (p) => [{ scale: curve(p, (t) => spring(span(t, 0, 0.34), 1.8, 5) + (t > 0.3 && t < 0.88 ? 0.11 * beat((t - 0.3) * 5.2) : 0) + 0.5 * easeIn(span(t, 0.9, 1)), 100) }] },
  // Bursts out like a cracker, swings, confetti in every colour.
  party: { ms: 3600, snd: 'party', glow: '#FFC93C', fade: inOut(0.04, 0.9),
    swarms: [{ sprite: 'confetti', n: 22, size: [9, 16], way: 'burst', from: 0.05, to: 0.09, life: 0.5, spin: 520, tint: CONFETTI }, { sprite: 'confetti', n: 14, size: [8, 14], way: 'fall', from: 0.3, to: 0.62, life: 0.35, spin: 420, tint: CONFETTI }],
    move: (p) => [{ rotate: turn(p, (t) => twist(t, 13, 3) + 2 * Math.sin(t * 14) * span(t, 0.5, 0.6), 70) }, { scale: curve(p, (t) => 0.1 + 0.9 * spring(span(t, 0, 0.3), 1.7, 4.5) - 0.6 * easeIn(span(t, 0.9, 1)), 80) }] },
  // Freezes into the picture: turns sharply, trembles, stands still among snow.
  frost: { ms: 3700, snd: 'frost', glow: '#8FE3FF', behind: [{ sprite: 'puff', n: 8, size: [130, 210], way: 'rise', from: 0.02, to: 0.6, life: 0.36, tint: '#CFF3FF', alpha: 0.7 }], fade: inOut(0.07, 0.9), swarms: [{ sprite: 'flake', n: 16, size: [12, 26], way: 'fall', from: 0.06, to: 0.66, life: 0.33, spin: 140, tint: '#E6F8FF' }, { sprite: 'spark', n: 8, size: [10, 24], way: 'burst', from: 0.2, to: 0.7, life: 0.25, tint: '#FFFFFF' }],
    move: (p) => [{ translateX: curve(p, (t) => 3 * Math.sin(t * 230) * span(t, 0.16, 0.18) * (1 - span(t, 0.2, 0.3)), 100) }, { rotate: turn(p, (t) => 24 * (1 - easeOut(span(t, 0, 0.2))), 50) }, { scale: curve(p, (t) => 1.7 - 0.7 * easeOut(span(t, 0, 0.2)) + 0.015 * Math.sin(t * 12) - 0.2 * easeIn(span(t, 0.9, 1)), 60) }] },
  // Opens like a flower, blossoms sail down.
  petals: { ms: 3800, snd: 'harp', glow: '#FF9EC4', fade: inOut(0.1, 0.88), swarms: [{ sprite: 'blossom', n: 18, size: [12, 24], way: 'fall', from: 0.04, to: 0.62, life: 0.36, spin: 220 }],
    move: (p) => [{ translateY: curve(p, (t) => -7 * Math.sin(t * 9) + 60 * smooth(span(t, 0.88, 1))) }, { rotate: turn(p, (t) => -38 * (1 - easeOut(span(t, 0, 0.36))) + 2.4 * Math.sin(t * 9), 60) }, { scale: curve(p, (t) => 0.15 + 0.85 * easeOut(span(t, 0, 0.36)), 60) }] },
  // Floats in from afar and drifts, slow and weightless.
  dream: { ms: 4000, snd: 'magic', glow: '#C3A6FF', fade: inOut(0.14, 0.82), swarms: [{ sprite: 'spark', n: 14, size: [12, 26], way: 'rise', from: 0.05, to: 0.66, life: 0.32, tint: ['#FFE7A3', '#E2D3FF', '#BFE9FF'], spin: 60 }, { sprite: 'puff', n: 5, size: [80, 130], way: 'orbit', from: 0.04, to: 0.1, life: 0.85, tint: '#E9DDFF', alpha: 0.4 }],
    move: (p) => [{ translateX: curve(p, (t) => 14 * Math.sin(t * 6.283)) }, { translateY: curve(p, (t) => 34 * (1 - smooth(span(t, 0, 0.4))) - 10 * Math.sin(t * 9) - 30 * smooth(span(t, 0.8, 1))) }, { rotate: turn(p, (t) => 3 * Math.sin(t * 6.283)) }, { scale: curve(p, (t) => 0.78 + 0.22 * smooth(span(t, 0, 0.4)) + 0.12 * smooth(span(t, 0.82, 1))) }] },
  // Two blows: hits from the left, then from the right, stands.
  punch: { ms: 3300, snd: 'punch', glow: '#FFB347', behind: [dust('#FFC27A', 0.1), dust('#FFE3B8', 0.17)], fade: inOut(0.03, 0.9), swarms: [{ sprite: 'spark', n: 16, size: [12, 28], way: 'burst', from: 0.1, to: 0.17, life: 0.36, tint: ['#FFE08A', '#FFFFFF'] }],
    move: (p, w) => [{ translateX: curve(p, (t) => -w * 1.2 * (1 - easeIn(span(t, 0, 0.1))) + 34 * ring(span(t, 0.1, 0.4), 2.5, 4) + w * 1.3 * easeIn(span(t, 0.9, 1)), 100) }, { rotate: turn(p, (t) => -16 * (1 - span(t, 0.06, 0.12)) + 9 * ring(span(t, 0.1, 0.42), 2.5, 4), 90) }, { scale: curve(p, (t) => 1 + 0.16 * ring(span(t, 0.15, 0.4), 2, 4) + 0.02 * Math.sin(t * 13) * span(t, 0.4, 0.5), 80) }] },
  // Swings open like a door sign, soft lights of the street float by.
  shine: { ms: 3600, snd: 'shine', glow: '#FFD977', behind: [lights('rise', ['#FFE9A8', '#FFC7E3', '#BFE9FF'], 14)], fade: inOut(0.06, 0.88), swarms: [{ sprite: 'spark', n: 9, size: [16, 34], way: 'burst', from: 0.16, to: 0.72, life: 0.22, tint: '#FFF6D6', spin: 90 }],
    move: (p) => [{ scaleX: curve(p, (t) => Math.max(0.02, 0.02 + 0.98 * spring(span(t, 0.02, 0.36), 1.4, 4.4)), 80) }, { translateY: curve(p, (t) => -5 * Math.sin(t * 11)) }, { scale: curve(p, (t) => 0.92 + 0.08 * smooth(span(t, 0.1, 0.5)) + 0.35 * easeIn(span(t, 0.9, 1))) }] },
  // Climbs in three steps, higher each time.
  rise: { ms: 3600, snd: 'royal', glow: '#7CE7FF', behind: [lights('rise', ['#7CE7FF', '#FFE08A'], 16)], fade: inOut(0.05, 0.9), swarms: [{ sprite: 'spark', n: 16, size: [10, 24], way: 'rise', from: 0.05, to: 0.7, life: 0.26, tint: ['#FFE08A', '#BFF3FF'] }],
    move: (p, _w, h) => [{ translateY: curve(p, (t) => { const s = span(t, 0, 0.36) * 3; const k = Math.min(2, Math.floor(s)); return h * 0.8 * (1 - (k + easeOut(s >= 3 ? 1 : s - k)) / 3) - 6 * Math.sin(t * 12) * span(t, 0.4, 0.5) - h * easeIn(span(t, 0.88, 1)); }, 100) }, { scale: curve(p, (t) => 0.62 + 0.38 * easeOut(span(t, 0, 0.36)), 60) }] },
} satisfies Record<string, Stage>);

/** Gifts that still have an emoji instead of a picture. They leave this list one by one as pictures and videos arrive. */
const EMOJI: Record<string, string> = {
  shield: 'hero', phoenix: 'soar', sapphire: 'frost', throne: 'royal', comet: 'soar', palace: 'royal', dragon: 'fire', emperor: 'hero', universe: 'cosmos', eternity: 'love', majesty: 'shine',
};
export const fxOf = (g: { id: string; art: { fx?: string } | null }) => g.art?.fx ?? EMOJI[g.id] ?? 'pop';
