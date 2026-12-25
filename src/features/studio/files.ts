// Files the renderer needs on the phone: the other video of a duet, music, photos.
import * as FileSystem from 'expo-file-system/legacy';
import { supabase } from '../../lib/supabase';

export const streamUid = (url: string) => url.match(/(?:videodelivery\.net|cloudflarestream\.com)\/([a-f0-9]{32})/)?.[1] ?? null;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** MP4 address of a Stream video. Waits until Cloudflare has made the file (up to 3 minutes). */
export async function streamFile(uid: string, stop?: () => boolean, onPct?: (p: number) => void): Promise<string> {
  for (let i = 0; i < 90; i++) {
    if (stop?.()) throw new Error('Cancelled');
    const { data, error } = await supabase.functions.invoke('stream-download', { body: { uid } });
    if (error || !data?.status) throw new Error(data?.error || error?.message || 'Could not prepare the video');
    if (data.status === 'ready' && data.url) return data.url as string;
    if (data.status === 'error') throw new Error('The video could not be prepared');
    onPct?.(data.percent ?? 0);
    await sleep(2000);
  }
  throw new Error('Preparing the video took too long. Please try again.');
}

/** A file address that opens like any video file (no playlist). */
export async function asFile(url: string): Promise<string> { const id = streamUid(url); return id ? streamFile(id) : url; }

const kept = new Map<string, Promise<string>>();
/** Local copy of a web file; the same address is loaded only once per app start. */
export function toLocal(url: string, ext: string): Promise<string> {
  if (!/^https?:/.test(url)) return Promise.resolve(url);
  let p = kept.get(url);
  if (!p) {
    p = (async () => {
      const src = await asFile(url);
      const to = `${FileSystem.cacheDirectory}bee-f-${Date.now()}-${Math.round(Math.random() * 1e6)}.${src.match(/\.([a-z0-9]{3,4})(?:\?|$)/i)?.[1] ?? ext}`;
      // Weak lines and busy servers: a few tries before giving up on the whole video.
      for (let n = 0; ; n++) {
        const r = await FileSystem.downloadAsync(src, to).catch((e: Error) => ({ status: 0, uri: '', why: e.message }));
        if (r.status === 200) return r.uri;
        if (n >= 3 || (r.status >= 400 && r.status < 500)) throw new Error(r.status ? `File not available (HTTP ${r.status})` : 'No connection. Please try again.');
        await sleep(1500 * (n + 1));
      }
    })();
    p.catch(() => kept.delete(url));
    kept.set(url, p);
  }
  return p;
}
