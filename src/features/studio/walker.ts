// Plays the clips of an edited video one after the other on ONE player: tells it where to jump and what the time of the finished video is.
import { clipAt, toOutput, toSource, type Clip } from './model';

export class Walker {
  i = 0;
  private wait: number | null = null;
  private asked = 0;

  /** `cur` = second of the source the player is at. `seek` = jump there now. */
  step(clips: Clip[], cur: number, dur: number): { t: number; clip?: Clip; seek?: number } {
    const n = clips.length;
    if (!n) return { t: 0 };
    if (this.i >= n) this.i = 0;
    let c = clips[this.i];
    const go = (i: number, to = clips[i].s) => { this.i = i; this.wait = to; this.asked = Date.now(); return { t: toOutput(clips[i], to), clip: clips[i], seek: to }; };
    if (this.wait != null) {
      if (Math.abs(cur - this.wait) < 0.6) this.wait = null;
      else return Date.now() - this.asked > 1500 ? go(this.i, this.wait) : { t: toOutput(c, this.wait), clip: c };
    }
    // One clip up to the end of the file: the player loops by itself.
    if (n === 1 && c.s < 0.05 && c.e > dur - 0.12) return { t: toOutput(c, cur), clip: c };
    if (cur < c.s - 0.25) return go(this.i === n - 1 ? 0 : this.i); // the player started over by itself
    if (cur >= c.e - 0.035 * c.sp || (dur > 0 && cur >= dur - 0.04)) {
      const k = (this.i + 1) % n; const next = clips[k];
      if (k !== this.i && Math.abs(cur - next.s) < 0.15) { this.i = k; c = next; } else return go(k);
    } else if (cur > c.e + 0.6) return go(this.i);
    return { t: toOutput(c, cur), clip: c };
  }
  /** Jump to a second of the finished video; answers the second of the source. */
  seek(clips: Clip[], t: number): number {
    const i = clipAt(clips, t);
    const to = toSource(clips, t).t;
    this.i = i; this.wait = to; this.asked = Date.now();
    return to;
  }
}
