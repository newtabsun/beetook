import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';

/** One finished video, see StudioRender.kt. Built by src/features/studio/render.ts. */
export interface StudioSpec {
  w: number; h: number; fps: number; dur: number; bitrate: number;
  /** Drawing list (bake.ts), base64 of 32-bit floats. */ frames: string;
  bitmaps: string[];
  look: { b: number; c: number; s: number; tint: number[]; vignette: number };
  video: { uri: string; audio: boolean; clips: { s: number; e: number; sp: number; vol: number }[] } | null;
  duet: { uri: string; vol: number } | null;
  music: { uri: string; start: number; vol: number; loop: boolean; fade: number; max?: number } | null;
}
export interface MediaFacts { w: number; h: number; sec: number; audio: boolean }
export type JoinPart = { uri: string; photo?: boolean; sec?: number };
interface Native {
  compress(uri: string, bitrate: number): Promise<string>;
  studio?(spec: StudioSpec): Promise<string>;
  cancelStudio?(): void;
  join?(parts: JoinPart[]): Promise<{ uri: string; lengths: number[] }>;
  loudness?(uri: string, maxSec: number): Promise<{ rate: number; all: string; low: string }>;
  facts?(uri: string): Promise<MediaFacts>;
  saveToGallery?(path: string, mime: string): Promise<string>;
  openUri?(uri: string, mime: string): Promise<boolean>;
  addListener?(ev: 'onRenderProgress', f: (e: { pct: number }) => void): { remove(): void };
}
const native = Platform.OS === 'android' ? requireOptionalNativeModule<Native>('MediaCompress') : null;

/** Android-only Media3 compression (≤1080p, ~4 Mbps). Returns the original URI on any failure or other platforms. */
export async function compressVideo(uri: string): Promise<string> {
  if (!native) return uri;
  // ~2.5 Mbps: roughly 720p quality, about 3× smaller than before → faster uploads and playback.
  try { return await native.compress(uri, 2_500_000); } catch { return uri; }
}

/** Android-only low-bitrate copy (~700 kbps) for weak networks. Returns the original URI on failure. */
export async function compressVideoLow(uri: string): Promise<string> {
  if (!native) return uri;
  try { return await native.compress(uri, 700_000); } catch { return uri; }
}

const need = <T,>(f: T | undefined | null): T => { if (!f) throw new Error('This needs the latest Android app'); return f; };
async function withProgress<T>(run: () => Promise<T>, onPct?: (pct: number) => void): Promise<T> {
  const sub = onPct ? native?.addListener?.('onRenderProgress', (e) => onPct(e.pct)) : undefined;
  try { return await run(); } finally { sub?.remove(); }
}
export const canRender = !!native?.studio;
/** Android: draws the edited post into one MP4. Rejects with the real reason. */
export const renderStudio = (spec: StudioSpec, onPct?: (pct: number) => void) => withProgress(() => { need(native?.studio); return native!.studio!(spec); }, onPct);
export const cancelStudio = () => { try { native?.cancelStudio?.(); } catch { /* nothing runs */ } };
/** Android: several videos and photos become one video. */
export const joinMedia = (parts: JoinPart[], onPct?: (pct: number) => void) => withProgress(() => { need(native?.join); return native!.join!(parts); }, onPct);
export const mediaFacts = (uri: string) => { need(native?.facts); return native!.facts!(uri); };
export const mediaLoudness = (uri: string, maxSec: number) => { need(native?.loudness); return native!.loudness!(uri, maxSec); };

/** Android: MediaStore insert into Pictures/BeeTook or Movies/BeeTook; returns content:// URI. */
export async function saveToMediaStore(path: string, mime: string): Promise<string> {
  if (!native?.saveToGallery) throw new Error('Gallery save needs the latest Android app');
  return native.saveToGallery(path, mime);
}
/** Android: opens a content:// URI in the default viewer/player (ACTION_VIEW + read grant). */
export async function openMediaUri(uri: string, mime: string): Promise<void> {
  if (!native?.openUri) throw new Error('Open needs the latest Android app');
  await native.openUri(uri, mime);
}
