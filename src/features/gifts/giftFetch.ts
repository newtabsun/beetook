// Gift videos on the phone: built into the app; gifts that are newer than the app are loaded once and stay in the app's own folder.
import { Asset } from 'expo-asset';
import * as FileSystem from 'expo-file-system/legacy';
import { BUNDLE } from './giftBundle';
import type { GiftFetch } from './giftFile';

const DIR = `${FileSystem.documentDirectory}gift-videos/`;
const size = async (p: string) => { const f = await FileSystem.getInfoAsync(p); return f.exists ? f.size : 0; };
export async function kept(name: string): Promise<string | null> {
  if (BUNDLE[name]) { const a = Asset.fromModule(BUNDLE[name]); await a.downloadAsync(); if (a.localUri) return a.localUri; } // copies it out of the app, no network
  const to = `${DIR}${name}.mp4`; return (await size(to)) ? to : null;
}
export async function forget(name: string) { if (!BUNDLE[name]) await FileSystem.deleteAsync(`${DIR}${name}.mp4`, { idempotent: true }); }
export const fetchGift: GiftFetch = async (url, name, onBytes, cut) => {
  await FileSystem.makeDirectoryAsync(DIR, { intermediates: true }).catch(() => undefined);
  const to = `${DIR}${name}.mp4`; const part = `${to}.part`; const had = await size(part);
  const job = FileSystem.createDownloadResumable(url, part, {}, (p) => onBytes(p.totalBytesWritten, Math.max(0, p.totalBytesExpectedToWrite)), had ? String(had) : undefined);
  const halt = new Promise<never>((_, no) => { cut(() => { void job.pauseAsync().catch(() => undefined); no(new Error('stopped')); }); });
  const r = await Promise.race([had ? job.resumeAsync() : job.downloadAsync(), halt]);
  if (!r) throw new Error('stopped');
  const type = String(r.headers['Content-Type'] ?? r.headers['content-type'] ?? 'video');
  if (r.status !== (had ? 206 : 200) || !/video|octet/.test(type)) { await FileSystem.deleteAsync(part, { idempotent: true }); throw new Error(r.status === 404 || !/video|octet/.test(type) ? 'missing' : `status ${r.status}`); }
  await FileSystem.moveAsync({ from: part, to }); // only whole files get the final name
  return to;
};
