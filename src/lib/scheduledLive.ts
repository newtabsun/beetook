// Upload & Schedule Live (client side). Every rule is enforced by the server (migration 064); this file only asks and shows.
import { Platform } from 'react-native';
import { useSyncExternalStore } from 'react';
import { File } from 'expo-file-system';
import { supabase } from './supabase';

const P = 'app_9e1318caf6_';
async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(P + fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}

export interface SchedVideo { id: string; name: string; bytes: number; uploaded: number; status: 'uploading' | 'processing' | 'ready' | 'failed'; progress: number; seconds: number | null; error: string | null; created_at: string }
export interface SchedStream { id: string; video_id: string; title: string; category: string; cover_url: string | null; starts_at: string; status: 'scheduled' | 'live' | 'ended' | 'cancelled'; room_id: string | null; started_at: string | null; ended_at: string | null; end_reason: string | null; video: string; seconds: number | null }
export interface SchedOffer { id: string; price: number; days: number; daily_minutes: number | null }
export interface SchedAccess {
  visible: boolean; allowed: boolean; why: string; source?: 'free' | 'paid' | null; expires_at?: string | null; daily_minutes?: number | null; used_s?: number; left_s?: number | null;
  offer?: SchedOffer | null; server_url?: string | null; server_on?: boolean; max_file_mb?: number; max_minutes?: number; max_videos?: number; videos?: SchedVideo[]; streams?: SchedStream[];
}
export const CLOSED: SchedAccess = { visible: false, allowed: false, why: 'closed' };
/** Never throws: without the server part (or without access) the feature simply does not exist for this user. */
export const schedAccess = (): Promise<SchedAccess> => rpc<SchedAccess>('rl_my').catch(() => CLOSED);
export const schedMy = () => rpc<SchedAccess>('rl_my');
export const schedBuy = (o: SchedOffer) => rpc<SchedAccess>('rl_buy', { p_offer: o.id, p_price: o.price });
export const schedSave = (x: { id: string | null; video: string; title: string; category: string; cover: string; starts: Date | null }) =>
  rpc<string>('rl_schedule', { p_id: x.id, p_video: x.video, p_title: x.title, p_category: x.category, p_cover: x.cover, p_starts: x.starts?.toISOString() ?? null });
export const schedStop = (id: string) => rpc<void>('rl_stop', { p_id: id });
export const schedDeleteVideo = (id: string) => rpc<void>('rl_video_delete', { p_id: id });

export const limitText = (m: number | null | undefined) => (m ? (m % 60 ? `${m} min a day` : `${m / 60} hour${m === 60 ? '' : 's'} a day`) : 'No daily limit');
export const timeText = (s: number) => { const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); return h ? `${h} h ${m} min` : m ? `${m} min` : `${Math.floor(s)} s`; };

// ---- upload: in pieces, goes on where it stopped, and keeps running while the user looks at other screens ----
export interface PickedVideo { uri: string; name: string; size: number; file?: Blob }
export interface UploadState { id: string; name: string; sent: number; size: number; error: string; running: boolean }
const PIECE = 4 * 1024 * 1024;
let job: { state: UploadState; src: PickedVideo; url: string; stop: boolean } | null = null;
const subs = new Set<() => void>();
const set = (p: Partial<UploadState>) => { if (!job) return; job.state = { ...job.state, ...p }; subs.forEach((f) => f()); };
export const useUpload = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => job?.state ?? null, () => null);

