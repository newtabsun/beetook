// In-app post download: always ONE playable video with everything the feed shows, saved to the gallery, with a % overlay.
// Finished file on the server → that file. Post whose edit is only stored as data (made on the web, older posts, photos) → drawn
// now, on the phone (render.ts) or in the browser (webRender.ts).
import * as FileSystem from 'expo-file-system/legacy';
import type * as MediaLibraryT from 'expo-media-library';
// Loaded lazily: the native module does not exist on web and throws at import time.
const ml = (): typeof MediaLibraryT => require('expo-media-library');
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { cancelStudio, openMediaUri, saveToMediaStore } from '../../modules/media-compress';
import type { Post } from './api';
import { notify } from './notify';
import { canRender, renderPost } from '../features/studio/render';
import { renderWeb } from '../features/studio/webRender';
import { isEdited } from '../features/studio/model';
import { streamFile } from '../features/studio/files';

type State = { label: string; pct: number } | null;
let state: State = null;
let cancelFn: (() => void) | null = null;
const subs = new Set<(s: State) => void>();
const set = (s: State) => { state = s; subs.forEach((f) => f(s)); };

const streamUidOf = (p: Post): string | null =>
  (p as Post & { stream_uid?: string | null }).stream_uid ?? p.media_urls[0]?.match(/videodelivery\.net\/([a-f0-9]{32})\//)?.[1] ?? null;

class Cancelled extends Error {}

/** Asks Stream for the MP4 rendition and waits (≤3 min) until it is ready. */
const streamMp4 = (uid: string, isCancelled: () => boolean) => streamFile(uid, isCancelled, (p) => set({ label: 'Preparing video', pct: Math.round(p * 0.3) }))
  .catch((e: Error) => { throw isCancelled() ? new Cancelled() : e; });

/** Checks the saved file is a real MP4/MOV (ftyp box) and not an HLS manifest / HTML / empty file. */
async function assertMp4(uri: string) {
  const info = await FileSystem.getInfoAsync(uri);
  if (!info.exists || !info.size || info.size < 10_000) throw new Error('The downloaded file is empty or incomplete');
  const head = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64, position: 0, length: 12 });
  const bytes = atob(head);
  if (bytes.slice(4, 8) !== 'ftyp') throw new Error('The server did not return a video file');
}

/** JPEG/PNG/WebP magic check for downloaded photos. */
async function assertImage(uri: string) {
  const info = await FileSystem.getInfoAsync(uri);
  if (!info.exists || !info.size || info.size < 1_000) throw new Error('The downloaded photo is empty or incomplete');
  const b = atob(await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64, position: 0, length: 12 }));
  const ok = (b.charCodeAt(0) === 0xff && b.charCodeAt(1) === 0xd8) || b.slice(1, 4) === 'PNG' || b.slice(8, 12) === 'WEBP';
  if (!ok) throw new Error('The server did not return an image file');
}

type Saved = { uri: string; mime: string };
let saved: Saved | null = null;
/** Saves to the gallery. Android: MediaStore first (no permission needed on 10+), expo-media-library fallback.
 *  Success only with a real content/asset URI; every failure carries the failing step. */
async function saveToGallery(uri: string) {
  const mime = /\.mp4$/i.test(uri) ? 'video/mp4' : /\.png$/i.test(uri) ? 'image/png' : 'image/jpeg';
  const errs: string[] = [];
  if (Platform.OS === 'android') {
    try { saved = { uri: await saveToMediaStore(uri, mime), mime }; return; } catch (e) { errs.push((e as Error).message); }
  }
  try {
    await ensurePermission();
    const M = ml();
    const asset = await M.createAssetAsync(uri);
    if (!asset?.id) throw new Error('createAssetAsync returned no asset');
    let out = asset.uri;
    try { const i = await M.getAssetInfoAsync(asset); out = i.localUri || asset.uri; } catch { /* keep asset uri */ }
    try {
      const album = await M.getAlbumAsync('Bee Took');
      if (album) await M.addAssetsToAlbumAsync([asset], album, true); else await M.createAlbumAsync('Bee Took', asset, true);
    } catch { /* album optional */ }
    saved = { uri: out, mime }; return;
  } catch (e) { errs.push(`MediaLibrary: ${(e as Error).message}`); }
  throw new Error(`Save to gallery failed — ${errs.join(' | ')}`);
}

