// One gift video over the network, on the phone: kept in the cache folder.
import * as FileSystem from 'expo-file-system/legacy';
import type { GiftFetch } from './giftFile';

const DIR = `${FileSystem.cacheDirectory}gift-videos/`;
export const kept = async (name: string) => { const f = await FileSystem.getInfoAsync(`${DIR}${name}.mp4`); return f.exists && f.size > 0 ? f.uri : null; };
export const slowLine = () => true; // unknown until something was loaded: start with the light file
export const fetchGift: GiftFetch = async (url, name, onBytes, ctl) => {
  await FileSystem.makeDirectoryAsync(DIR, { intermediates: true }).catch(() => undefined);
  const to = `${DIR}${name}.mp4`; const part = `${to}.part`; let stopped = false;
  const job = FileSystem.createDownloadResumable(url, part, {}, (p) => onBytes(p.totalBytesWritten, Math.max(0, p.totalBytesExpectedToWrite)));
  const halt = new Promise<never>((_, no) => { ctl.stop = () => { stopped = true; void job.cancelAsync().catch(() => undefined); no(new Error('stopped')); }; });
  const r = await Promise.race([job.downloadAsync(), halt]);
  if (stopped || !r || r.status !== 200 || !/video|octet/.test(String(r.headers['Content-Type'] ?? r.headers['content-type'] ?? 'video'))) throw new Error(`gift video ${r?.status}`);
  await FileSystem.moveAsync({ from: part, to }); // only whole files get the final name
  return to;
};
