// Finds the beat of a song, so cuts and effects fall on it. Works on the loudness of the bass, 50 values per second.
export interface Wave { rate: number; all: Float32Array; low: Float32Array }
export interface Beat { /** Seconds between two beats. */ beat: number; /** First beat in the file. */ first: number; /** 0-1: how clear it is. */ sure: number }

export function findBeat(w: Wave, from = 0): Beat | null {
  const a = Math.floor(from * w.rate); const n = Math.min(w.low.length - a, 60 * w.rate);
  if (n < 4 * w.rate) return null;
  // Rises of the bass = drum hits.
  const on = new Float32Array(n);
  let mean = 0;
  for (let i = 1; i < n; i++) { on[i] = Math.max(0, w.low[a + i] - w.low[a + i - 1]); mean += on[i]; }
  mean /= n; if (mean < 1e-5) return null;
  const at = (x: number) => { const i = Math.floor(x); const f = x - i; return i + 1 < n ? Math.max(on[i] * (1 - f) + on[i + 1] * f, i > 0 ? on[i - 1] * 0.6 : 0) : 0; };
  let best = { s: -1, p: 0, o: 0 };
  const score = (p: number, step: number) => { for (let o = 0; o < p; o += step) { let s = 0; let k = 0; for (let x = o; x < n - 1; x += p) { s += at(x); k++; } s = (s / k) * (1 - 0.25 * Math.abs(Math.log2(p / w.rate / 0.5))); if (s > best.s) best = { s, p, o }; } };
  for (let p = 0.34 * w.rate; p <= 0.9 * w.rate; p += 0.1) score(p, 1);
  const c = best.p; for (let p = c - 0.12; p <= c + 0.12; p += 0.01) score(p, 0.5);
  return { beat: Math.round((best.p / w.rate) * 1e4) / 1e4, first: best.o / w.rate, sure: Math.min(1, best.s / mean / 6) };
}
/** Second of the song at or after `from` where a beat is: starting there puts beats at 0, 1, 2 ... in the video. */
export const onBeat = (b: Beat, from: number, base = 0) => { const f = base + b.first; const k = Math.ceil((from - f) / b.beat - 1e-3); return Math.round((f + Math.max(0, k) * b.beat) * 1000) / 1000; };
const unpack = (s: string) => { const b = atob(s); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return new Float32Array(u.buffer); };
export const waveOf = (r: { rate: number; all: string; low: string }): Wave => ({ rate: r.rate, all: unpack(r.all), low: unpack(r.low) });
/** Loudness of raw samples, same numbers as StudioRender.kt. */
export function measure(ch: Float32Array[], sampleRate: number): Wave {
  const rate = 50; const win = Math.floor(sampleRate / rate); const n = Math.floor(ch[0].length / win); const k = 1 - Math.exp((-2 * Math.PI * 150) / sampleRate);
  const all = new Float32Array(n); const low = new Float32Array(n); let l1 = 0; let l2 = 0;
  for (let i = 0; i < n; i++) { let sa = 0; let sl = 0; for (let j = i * win; j < (i + 1) * win; j++) { let v = 0; for (const c of ch) v += c[j]; v /= ch.length; l1 += k * (v - l1); l2 += k * (l1 - l2); sa += v * v; sl += l2 * l2; } all[i] = Math.sqrt(sa / win); low[i] = Math.sqrt(sl / win); }
  return { rate, all, low };
}