function completed() {
  const s = saved; saved = null;
  if (!s) return notify('Download complete');
  Alert.alert('Completed', 'Saved to your gallery (Bee Took).', [
    { text: 'Close', style: 'cancel' },
    { text: 'Open', onPress: () => { void openMediaUri(s.uri, s.mime).catch((e) => notify('Could not open', (e as Error).message)); } },
  ]);
}

async function ensurePermission() {
  const M = ml();
  let perm = await M.getPermissionsAsync(true);
  if (!perm.granted) perm = await M.requestPermissionsAsync(true);
  if (!perm.granted) throw new Error('Allow photo/video access in Settings to save downloads');
}

/** Runs one download with the shared overlay, cancel button and messages. */
async function job(run: (cancelled: () => boolean, tmp: (ext: string) => string, onStop: (f: () => void) => void) => Promise<void>) {
  let cancelled = false; const files: string[] = []; const stops: (() => void)[] = [];
  cancelFn = () => { cancelled = true; stops.forEach((f) => f()); };
  set({ label: 'Starting', pct: 0 });
  try {
    await run(() => cancelled, (ext) => { const f = `${FileSystem.cacheDirectory}bee-dl-${Date.now()}-${files.length}.${ext}`; files.push(f); return f; }, (f) => stops.push(f));
    if (cancelled) throw new Cancelled();
  } catch (err) {
    if (err instanceof Cancelled || cancelled) notify('Download cancelled');
    else notify('Download failed', (err as Error).message || 'Check your connection and try again');
  } finally {
    if (Platform.OS !== 'web') files.forEach((f) => void FileSystem.deleteAsync(f, { idempotent: true }).catch(() => undefined));
    cancelFn = null; set(null);
  }
}

function saveBlob(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  notify('Download complete');
}

export async function downloadPost(p: Post): Promise<void> {
  if (state) return notify('A download is already running');
  if (p.allow_download === false) return notify('The creator turned off downloads for this post');
  if (!p.media_urls[0]) return notify('Nothing to download');
  const photos = p.kind === 'photos';
  const urls = p.media_urls.filter(Boolean);
  const e = p.edit ?? undefined;
  const show = photos ? urls.length > 1 || !!e?.soundUrl || isEdited(e) : isEdited(e);
  // A stored file of an older version may lack texts, themes or the duet partner: those are drawn again.
  if (e?.dlUid && (photos ? e.v === 2 || Platform.OS !== 'android' : !show)) { await downloadBaked(p, e.dlUid); return; }
  if (show) {
    await job(async (cancelled, _tmp, onStop) => {
      if (Platform.OS === 'web') {
        set({ label: 'Making video', pct: 0 });
        const r = await renderWeb({ kind: p.kind, sources: urls, edit: e }, (n) => set({ label: 'Making video', pct: Math.round(n) }), cancelled);
        saveBlob(r.blob, `beetook-${p.id}.${r.ext}`); return;
      }
      if (!canRender) throw new Error('This edited video can only be saved in the latest Android app');
      onStop(cancelStudio);
      set({ label: 'Preparing video', pct: 1 });
      const out = await renderPost({ kind: p.kind, sources: urls, edit: e }, (n) => set({ label: 'Making video', pct: Math.min(98, Math.round(n)) }));
      try {
        if (cancelled()) throw new Cancelled();
        await assertMp4(out); set({ label: 'Saving', pct: 99 }); await saveToGallery(out);
      } finally { void FileSystem.deleteAsync(out, { idempotent: true }).catch(() => undefined); }
      completed();
    });
    return;
  }
  await job(async (cancelled, tmp, onStop) => {
    if (photos) {
      if (Platform.OS === 'web') { await webDownload(urls[0], `beetook-${p.id}.jpg`, cancelled, true); return; }
      const r = await FileSystem.downloadAsync(urls[0], tmp(urls[0].match(/\.(png|webp|jpe?g)(\?|$)/i)?.[1]?.toLowerCase() ?? 'jpg'));
      if (r.status !== 200) throw new Error(`Download failed (HTTP ${r.status})`);
      await assertImage(r.uri); set({ label: 'Saving', pct: 99 }); await saveToGallery(r.uri); completed(); return;
    }
    const uid = streamUidOf(p);
    const src = uid ? await streamMp4(uid, cancelled) : urls[0];
    if (/\.m3u8(\?|$)/.test(src)) throw new Error('This video is not available as a file yet');
    if (cancelled()) throw new Cancelled();
    if (Platform.OS === 'web') { await webDownload(src, `beetook-${p.id}.mp4`, cancelled); return; }
    const base = uid ? 30 : 0;
    const task = FileSystem.createDownloadResumable(src, tmp('mp4'), {}, ({ totalBytesWritten: w, totalBytesExpectedToWrite: t }) => {
      if (t > 0) set({ label: 'Downloading', pct: Math.min(99, Math.round(base + (w / t) * (100 - base))) });
    });
    onStop(() => void task.cancelAsync().catch(() => undefined));
    const res = await task.downloadAsync();
    if (cancelled() || !res) throw new Cancelled();
    if (res.status !== 200) throw new Error(`Download failed (HTTP ${res.status})`);
    await assertMp4(res.uri); set({ label: 'Saving', pct: 99 }); await saveToGallery(res.uri); completed();
  });
}

