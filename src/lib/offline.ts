// Remembers progressive (MP4) videos that already played on this device; the player keeps them in its disk
// cache, so they can be watched again without a connection ("Watch downloaded videos").
// Also owns the media cache size limit and the "Clear cache" action.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Image as ExpoImage } from 'expo-image';
import { clearVideoCacheAsync, getCurrentVideoCacheSize, setVideoCacheSizeAsync } from 'expo-video';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

const KEY = 'beetook_played_v1';
const MAX = 200;
let played: string[] = [];
void AsyncStorage.getItem(KEY).then((v) => { if (v) played = JSON.parse(v) as string[]; }).catch(() => undefined);

export const isCacheable = (uri: string) => /^https?:/.test(uri) && !/\.m3u8/.test(uri);

export function markPlayed(uri: string) {
  if (!isCacheable(uri) || played.includes(uri)) return;
  played = [uri, ...played].slice(0, MAX);
  void AsyncStorage.setItem(KEY, JSON.stringify(played)).catch(() => undefined);
}
export const isPlayed = (uri?: string) => !!uri && played.includes(uri);
export const hasPlayed = () => played.length > 0;

let only = false;
const subs = new Set<(v: boolean) => void>();
export function setDownloadedOnly(v: boolean) { only = v; subs.forEach((f) => f(v)); }
export function useDownloadedOnly(): boolean {
  const [v, setV] = useState(only);
  useEffect(() => { subs.add(setV); setV(only); return () => { subs.delete(setV); }; }, []);
  return v;
}

/** Disk space the video player may use for cached MP4s (oldest entries are evicted first). */
export const VIDEO_CACHE_BYTES = 300 * 1024 * 1024;
const native = Platform.OS !== 'web';

/** Applies the cache limit. Must run before the first video player is created (app start). */
export function initMediaCache() {
  if (!native) return;
  void setVideoCacheSizeAsync(VIDEO_CACHE_BYTES).catch(() => undefined);
}

/** Current size of the video cache in bytes (0 on web or when unknown). */
export function videoCacheBytes(): number {
  if (!native) return 0;
  try { return getCurrentVideoCacheSize(); } catch { return 0; }
}

/** Clears cached videos and images; previously watched videos then need a connection again. */
export async function clearMediaCache(): Promise<void> {
  played = [];
  setDownloadedOnly(false);
  await AsyncStorage.removeItem(KEY).catch(() => undefined);
  if (native) await clearVideoCacheAsync().catch(() => undefined);
  await Promise.all([ExpoImage.clearDiskCache(), ExpoImage.clearMemoryCache()]).catch(() => undefined);
}
