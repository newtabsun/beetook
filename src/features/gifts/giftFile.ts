// Gift videos: in the phone app they are built in. Anything else (the browser, gifts newer than the app) is loaded once, whole,
// before it plays, and then kept for good. A cut line never starts over: the next try goes on where the last one stopped.
import { useEffect, useState } from 'react';
import { giftVideo, type GiftArt } from '../../lib/gifts';
import { fetchGift, kept } from './giftFetch';

/** One try to load the rest of a file. Throws 'missing' when there is no such file. */
export type GiftFetch = (url: string, name: string, onBytes: (got: number, total: number) => void, cut: (stop: () => void) => void) => Promise<string>;
const STILL_MS = 15_000; // nothing arrives for so long: cut and go on with a new request
const VIEWER_MS = 180_000; // a gift somebody else sent is worth waiting for, but not for ever
interface Job { file: Promise<string>; part: number; users: Set<(part: number) => void>; quit: () => void }
const jobs = new Map<string, Job>(); const here = new Set<string>();
const sleep = (ms: number) => new Promise<void>((ok) => { setTimeout(ok, ms); });

function begin(art: GiftArt): Job {
  let over = false; let stop: (() => void) | null = null;
  const j: Job = { part: 0, users: new Set(), quit: () => { over = true; stop?.(); }, file: Promise.resolve('') };
  j.file = (async () => {
    const have = await kept(art.src).catch(() => null); if (have) return have;
    let wait = 300; let missing = 0;
    for (;;) {
      if (over) throw new Error('not needed any more');
      let last = Date.now(); const watch = setInterval(() => { if (Date.now() - last > STILL_MS) { last = Date.now(); stop?.(); } }, 1000);
      try {
        return await fetchGift(giftVideo(art), art.src, (got, total) => { last = Date.now(); wait = 300; if (total) { j.part = got / total; j.users.forEach((f) => f(j.part)); } }, (f) => { stop = f; });
      } catch (e) { if (String(e).includes('missing') && ++missing >= 3) throw e; } finally { clearInterval(watch); stop = null; }
      if (!over) await sleep(wait); wait = Math.min(wait * 1.8, 4000);
    }
  })();
  const end = () => { if (jobs.get(art.src) === j) jobs.delete(art.src); };
  j.file.then(() => { here.add(art.src); end(); }, end);
  return j;
}
/** Everybody who needs the file joins the same job; when the last one leaves it stops (what has arrived stays). */
function join(art: GiftArt, onPart: (part: number) => void) {
  let j = jobs.get(art.src); if (!j) { j = begin(art); jobs.set(art.src, j); }
  const job = j; job.users.add(onPart); if (job.part) onPart(job.part);
  return { file: job.file, leave: () => { if (job.users.delete(onPart) && !job.users.size && jobs.get(art.src) === job) { jobs.delete(art.src); job.quit(); } } };
}
export function giftFile(art: GiftArt, onPart: (part: number) => void = () => undefined): Promise<string> {
  const use = join(art, (n) => onPart(n));
  return new Promise<string>((ok, no) => {
    const t = setTimeout(() => { use.leave(); no(new Error('too late')); }, VIEWER_MS);
    use.file.then((u) => { clearTimeout(t); ok(u); }, (e) => { clearTimeout(t); no(e as Error); });
  });
}
/** For the gift box: loads the picked gift; it can be sent once this is ready. Another pick or closing the box stops the loading. */
export function useGiftReady(art: GiftArt | null | undefined): { ready: boolean; part: number } {
  const src = art?.video ? art.src : null; const [at, setAt] = useState<{ src: string | null; ready: boolean; part: number }>({ src: null, ready: false, part: 0 });
  useEffect(() => {
    if (!src || here.has(src)) return undefined;
    let on = true; let again: ReturnType<typeof setTimeout> | undefined; let leave = () => undefined as void;
    const go = () => {
      const use = join({ src } as GiftArt, (n) => { if (on) setAt({ src, ready: false, part: n }); }); leave = use.leave;
      use.file.then(() => { if (on) setAt({ src, ready: true, part: 1 }); }, () => { if (on) again = setTimeout(go, 4000); });
    };
    go();
    return () => { on = false; clearTimeout(again); leave(); };
  }, [src]);
  if (!src || here.has(src)) return { ready: true, part: 1 };
  return at.src === src ? at : { ready: false, part: 0 };
}
