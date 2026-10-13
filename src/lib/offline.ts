// Remembers progressive (MP4) videos that already played on this device; the player keeps them in its disk
// cache, so they can be watched again without a connection ("Watch downloaded videos").
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';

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
