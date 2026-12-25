// Gift videos on the phone: loaded once, kept in the cache folder. Two requests for the same file share one download.
import * as FileSystem from 'expo-file-system/legacy';
import { giftVideo, type GiftArt } from '../../lib/gifts';

const DIR = `${FileSystem.cacheDirectory}gift-videos/`;
const loading = new Map<string, Promise<string>>();
export function giftFile(art: GiftArt): Promise<string> {
  let p = loading.get(art.src);
  if (!p) {
    p = (async () => {
      const to = `${DIR}${art.src}.mp4`; const have = await FileSystem.getInfoAsync(to);
      if (have.exists && have.size > 0) return to;
      await FileSystem.makeDirectoryAsync(DIR, { intermediates: true }).catch(() => undefined);
      const part = `${to}.part`; const r = await FileSystem.downloadAsync(giftVideo(art), part);
      if (r.status !== 200 || !/video|octet/.test(String(r.headers['Content-Type'] ?? r.headers['content-type'] ?? 'video'))) throw new Error(`gift video ${r.status}`);
      await FileSystem.moveAsync({ from: part, to }); // only whole files get the final name
      return to;
    })();
    p.catch(() => loading.delete(art.src)); loading.set(art.src, p);
  }
  return p;
}
/** Loads ahead, as soon as somebody picks the gift. */
export function warmGiftFile(art: GiftArt) { void giftFile(art).catch(() => undefined); }
