// Small pictures of the video for the timeline.
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import * as VideoThumbnails from 'expo-video-thumbnails';

const kept = new Map<string, Record<number, string>>();
export interface Film { step: number; at: (sec: number) => string | undefined }

async function web(uri: string, times: number[], put: (i: number, u: string) => void, live: () => boolean) {
  const v = document.createElement('video'); v.crossOrigin = 'anonymous'; v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = uri;
  await new Promise<void>((ok, bad) => { v.onloadeddata = () => ok(); v.onerror = () => bad(new Error('no picture')); });
  const c = document.createElement('canvas'); c.width = 90; c.height = 160; const g = c.getContext('2d')!;
  for (let i = 0; i < times.length && live(); i++) {
    v.currentTime = Math.min(times[i], Math.max(0, v.duration - 0.05));
    await new Promise<void>((ok) => { v.onseeked = () => ok(); setTimeout(ok, 2500); });
    const k = Math.max(90 / v.videoWidth, 160 / v.videoHeight); g.drawImage(v, (90 - v.videoWidth * k) / 2, (160 - v.videoHeight * k) / 2, v.videoWidth * k, v.videoHeight * k);
    put(i, c.toDataURL('image/jpeg', 0.6));
  }
  v.removeAttribute('src'); v.load();
}
export function useFilm(uri: string | null, dur: number): Film {
  const n = Math.max(1, Math.min(40, Math.ceil(dur / 1.2))); const step = dur > 0 ? dur / n : 1;
  const key = `${uri}|${n}`;
  const [, redraw] = useState(0);
  useEffect(() => {
    if (!uri || dur <= 0) return undefined;
    let on = true; const have = kept.get(key) ?? {}; kept.set(key, have);
    if (kept.size > 4) kept.delete(kept.keys().next().value as string);
    const times = Array.from({ length: n }, (_, i) => (i + 0.4) * step).filter((_, i) => !have[i]);
    const index = Array.from({ length: n }, (_, i) => i).filter((i) => !have[i]);
    const put = (i: number, u: string) => { have[index[i]] = u; if (on) redraw((x) => x + 1); };
    void (async () => {
      if (Platform.OS === 'web') { await web(uri, times, put, () => on); return; }
      for (let i = 0; i < times.length && on; i++) { try { put(i, (await VideoThumbnails.getThumbnailAsync(uri, { time: Math.round(times[i] * 1000), quality: 0.3 })).uri); } catch { /* this one stays grey */ } }
    })().catch(() => undefined);
    return () => { on = false; };
  }, [key, dur]); // eslint-disable-line react-hooks/exhaustive-deps
  return { step, at: (sec) => { const h = kept.get(key); if (!h) return undefined; const i = Math.max(0, Math.min(n - 1, Math.floor(sec / step))); for (let d = 0; d < n; d++) { if (h[i - d]) return h[i - d]; if (h[i + d]) return h[i + d]; } return undefined; } };
}
