// Gift videos in the browser: kept in the browser's own storage for good, handed to the player from memory.
import { giftVideo, type GiftArt } from '../../lib/gifts';
import type { GiftFetch } from './giftFile';

const SHELF = 'gift-videos'; const KEEP = 6;
const blobs = new Map<string, string>(); const begun = new Map<string, { parts: BlobPart[]; got: number; total: number }>();
const shelf = async () => { try { return typeof caches === 'undefined' ? null : await caches.open(SHELF); } catch { return null; } };
function hand(name: string, b: Blob) {
  const uri = URL.createObjectURL(b); blobs.set(name, uri);
  if (blobs.size > KEEP) { const [old, u] = blobs.entries().next().value as [string, string]; blobs.delete(old); setTimeout(() => URL.revokeObjectURL(u), 60_000); }
  return uri;
}
export async function kept(name: string): Promise<string | null> {
  const now = blobs.get(name); if (now) return now;
  const r = await (await shelf())?.match(giftVideo({ src: name } as GiftArt)); if (!r) return null;
  const b = await r.blob(); return b.size ? hand(name, b) : null;
}
export async function forget(name: string) { blobs.delete(name); await (await shelf())?.delete(giftVideo({ src: name } as GiftArt)); }
export const fetchGift: GiftFetch = async (url, name, onBytes, cut) => {
  const stop = new AbortController(); cut(() => stop.abort());
  const s = begun.get(name) ?? { parts: [], got: 0, total: 0 }; begun.set(name, s);
  const r = await fetch(url, { signal: stop.signal, cache: 'no-store', headers: s.got ? { Range: `bytes=${s.got}-` } : {} });
  if (r.status === 416) { begun.delete(name); throw new Error('start over'); }
  if (!r.ok || !r.body || !/video/.test(r.headers.get('content-type') ?? '')) throw new Error(r.status < 500 && r.status !== 429 ? 'missing' : `status ${r.status}`);
  if (r.status !== 206) { s.parts = []; s.got = 0; s.total = Number(r.headers.get('content-length')) || 0; } // the whole file from the start
  const reader = r.body.getReader();
  for (;;) { const { done, value } = await reader.read(); if (done) break; s.parts.push(value as unknown as BlobPart); s.got += value.length; onBytes(s.got, s.total); }
  if (s.total && s.got !== s.total) { if (s.got > s.total) begun.delete(name); throw new Error('cut short'); }
  const b = new Blob(s.parts, { type: 'video/mp4' }); begun.delete(name);
  void shelf().then((c) => c?.put(url, new Response(b, { headers: { 'Content-Type': 'video/mp4', 'Content-Length': String(b.size) } }))).then(() => { if (!/firefox/i.test(navigator.userAgent)) void navigator.storage?.persist?.(); }).catch(() => undefined); // (Firefox would ask)
  return hand(name, b);
};