function piece(src: PickedVideo, from: number, n: number): Blob | Uint8Array<ArrayBuffer> {
  if (Platform.OS === 'web') return src.file!.slice(from, from + n);
  const h = new File(src.uri).open();
  try { h.offset = from; return h.readBytes(n); } finally { h.close(); }
}
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function pump(j: NonNullable<typeof job>) {
  set({ running: true, error: '' });
  let fails = 0; let at = -1;
  while (!j.stop) {
    try {
      const { data } = await supabase.auth.getSession();
      const head = { Authorization: `Bearer ${data.session?.access_token ?? ''}` };
      const url = `${j.url.replace(/\/$/, '')}/v1/videos/${j.state.id}`;
      const ask = at < 0 ? await fetch(url, { headers: head })
        : await fetch(`${url}?offset=${at}`, { method: 'PUT', headers: { ...head, 'Content-Type': 'application/octet-stream' }, body: piece(j.src, at, PIECE) });
      const r = await ask.json() as { uploaded?: number; status?: string; error?: string };
      if (typeof r.uploaded === 'number') { at = r.uploaded; set({ sent: at }); } // also after "409": the server says where to go on
      else if (ask.status >= 400 && ask.status < 500) { set({ running: false, error: r.error || 'The upload was refused' }); return; }
      else throw new Error(r.error || 'server');
      if (r.status && r.status !== 'uploading') { if (job === j) { job = null; subs.forEach((f) => f()); } return; }
      fails = ask.ok ? 0 : fails + 1;
      if (fails > 5) throw new Error('refused');
    } catch {
      at = -1; fails += 1; // ask again how much arrived
      if (fails > 6) { set({ running: false, error: 'Connection lost. Tap Retry to go on.' }); return; }
      await wait(Math.min(15_000, 1000 * 2 ** fails));
    }
  }
}
export async function startUpload(src: PickedVideo, serverUrl: string, rights: boolean): Promise<void> {
  if (job?.state.running) throw new Error('Another upload is running');
  const id = await rpc<string>('rl_video_new', { p_name: src.name, p_bytes: src.size, p_rights: rights });
  job = { state: { id, name: src.name, sent: 0, size: src.size, error: '', running: true }, src, url: serverUrl, stop: false };
  subs.forEach((f) => f());
  void pump(job);
}
export function retryUpload() { if (job && !job.state.running) { job.stop = false; void pump(job); } }
export async function cancelUpload() {
  const j = job; if (!j) return;
  j.stop = true; job = null; subs.forEach((f) => f());
  await schedDeleteVideo(j.state.id).catch(() => undefined);
}

// ---- administrator ----
export interface AdmSched {
  config: { enabled: boolean; server_url: string | null; server_on: boolean; max_file_mb: number; max_minutes: number };
  grants: { id: string; user_id: string | null; username: string | null; public_id: number | null; kind: 'free' | 'paid' | 'block'; price: number | null; days: number | null; daily_minutes: number | null; note: string | null; active: boolean; created_at: string; closed_at: string | null }[];
  purchases: { id: string; username: string; coins: number; days: number; daily_minutes: number | null; created_at: string; expires_at: string; revoked_at: string | null; refunded: number }[];
  usage: { day: string; user_id: string; username: string; seconds: number }[];
  streams: { id: string; title: string; status: 'live' | 'scheduled'; starts_at: string; started_at: string | null; username: string; video: string }[];
}
export const admSched = () => rpc<AdmSched>('adm_rl');
export const admSchedConfig = (enabled: boolean | null, maxFileMb: number | null, maxMinutes: number | null) => rpc<void>('adm_rl_config', { p_enabled: enabled, p_max_file_mb: maxFileMb, p_max_minutes: maxMinutes });
export const admSchedGrant = (user: string | null, kind: 'free' | 'paid' | 'block' | null, price: number | null, days: number | null, dailyMinutes: number | null, note: string) =>
  rpc<void>('adm_rl_grant', { p_user: user, p_kind: kind, p_price: price, p_days: days, p_daily_minutes: dailyMinutes, p_note: note });
export const admSchedRevoke = (id: string, refund: boolean) => rpc<number>('adm_rl_purchase_revoke', { p_id: id, p_refund: refund });
export const admSchedStop = (id: string) => rpc<void>('adm_rl_stop', { p_id: id });
