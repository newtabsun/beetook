/**
 * Decides from the loudness of the microphone when somebody has finished speaking.
 * It learns the noise of the place (the quietest moments of the last seconds), so it also works in a street or a shop.
 */
export type GateState = 'wait' | 'talk' | 'done' | 'nothing' | 'long';
export const GATE = { end: 1200, endShort: 1500, nothing: 8000, long: 45_000, above: 9 };

export class SpeechGate {
  private recent: { t: number; db: number }[] = [];
  private spoken = 0; private quiet = 0; private last = 0; private peak = -160;
  state: GateState = 'wait';
  /** 0..1, for the moving ring around the button. */
  level = 0;

  /** db: loudness (-160..0), t: milliseconds since the recording began. */
  feed(db: number, t: number): GateState {
    if (this.state === 'done' || this.state === 'nothing' || this.state === 'long') return this.state;
    const dt = Math.max(0, Math.min(400, t - this.last)); this.last = t;
    const x = Math.max(-90, Math.min(0, db));
    this.recent.push({ t, db: x });
    while (this.recent.length && this.recent[0]!.t < t - 3000) this.recent.shift();
    // A single lucky quiet moment must not count as "the noise": take the 10 % quietest.
    const sorted = this.recent.map((r) => r.db).sort((a, b) => a - b);
    const floor = sorted[Math.floor(sorted.length * 0.1)]!;
    const loud = x > Math.max(floor + GATE.above, -58) && x > this.peak - 22;
    this.level = Math.max(0, Math.min(1, (x + 55) / 45));
    if (loud) { this.spoken += dt; this.quiet = 0; this.peak = Math.max(this.peak - dt * 0.004, x); } else this.quiet += dt;
    if (this.state === 'wait' && this.spoken >= 180) this.state = 'talk';
    if (this.state === 'wait') { if (this.quiet > 1000) { this.spoken = 0; this.peak = -160; } if (t >= GATE.nothing) this.state = 'nothing'; }
    else if (this.quiet >= (this.spoken < 700 ? GATE.endShort : GATE.end)) this.state = 'done';
    if (this.state === 'talk' && t >= GATE.long) this.state = 'long';
    return this.state;
  }
}
