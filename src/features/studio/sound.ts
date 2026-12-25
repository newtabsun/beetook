// Sounds of the editor: list, sound wave and beat.
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { mediaLoudness } from '../../../modules/media-compress';
import { supabase, T } from '../../lib/supabase';
import { measure, waveOf, type Wave } from './beats';
import { asFile, toLocal } from './files';

const waves = new Map<string, Promise<Wave>>();
export function waveFor(url: string): Promise<Wave> {
  let p = waves.get(url);
  if (!p) {
    p = Platform.OS === 'web' ? (async () => {
      const buf = await (await fetch(await asFile(url))).arrayBuffer();
      const ctx = new OfflineAudioContext(1, 1, 22050);
      const a = await ctx.decodeAudioData(buf);
      return measure(Array.from({ length: a.numberOfChannels }, (_, i) => a.getChannelData(i).subarray(0, 180 * a.sampleRate)), a.sampleRate);
    })() : toLocal(url, 'm4a').then((f) => mediaLoudness(f, 180)).then(waveOf);
    p.catch(() => waves.delete(url));
    waves.set(url, p);
  }
  return p;
}
export function useWave(url?: string | null): { wave: Wave | null; busy: boolean } {
  const [s, set] = useState<{ wave: Wave | null; busy: boolean }>({ wave: null, busy: false });
  useEffect(() => {
    if (!url) { set({ wave: null, busy: false }); return undefined; }
    let on = true; set({ wave: null, busy: true });
    waveFor(url).then((wave) => { if (on) set({ wave, busy: false }); }, () => { if (on) set({ wave: null, busy: false }); });
    return () => { on = false; };
  }, [url]);
  return s;
}
export interface SoundRow { id: string; title: string; audio_url: string; use_count: number }
/** Sounds people on Bee Took already use; the same song only once. */
export async function listSounds(q: string): Promise<SoundRow[]> {
  let r = supabase.from(T.sounds).select('id,title,audio_url,use_count').order('use_count', { ascending: false }).limit(80);
  if (q.trim()) r = r.ilike('title', `%${q.trim().replace(/[%_]/g, '')}%`);
  const { data, error } = await r;
  if (error) throw new Error(error.message);
  const seen = new Set<string>();
  return ((data ?? []) as SoundRow[]).filter((x) => { const k = /^(song|audio)\.\w+$/i.test(x.title) ? x.audio_url : x.title; if (!x.audio_url || seen.has(k)) return false; seen.add(k); return true; });
}
export const niceTitle = (t: string) => t.replace(/\.(mp3|m4a|aac|wav|ogg|webm|mp4)$/i, '').replace(/_+/g, ' ').trim() || 'Sound';
