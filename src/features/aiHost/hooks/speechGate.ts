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

  /** Somebody is already in the middle of a sentence (he cut in while Desu was speaking). */
  begin(t: number) { this.state = 'talk'; this.spoken = 400; this.last = t; this.quiet = 0; this.peak = -60; }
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

/**
 * While Desu speaks the microphone stays open, so people can cut in like in a real talk. The danger is that he hears himself:
 * not every phone removes the sound of its own loudspeaker. So a loud moment first only makes him pause ('check').
 * An echo is gone as soon as he is silent ('echo': he goes on, and the bar is set higher); a person is still talking ('person').
 */
export type CutState = 'calm' | 'check' | 'echo' | 'person';
export const CUT = { loud: 250, settle: 250, listen: 750, person: 200, tries: 3 };
export class CutInGate {
  private own: { t: number; db: number }[] = []; private quietest = 0; private loudFor = 0; private last = 0; private from = 0; private heard = 0; private margin = 6; private misses = 0;
  state: CutState = 'calm';
  level = 0;
  feed(db: number, t: number): CutState {
    if (this.state === 'person') return 'person';
    const dt = Math.max(0, Math.min(400, t - this.last)); this.last = t; const x = Math.max(-90, Math.min(0, db));
    this.level = Math.max(0, Math.min(1, (x + 55) / 45));
    if (this.state === 'check') {
      const s = t - this.from;
      if (s < CUT.settle) return 'check'; // the last sound of the loudspeaker is still in the room
      if (x > Math.max(this.quietest + 12, -50)) this.heard += dt;
      if (this.heard >= CUT.person) { this.state = 'person'; return 'person'; }
      if (s < CUT.listen) return 'check';
      this.misses++; this.margin += 5; this.state = 'calm'; this.loudFor = 0; return 'echo';
    }
    // How loud he is himself in this microphone: the loudest of the last seconds.
    this.own = this.own.filter((o) => o.t > t - 4000); const sorted = this.own.map((o) => o.db).sort((a, b) => b - a);
    const usual = sorted.length ? sorted[Math.floor(sorted.length * 0.1)]! : x; this.quietest = sorted.length ? sorted[Math.floor(sorted.length * 0.9)]! : x;
    if (t > 700 && this.misses < CUT.tries && x > Math.max(usual + this.margin, -44)) this.loudFor += dt; else { this.loudFor = Math.max(0, this.loudFor - dt); this.own.push({ t, db: x }); }
    if (this.loudFor >= CUT.loud) { this.state = 'check'; this.from = t; this.heard = 0; return 'check'; }
    return 'calm';
  }
}
