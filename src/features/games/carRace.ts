// Car-race physics shared by the live duel and the server (migration 026 keeps the same formula).
// Distance is driven only by paid moves: d(T) = 14*T + Σgas 48*(1-e^(-(T-ti)/3)) - Σbrake 30*(1-e^(-(T-ti)/2.5)).
export const IDLE_SPEED = 14;
export const GAS_PUSH = 48;
export const GAS_TAU = 3;
export const BRAKE_DRAG = 30;
export const BRAKE_TAU = 2.5;
/** Coins charged per move (server-side source of truth). Participant payments go to the platform;
 *  viewer payments count as support and 20% goes to the car they back. */
export const MOVE_COST = { gas: 20, brake: 30 } as const;
/** Per-kind cooldown, enforced server-side too. */
export const MOVE_COOLDOWN = { gas: 900, brake: 4000 } as const;
export type MoveKind = keyof typeof MOVE_COST;

export interface Move {
  action_id: string; session_id: string; actor_id: string; side: number; kind: MoveKind;
  coins: number; reward: number; created_at: string;
}

const elapsedOf = (startedAt: number | null, durationS: number, nowMs: number) =>
  Math.max(0, Math.min((nowMs - (startedAt ?? nowMs)) / 1000, durationS));
const since = (iso: string, startedAt: number) => Math.max(0, (Date.parse(iso) - startedAt) / 1000);

/** Distance (metres) and speed (metres/second) of one car at `nowMs`. */
export function carState(moves: Move[], side: number, startedAt: number | null, durationS: number, nowMs: number) {
  if (!startedAt) return { d: 0, v: 0 };
  const t = elapsedOf(startedAt, durationS, nowMs);
  let d = IDLE_SPEED * t; let v = IDLE_SPEED;
  for (const m of moves) {
    if (m.side !== side) continue;
    const ti = since(m.created_at, startedAt);
    if (ti > t) continue;
    const dt = t - ti;
    if (m.kind === 'gas') { d += GAS_PUSH * (1 - Math.exp(-dt / GAS_TAU)); v += (GAS_PUSH / GAS_TAU) * Math.exp(-dt / GAS_TAU); }
    else { d -= BRAKE_DRAG * (1 - Math.exp(-dt / BRAKE_TAU)); v -= (BRAKE_DRAG / BRAKE_TAU) * Math.exp(-dt / BRAKE_TAU); }
  }
  return { d: Math.max(0, d), v: Math.max(0, v) };
}

/** Baseline distance of an idle car over the full race — used as the track-length reference. */
export const baselineDistance = (durationS: number) => IDLE_SPEED * durationS;

/** Moves of one kind still cooling down for `actorId` (ms left). */
export function cooldownLeft(moves: Move[], actorId: string, kind: MoveKind, nowMs: number) {
  let last = 0;
  for (const m of moves) if (m.actor_id === actorId && m.kind === kind) last = Math.max(last, Date.parse(m.created_at));
  const wait = MOVE_COOLDOWN[kind];
  return last ? Math.max(0, last + wait - nowMs) : 0;
}

/** Engine sound mapping: a faster car revs higher and gets louder. */
export const engineTone = (speed: number) => ({
  rate: Math.min(1.8, Math.max(0.6, 0.7 + (speed / 70) * 0.9)),
  volume: Math.min(0.55, Math.max(0.04, 0.06 + (speed / 70) * 0.9)),
});

/** Idempotency key for a paid move, so a retry can never be charged twice. */
export function moveId(): string {
  const r = () => Math.floor(Math.random() * 0x10000).toString(16).padStart(4, '0');
  return `${Date.now().toString(16).padStart(12, '0').slice(-12)}-${r()}-4${r().slice(1)}-a${r().slice(1)}-${r()}${r().slice(0, 4)}`;
}
