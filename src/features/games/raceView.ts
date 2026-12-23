// What the player SEES of a car. The race maths (carRace.ts) is exact, but a move that reaches a phone late
// is applied retroactively, so the exact speed/distance can step suddenly (a batch of supporter gas
// arriving 1 s late = +40 m/s at once). The picture follows the exact values through this limiter, so
// cars glide instead of being thrown. In normal play (a few pedal taps) the limits are never reached and
// the picture equals the exact state.
export const VIEW = {
  acc: 14, // m/s² — largest speed change shown (one tap ramps in at ~2.4 m/s², so ~6 taps at once pass unchanged)
  pull: 1.5, // s — time constant for pulling the shown distance back to the exact distance
  pullMax: 25, // m/s — fastest allowed correction of the shown distance
} as const;

/** Road pixels per metre travelled (the dashed divider moves exactly this far per metre). */
export const ROAD_PX_PER_M = 9;
/** Largest vertical offset of a car from the centre line, as a fraction of the road height. */
export const MAX_OFF = 0.3;

export interface CarView { d: number; v: number }

/** Advance one car's shown state by dt seconds toward the exact state. */
export function stepView(view: CarView, exactD: number, exactV: number, dt: number) {
  const lim = VIEW.acc * dt;
  view.v += Math.max(-lim, Math.min(lim, exactV - view.v));
  view.d += view.v * dt;
  const cap = VIEW.pullMax * dt;
  const pull = (exactD - view.d) * (1 - Math.exp(-dt / VIEW.pull));
  view.d += Math.max(-cap, Math.min(cap, pull));
}

/** Position of car A on the road (fraction of the height, 0.5 = centre); car B mirrors it. */
export const leadOffset = (distA: number, distB: number, scale: number) => MAX_OFF * Math.tanh((distA - distB) / scale);

// ---------------- Planned motion ----------------
// The coming seconds of the race are already known exactly (until somebody taps a pedal), so the whole curve is worked out
// once and handed to the native animation driver. Between two taps the JS thread does nothing for the picture, whatever else
// the live room is busy with, and the cars follow the true curve instead of short straight pieces joined four times a second.
export interface Sampled { d: number; v: number; boost: boolean }
export interface Plan {
  at: number; span: number; dt: number; // start (server ms), length (s), sample distance (s)
  car: [CarView[], CarView[]]; boost: [boolean[], boolean[]];
  y: [number[], number[]]; tilt: [number[], number[]]; road: number[];
}

const wantTilt = (v: number, boost: boolean) => Math.max(-1, Math.min(1, (Math.min(1, Math.max(0, (v - 10) / 18) + (boost ? 0.45 : 0)) - 0.5) * 1.4));

/** Works out `span` seconds from `at`, starting from what is on the screen now (`from`) or, the first time, from the exact state. */
export function planRace(state: (side: 0 | 1, ms: number) => Sampled, at: number, span: number, dt: number, scale: number,
  from: { car: [CarView, CarView]; road: number; tilt: [number, number] } | null): Plan {
  const n = Math.round(span / dt);
  const s0 = state(0, at); const s1 = state(1, at);
  const views: [CarView, CarView] = from ? [{ ...from.car[0] }, { ...from.car[1] }] : [{ d: s0.d, v: s0.v }, { d: s1.d, v: s1.v }];
  let road = from?.road ?? 0;
  const lean: [number, number] = from ? [...from.tilt] : [wantTilt(s0.v, s0.boost), wantTilt(s1.v, s1.boost)];
  const p: Plan = { at, span, dt, car: [[], []], boost: [[], []], y: [[], []], tilt: [[], []], road: [] };
  for (let i = 0; i <= n; i++) {
    const ex = i === 0 ? [s0, s1] : [state(0, at + i * dt * 1000), state(1, at + i * dt * 1000)];
    if (i > 0) {
      const before = (views[0].v + views[1].v) / 2;
      stepView(views[0], ex[0].d, ex[0].v, dt); stepView(views[1], ex[1].d, ex[1].v, dt);
      road += ((before + (views[0].v + views[1].v) / 2) / 2) * ROAD_PX_PER_M * dt;
    }
    const lead = leadOffset(views[0].d, views[1].d, scale);
    p.y[0].push(0.5 - lead); p.y[1].push(0.5 + lead);
    p.road.push(road);
    for (const c of [0, 1] as const) {
      if (i > 0) lean[c] += (wantTilt(views[c].v, ex[c].boost) - lean[c]) * (1 - Math.exp(-dt / 0.45));
      p.tilt[c].push(lean[c]); p.car[c].push({ ...views[c] }); p.boost[c].push(ex[c].boost);
    }
  }
  return p;
}

/** Smooth value of a sampled curve at `x` samples (linear between samples; they are dense enough for the eye). */
export function curveAt(a: number[], x: number) {
  const i = Math.max(0, Math.min(a.length - 2, Math.floor(x)));
  const f = Math.max(0, Math.min(1, x - i));
  return a[i] + (a[i + 1] - a[i]) * f;
}

/** What the plan shows at a moment: the starting point of the next plan. */
export function planAt(p: Plan, ms: number) {
  const x = Math.max(0, Math.min(p.road.length - 1, (ms - p.at) / 1000 / p.dt));
  const i = Math.min(p.road.length - 2, Math.floor(x)); const f = x - i;
  const mix = (a: number, b: number) => a + (b - a) * f;
  const car = (c: 0 | 1): CarView => ({ d: mix(p.car[c][i].d, p.car[c][i + 1].d), v: mix(p.car[c][i].v, p.car[c][i + 1].v) });
  return {
    car: [car(0), car(1)] as [CarView, CarView], road: curveAt(p.road, x),
    tilt: [curveAt(p.tilt[0], x), curveAt(p.tilt[1], x)] as [number, number],
    y: [curveAt(p.y[0], x), curveAt(p.y[1], x)] as [number, number], boost: [p.boost[0][i], p.boost[1][i]] as [boolean, boolean],
  };
}
