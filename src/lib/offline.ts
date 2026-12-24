// Videos that can be watched again without a connection. The player keeps every downloaded piece in its disk cache; a video is
// listed here once ALL of it arrived, together with the exact address (quality) that was cached and the post itself, so the
// feed can show it again after the app was closed. Also owns the 1 GB media cache budget, its meter and "Clear cache".
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Image as ExpoImage } from 'expo-image';
import { Directory, Paths, type File } from 'expo-file-system';
import { clearVideoCacheAsync, getCurrentVideoCacheSize, setVideoCacheSizeAsync } from 'expo-video';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import type { Post } from './api';
import { storedUserId } from './storedSession';

const KEY = 'beetook_offline_v2';
const MAX = 150;
type Saved = { base: string; play: string; at: number; post?: Post };
let saved: Saved[] = [];
let owner = 'guest';
let loaded = false;
const libSubs = new Set<() => void>();
const baseOf = (uri: string) => (/videodelivery\.net/.test(uri) ? uri.split('?')[0] : uri);

/** Reads the list of the person signed in on this phone (friends-only videos must not show up for the next account). */
export async function loadSaved(): Promise<void> {
  owner = (await storedUserId()) ?? 'guest';
  try {
    const v = await AsyncStorage.getItem(`${KEY}:${owner}`);
    const old = v ? JSON.parse(v) as Saved[] : [];
    saved = [...saved, ...old.filter((x) => !saved.some((y) => y.base === x.base))];
  } catch { /* start empty */ }
  loaded = true;
  libSubs.forEach((f) => f());
}
let saveT: ReturnType<typeof setTimeout> | null = null;
function store() {
  libSubs.forEach((f) => f());
  if (saveT) return;
  saveT = setTimeout(() => { saveT = null; void AsyncStorage.setItem(`${KEY}:${owner}`, JSON.stringify(saved)).catch(() => undefined); }, 400);
}

/** Android caches HLS too (Stream videos are HLS). iPhone caches plain files only; browsers manage their own cache. */
export const isCacheable = (uri: string) => /^https?:/.test(uri) && (Platform.OS === 'android' || (Platform.OS !== 'web' && !/\.m3u8/.test(uri)));

/** One source shape for feed, preload and warm-up players so they all share the same disk cache entry. */
export const playerSource = (uri: string): string | { uri: string; useCaching: boolean } =>
  !/^https?:/.test(uri) || (Platform.OS !== 'android' && /\.m3u8/.test(uri)) ? uri : { uri, useCaching: true };

/** The post behind the video on screen, remembered so it can be listed when the video is complete. */
const posts = new Map<string, Post>();
export function rememberPost(p: Post) {
  if (p.kind !== 'video' || !p.media_urls[0]) return;
  if (posts.size > 80) posts.delete(posts.keys().next().value as string);
  posts.set(baseOf(p.media_urls[0]), p);
}

/** All of this video is on the phone now, in the quality of `play`. */
export function markSaved(uri: string, play: string) {
  if (!isCacheable(play)) return;
  const base = baseOf(uri);
  const had = saved.find((x) => x.base === base);
  const post = posts.get(base) ?? had?.post;
  if (had && had.play === play && (had.post || !post) && saved[0] === had) return;
  saved = [{ base, play, at: Date.now(), post }, ...saved.filter((x) => x !== had)].slice(0, MAX);
  store();
}
/** The phone removed (part of) it to make room: it failed to play without internet. */
export function forgetSaved(uri: string) {
  const base = baseOf(uri);
  if (!saved.some((x) => x.base === base)) return;
  saved = saved.filter((x) => x.base !== base);
  store();
}
/** The cached address of a video that is complete on this phone. */
export const savedAddress = (uri: string): string | null => saved.find((x) => x.base === baseOf(uri))?.play ?? null;
export const isPlayed = (uri?: string) => !!uri && !!savedAddress(uri);
/** Posts that can be watched without internet, last watched first. */
export const savedPosts = (): Post[] => saved.flatMap((x) => (x.post ? [x.post] : []));
export const savedReady = () => loaded;
export function useSavedPosts(): Post[] {
  const [v, setV] = useState(savedPosts);
  useEffect(() => { const f = () => setV(savedPosts()); libSubs.add(f); f(); return () => { libSubs.delete(f); }; }, []);
  return v;
}

/** Total disk budget for cached media, shown in Settings as "used / 1 GB". */
export const CACHE_LIMIT_BYTES = 1024 * 1024 * 1024;
/** expo-image (Glide on Android) caps its own disk cache at 250 MB; videos get the rest of the 1 GB. */
const IMAGE_CACHE_BYTES = 250 * 1024 * 1024;
/** Disk space the video player may use for cached MP4s (oldest entries are evicted first). */
export const VIDEO_CACHE_BYTES = CACHE_LIMIT_BYTES - IMAGE_CACHE_BYTES;
const native = Platform.OS !== 'web';
const IMAGE_CACHE_DIR = 'image_manager_disk_cache';

function folderBytes(dir: Directory): number {
  let n = 0;
  for (const x of dir.list()) n += x instanceof Directory ? folderBytes(x) : (x as File).size ?? 0;
  return n;
}

/** Bytes currently used by cached videos + images (web: the app's browser storage). */
export async function mediaCacheBytes(): Promise<number> {
  if (!native) {
    try { return (await navigator.storage?.estimate?.())?.usage ?? 0; } catch { return 0; }
  }
  let n = 0;
  try { n += getCurrentVideoCacheSize(); } catch { /* unknown */ }
  try { const d = new Directory(Paths.cache, IMAGE_CACHE_DIR); if (d.exists) n += folderBytes(d); } catch { /* no image cache yet */ }
  return n;
}

/** Applies the cache limit. Must run before the first video player is created (app start). */
export function initMediaCache() {
  void loadSaved();
  if (!native) return;
  void setVideoCacheSizeAsync(VIDEO_CACHE_BYTES).catch(() => undefined);
}


/** Clears cached videos and images; previously watched videos then need a connection again. */
export async function clearMediaCache(): Promise<boolean> {
  let ok = true;
  if (native) {
    // The player refuses to clear while a video player is alive: retry briefly until it is released.
    ok = false;
    for (let i = 0; i < 4 && !ok; i++) {
      ok = await clearVideoCacheAsync().then(() => true, () => false);
      if (!ok) await new Promise((r) => setTimeout(r, 400));
    }
  }
  await Promise.all([ExpoImage.clearDiskCache(), ExpoImage.clearMemoryCache()]).catch(() => undefined);
  if (!native && typeof caches !== 'undefined') {
    try { const keys = await caches.keys(); await Promise.all(keys.map((k) => caches.delete(k))); } catch { /* unsupported */ }
  }
  // The list goes only when the files are gone, otherwise videos that still play would vanish from it.
  if (ok) { saved = []; store(); }
  return ok;
}
