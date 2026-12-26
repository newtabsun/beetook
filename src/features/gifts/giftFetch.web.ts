// One gift video over the network, in the browser: a single request, kept as a blob so the player never loads it a second time.
import type { GiftFetch } from './giftFile';

const blobs = new Map<string, string>(); const KEEP = 8;
export const kept = (name: string) => Promise.resolve(blobs.get(name) ?? null);
export const slowLine = () => {
  const c = (navigator as { connection?: { downlink?: number; saveData?: boolean; effectiveType?: string } }).connection;
  return !c || !!c.saveData || (c.effectiveType ?? '4g') !== '4g' || (c.downlink ?? 10) < 6;
};
export const fetchGift: GiftFetch = async (url, name, onBytes, ctl) => {
  const stop = new AbortController(); ctl.stop = () => stop.abort();
  const ask = (cache: RequestCache) => fetch(url, { signal: stop.signal, cache });
  const isVideo = (r: Response) => r.ok && /video/.test(r.headers.get('content-type') ?? '');
  let r = await ask('default'); if (!isVideo(r)) r = await ask('reload'); // a page kept by mistake under this address
  if (!isVideo(r) || !r.body) throw new Error(`gift video ${r.status}`);
  const total = Number(r.headers.get('content-length')) || 0; const reader = r.body.getReader(); const parts: BlobPart[] = []; let got = 0;
  for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value as unknown as BlobPart); got += value.length; onBytes(got, total); }
  if (total && got < total) throw new Error('gift video cut short');
  const uri = URL.createObjectURL(new Blob(parts, { type: 'video/mp4' })); blobs.set(name, uri);
  if (blobs.size > KEEP) { const [old, u] = blobs.entries().next().value as [string, string]; blobs.delete(old); setTimeout(() => URL.revokeObjectURL(u), 60_000); }
  return uri;
};
