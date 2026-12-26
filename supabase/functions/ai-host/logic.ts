// Pure parts of the Desu server, tested by logic.test.ts.

/** Splits the streamed answer into the text people see and the JSON line behind @@. */
export class Splitter {
  text = '';
  private raw = '';
  private sent = 0;
  /** Returns the new visible text. Holds back a trailing "@" or line break that may belong to the hidden line. */
  push(part: string, done = false): string {
    this.raw += part;
    const cut = this.raw.indexOf('@@');
    let end = cut >= 0 ? cut : this.raw.length;
    if (cut < 0 && !done) { const tail = /[\s@]+$/.exec(this.raw); if (tail) end = tail.index; }
    const next = this.raw.slice(this.sent, end);
    if (end <= this.sent) return '';
    this.sent = end;
    this.text = this.raw.slice(0, end).trim();
    return cut >= 0 || done ? next.replace(/\s+$/, '') : next;
  }
  meta(): Meta {
    const cut = this.raw.indexOf('@@');
    const none: Meta = { heard: '', screen: false, askTeam: '', unknown: false, voice: '', skip: false };
    if (cut < 0) return none;
    const body = this.raw.slice(cut + 2); const a = body.indexOf('{'); const b = body.lastIndexOf('}');
    if (a < 0 || b <= a) return none;
    try {
      const j = JSON.parse(body.slice(a, b + 1)) as Record<string, unknown>;
      const s = (v: unknown, n: number) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
      return { heard: s(j.heard, 2000), screen: j.screen === true, askTeam: s(j.ask_team, 600), unknown: j.unknown === true, voice: s(j.voice, 20), skip: j.skip === true };
    } catch { return none; }
  }
}
export interface Meta { heard: string; screen: boolean; askTeam: string; unknown: boolean; voice: string; skip: boolean }

const END = /[.!?…።፧፨]+["”’)]*(?=\s|$)/g;
/** Hands out pieces to be spoken as early as possible: the first sentence at once, then larger pieces (fewer requests). */
export class Speaker {
  private from = 0; private n = 0;
  next(text: string, done: boolean): string[] {
    const out: string[] = [];
    for (;;) {
      const rest = text.slice(this.from);
      const min = this.n === 0 ? 18 : 160;
      let cut = -1; END.lastIndex = 0;
      for (let m = END.exec(rest); m; m = END.exec(rest)) { const e = m.index + m[0].length; if (e >= min) { cut = e; break; } }
      if (cut < 0) break;
      out.push(rest.slice(0, cut).trim()); this.from += cut; this.n++;
    }
    if (done) { const rest = text.slice(this.from).trim(); this.from = text.length; if (rest) { out.push(rest); this.n++; } }
    return out.filter(Boolean);
  }
}

/** The same question written a little differently has the same key. */
export const sameQuestion = (q: string) => q.toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}\s%]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 240);

/** Raw 16-bit mono samples → a WAV file any phone can play. */
export function wav(pcm: Uint8Array, rate: number): Uint8Array {
  const h = new DataView(new ArrayBuffer(44)); const t = (o: number, s: string) => { for (let i = 0; i < s.length; i++) h.setUint8(o + i, s.charCodeAt(i)); };
  t(0, 'RIFF'); h.setUint32(4, 36 + pcm.length, true); t(8, 'WAVEfmt '); h.setUint32(16, 16, true); h.setUint16(20, 1, true); h.setUint16(22, 1, true);
  h.setUint32(24, rate, true); h.setUint32(28, rate * 2, true); h.setUint16(32, 2, true); h.setUint16(34, 16, true); t(36, 'data'); h.setUint32(40, pcm.length, true);
  const out = new Uint8Array(44 + pcm.length); out.set(new Uint8Array(h.buffer)); out.set(pcm, 44); return out;
}

export const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export function toB64(b: Uint8Array): string { let s = ''; for (let k = 0; k < b.length; k += 0x8000) s += String.fromCharCode(...b.subarray(k, k + 0x8000)); return btoa(s); }
const glue = (l: Uint8Array[]) => { const out = new Uint8Array(l.reduce((n, x) => n + x.length, 0)); let at = 0; for (const x of l) { out.set(x, at); at += x.length; } return out; };
/** Pieces of speech → one file, for apps that can play only one. Null when they do not fit together. */
export function joinClips(clips: { b64: string; mime: string }[]): { b64: string; mime: string } | null {
  if (clips.length < 2) return clips[0] ?? null;
  if (clips.some((c) => c.mime !== clips[0].mime)) return null;
  const raw = clips.map((c) => fromB64(c.b64));
  if (clips[0].mime === 'audio/mpeg') return { b64: toB64(glue(raw)), mime: 'audio/mpeg' };
  if (!/wav/.test(clips[0].mime)) return null;
  const rate = new DataView(raw[0].buffer).getUint32(24, true);
  const body = raw.map((b) => { for (let i = 12; i + 8 <= b.length;) { const n = new DataView(b.buffer).getUint32(i + 4, true); if (b[i] === 100 && b[i + 1] === 97 && b[i + 2] === 116) return b.subarray(i + 8, Math.min(b.length, i + 8 + n)); i += 8 + n + (n % 2); } return b.subarray(44); });
  return { b64: toB64(wav(glue(body), rate)), mime: 'audio/wav' };
}

/** US dollars per million tokens (Google price list, standard tier, from 1 January 2027 for speech). */
const PRICE: [RegExp, number, number][] = [[/flash-lite-tts/, 1, 12], [/tts/, 1, 20], [/3\.5-flash-lite/, 0.3, 2.5], [/3\.1-flash-lite/, 0.25, 1.5], [/2\.5-flash-lite/, 0.1, 0.4], [/./, 0.5, 3]];
export function cost(model: string, input: number, output: number): number { const p = PRICE.find(([r]) => r.test(model))!; return (input * p[1] + output * p[2]) / 1e6; }