/** Finished file on the server: saved exactly as it is. */
const downloadBaked = (p: Post, uid: string) => job(async (cancelled, tmp, onStop) => {
  const src = await streamMp4(uid, cancelled);
  if (Platform.OS === 'web') { await webDownload(src, `beetook-${p.id}.mp4`, cancelled); return; }
  const task = FileSystem.createDownloadResumable(src, tmp('mp4'), {}, ({ totalBytesWritten: w, totalBytesExpectedToWrite: t }) => {
    if (t > 0) set({ label: 'Downloading', pct: Math.min(98, Math.round(30 + (w / t) * 68)) });
  });
  onStop(() => void task.cancelAsync().catch(() => undefined));
  const res = await task.downloadAsync();
  if (cancelled() || !res) throw new Cancelled();
  if (res.status !== 200) throw new Error(`Download failed (HTTP ${res.status})`);
  await assertMp4(res.uri); set({ label: 'Saving', pct: 99 }); await saveToGallery(res.uri); completed();
});

async function webDownload(src: string, name: string, isCancelled: () => boolean, image = false) {
  const r = await fetch(src);
  if (!r.ok || !r.body) throw new Error(`Download failed (HTTP ${r.status})`);
  const total = Number(r.headers.get('content-length')) || 0;
  const reader = r.body.getReader();
  const parts: BlobPart[] = []; let got = 0;
  for (;;) {
    if (isCancelled()) { void reader.cancel(); throw new Cancelled(); }
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value); got += value.length;
    if (total) set({ label: 'Downloading', pct: Math.min(99, Math.round((got / total) * 100)) });
  }
  const blob = new Blob(parts, { type: image ? 'image/jpeg' : 'video/mp4' });
  const head = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
  if (!image && String.fromCharCode(...head.slice(4, 8)) !== 'ftyp') throw new Error('The server did not return a video file');
  if (image && blob.size < 1_000) throw new Error('The downloaded photo is empty');
  saveBlob(blob, name);
}

/** Small % overlay shown while a download runs (mounted once in App). */
export function DownloadOverlay() {
  const [s, setS] = useState<State>(state);
  useEffect(() => { subs.add(setS); return () => { subs.delete(setS); }; }, []);
  if (!s) return null;
  return (
    <View pointerEvents="box-none" style={st.wrap}>
      <View style={st.box} accessibilityLabel={`Download ${s.pct}%`}>
        <ActivityIndicator color="#FFA500" size="small" />
        <View style={{ flex: 1 }}>
          <Text style={st.t}>{s.label} · {s.pct}%</Text>
          <View style={st.track}><View style={[st.fill, { width: `${s.pct}%` }]} /></View>
        </View>
        <Pressable accessibilityLabel="Cancel download" onPress={() => cancelFn?.()} style={st.x}><Text style={st.xT}>✕</Text></Pressable>
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  wrap: { position: 'absolute', top: 54, left: 16, right: 16, alignItems: 'center', zIndex: 999, elevation: 30 },
  box: { flexDirection: 'row', alignItems: 'center', gap: 10, width: '100%', maxWidth: 360, backgroundColor: 'rgba(0,0,0,0.85)', borderRadius: 14, paddingVertical: 10, paddingHorizontal: 12, borderWidth: 1, borderColor: 'rgba(255,255,255,0.15)' },
  t: { color: '#fff', fontWeight: '800', fontSize: 13, marginBottom: 6 },
  track: { height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.25)', overflow: 'hidden' },
  fill: { height: '100%', backgroundColor: '#FFA500' },
  x: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.15)' },
  xT: { color: '#fff', fontWeight: '900' },
});
