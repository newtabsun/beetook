// Car-race physics shared by the live duel and the server (migration 027 mirrors this exactly).
// Both cars start identical at BASE_SPEED. A paid pedal changes that car's speed by a fixed step
// that ramps in over RAMP seconds and then holds, the way a real car keeps the gear it gained:
//   v(T) = max(0, 10 + Σ step·(1 − e^(−(T−ti)/τ)))
//   d(T) = max(0, 10·T + Σ step·((T−ti) − τ·(1 − e^(−(T−ti)/τ))))
// Speed never reaches 0 (the brake cap stays below BASE_SPEED) and distance never decreases, so a
// car can never jump backwards and no frame can jitter.
export const BASE_SPEED = 10; // m/s — the same gentle start speed for both cars
export const STEP = { gas: 6, brake: 4 } as const; // m/s gained / taken away per pedal tap
export const RAMP = { gas: 2.5, brake: 2.0 } as const; // seconds to reach ~63 % of the step
export const SPEED_CAP = { gas: 24, brake: 8 } as const; // max summed m/s per car (brake < BASE_SPEED)
/** Coins charged per pedal tap. The server charges exactly these (10 = +6 m/s, 30 = −4 m/s). */
export const MOVE_COST = { gas: 10, brake: 30 } as const;
/** Per-kind cooldown in ms, also enforced server-side. */
export const MOVE_COOLDOWN = { gas: 1500, brake: 5000 } as const;
export type MoveKind = keyof typeof MOVE_COST;

export interface Move {
  action_id: string; session_id: string; actor_id: string; side: number; kind: MoveKind;
  coins: number; reward: number; created_at: string;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const at = (iso: string) => Date.parse(iso);
const order = (a: Move, b: Move) => at(a.created_at) - at(b.created_at) || (a.action_id < b.action_id ? -1 : 1);
const rampIn = (dt: number, tau: number) => (dt <= 0 ? 0 : 1 - Math.exp(-dt / tau));
const rampArea = (dt: number, tau: number) => (dt <= 0 ? 0 : dt - tau * (1 - Math.exp(-dt / tau)));

/** The ramped steps that actually reach one car, in purchase order, with the speed cap respected. */
export function carSteps(moves: Move[], side: number, startedAt: number) {
  const used = { gas: 0, brake: 0 };
  const out: { kind: MoveKind; ti: number; amp: number }[] = [];
  for (const m of moves.filter((x) => x.side === side).sort(order)) {
    const amp = Math.max(0, Math.min(STEP[m.kind], SPEED_CAP[m.kind] - used[m.kind]));
    if (!amp) continue;
    used[m.kind] += amp;
    out.push({ kind: m.kind, ti: Math.max(0, (at(m.created_at) - startedAt) / 1000), amp });
  }
  return out;
}

/** m/s still available for one car and pedal — the server refuses (and never charges) beyond this. */
export function capLeft(moves: Move[], side: number, kind: MoveKind) {
  const bought = Math.min(moves.filter((m) => m.side === side && m.kind === kind).length * STEP[kind], SPEED_CAP[kind]);
  return Math.max(0, SPEED_CAP[kind] - bought);
}

/** Distance (m), speed (m/s) and whether a ramp is still building up, for one car. */
export function carState(moves: Move[], side: number, startedAt: number | null, durationS: number, nowMs: number) {
  if (!startedAt) return { d: 0, v: 0, boost: false, brake: false };
  const t = clamp((nowMs - startedAt) / 1000, 0, durationS);
  let d = BASE_SPEED * t;
  let v = BASE_SPEED;
  let boost = false;
  let brake = false;
  for (const s of carSteps(moves, side, startedAt)) {
    const dt = t - s.ti;
    if (dt < 0) continue;
    const signed = s.kind === 'gas' ? s.amp : -s.amp;
    d += signed * rampArea(dt, RAMP[s.kind]);
    v += signed * rampIn(dt, RAMP[s.kind]);
    if (dt <= RAMP[s.kind] * 2) { if (s.kind === 'gas') boost = true; else brake = true; }
  }
  return { d: Math.max(0, d), v: Math.max(0, v), boost, brake };
}

/** Distance of a car that never touches a pedal — the track-length reference. */
export const baselineDistance = (durationS: number) => BASE_SPEED * durationS;

/** Moves of one kind still cooling down for `actorId` (ms left). */
export function cooldownLeft(moves: Move[], actorId: string, kind: MoveKind, nowMs: number) {
  let last = 0;
  for (const m of moves) if (m.actor_id === actorId && m.kind === kind) last = Math.max(last, at(m.created_at));
  const wait = MOVE_COOLDOWN[kind];
  return last ? Math.max(0, last + wait - nowMs) : 0;
}

/** Engine note for one car: revs rise with speed, a ramp still building adds a little pitch and load.
 *  `bias` keeps the two engines a little apart so they never sound like the same car. */
export function engineTone(speed: number, boosting: boolean, braking: boolean, bias: number) {
  const load = clamp(speed / (BASE_SPEED + SPEED_CAP.gas), 0, 1);
  return {
    rate: clamp(bias * (0.74 + load * 0.5) + (boosting ? 0.05 : 0) - (braking ? 0.04 : 0), 0.62, 1.7),
    volume: clamp(0.05 + load * 0.5 + (boosting ? 0.08 : 0) - (braking ? 0.05 : 0), 0.03, 0.6),
  };
}

/** Idempotency key for a paid move, so a retry can never be charged twice. */
export function moveId(): string {
  const r = () => Math.floor(Math.random() * 0x10000).toString(16).padStart(4, '0');
  return `${Date.now().toString(16).padStart(12, '0').slice(-12)}-${r()}-4${r().slice(1)}-a${r().slice(1)}-${r()}${r().slice(0, 4)}`;
}
