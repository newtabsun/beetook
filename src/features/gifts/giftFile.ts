// Gift videos: loaded once, whole, before they play. A slow line gets the light file (same film, a third of the bytes);
// as long as bytes keep coming we wait for them. Two requests for the same gift share one download.
import { giftVideo, type GiftArt } from '../../lib/gifts';
import { fetchGift, kept, slowLine } from './giftFetch';

export interface Ctl { stop?: () => void }
export type GiftFetch = (url: string, name: string, onBytes: (got: number, total: number) => void, ctl: Ctl) => Promise<string>;
const FAST = 6e6 / 8; // bytes per second from which the full file is worth it
const STILL_MS = 12_000; // nothing arrives for so long: give up
const LONGEST_MS = 60_000;
interface Job { file: Promise<string>; ctl: Ctl; wanted: boolean; hear: Set<(part: number) => void> }
const jobs = new Map<string, Job>(); let speed: number | null = null;

async function load(url: string, name: string, ctl: Ctl, tell: (part: number) => void, tooSlow?: () => void) {
  const t0 = Date.now(); let last = t0; let size = 0;
  const watch = setInterval(() => { const t = Date.now(); if (t - last > STILL_MS || t - t0 > LONGEST_MS) ctl.stop?.(); }, 1000);
  try {
    const uri = await fetchGift(url, name, (got, total) => {
      last = Date.now(); size = got; if (total) tell(got / total); const s = (last - t0) / 1000;
      if (tooSlow && s > 1.2 && total && (total - got) / (got / s) > 2.5) { speed = got / s; tooSlow(); }
    }, ctl);
    const s = (Date.now() - t0) / 1000; if (size > 100_000 && s > 0.12) speed = size / s; // quicker than that came from the cache
    return uri;
  } finally { clearInterval(watch); }
}
async function pick(art: GiftArt, ctl: Ctl, tell: (part: number) => void) {
  const light = `${art.src}-q`; const have = (await kept(art.src)) ?? (await kept(light)); if (have) return have;
  if (speed === null ? !slowLine() : speed > FAST) {
    let changed = false;
    try { return await load(giftVideo(art), art.src, ctl, tell, () => { changed = true; ctl.stop?.(); }); } catch (e) { if (!changed) throw e; }
  }
  return load(giftVideo(art, true), light, ctl, tell);
}
function start(art: GiftArt, wanted: boolean): Job {
  let j = jobs.get(art.src);
  if (!j) {
    const hear = new Set<(part: number) => void>(); const ctl: Ctl = {};
    j = { ctl, wanted, hear, file: pick(art, ctl, (n) => hear.forEach((f) => f(n))) };
    const me = j; jobs.set(art.src, j); const over = () => { if (jobs.get(art.src) === me) jobs.delete(art.src); }; j.file.then(over, over);
  }
  if (wanted) j.wanted = true;
  jobs.forEach((x, k) => { if (k !== art.src && !x.wanted) { jobs.delete(k); x.ctl.stop?.(); } }); // only looked at, not sent: must not hold up this one
  return j;
}
export function giftFile(art: GiftArt, onPart?: (part: number) => void): Promise<string> {
  const j = start(art, true); if (onPart) j.hear.add(onPart); return j.file;
}
/** Loads ahead, as soon as somebody picks the gift. */
export function warmGiftFile(art: GiftArt) { void start(art, false).file.catch(() => undefined); }
