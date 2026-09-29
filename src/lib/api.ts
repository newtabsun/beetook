// Single data-access layer for Supabase. All screens go through here.
import * as ImageManipulator from 'expo-image-manipulator';
import type { MediaEdit } from '../features/editor/edit';
import { BUCKET, RPC, supabase, T } from './supabase';

export const PAGE = 8;

export interface Profile { id: string; username: string | null; display_name: string | null; bio: string; avatar_url: string | null; links: Record<string, string> }
export interface Post {
  id: string; user_id: string; kind: 'photos' | 'video'; media_urls: string[]; caption: string;
  status: 'draft' | 'scheduled' | 'published'; publish_at: string; edit: MediaEdit | null;
  like_count: number; comment_count: number; save_count: number;
  author?: Pick<Profile, 'username' | 'display_name' | 'avatar_url'> | null;
  liked?: boolean; saved?: boolean;
}
export interface Comment { id: string; body: string; created_at: string; user_id: string; author?: { username: string | null } | null }
export interface LiveRoom { id: string; host_id: string; title: string; category: string; cover_url: string | null; created_at: string; host?: { display_name: string | null; username: string | null } | null }

export function formatNum(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(n);
}

function must<D>(r: { data: D; error: { message: string } | null }): D {
  if (r.error) throw new Error(r.error.message);
  return r.data;
}

async function uid(): Promise<string> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('እባክዎ መጀመሪያ ይግቡ');
  return session.user.id;
}

async function attachAuthors<X extends { user_id: string }>(rows: X[]): Promise<(X & { author: Post['author'] })[]> {
  const ids = [...new Set(rows.map((r) => r.user_id))];
  if (!ids.length) return rows.map((r) => ({ ...r, author: null }));
  const profs = must(await supabase.from(T.profiles).select('id,username,display_name,avatar_url').in('id', ids)) as (Profile)[];
  const map = new Map(profs.map((p) => [p.id, p]));
  return rows.map((r) => ({ ...r, author: map.get(r.user_id) ?? null }));
}

/** Feed page (cursor = publish_at of last item). */
export async function fetchFeed(before?: string): Promise<Post[]> {
  let q = supabase.from(T.posts).select('*').in('status', ['published', 'scheduled'])
    .lte('publish_at', new Date().toISOString()).order('publish_at', { ascending: false }).limit(PAGE);
  if (before) q = q.lt('publish_at', before);
  const rows = must(await q) as Post[];
  const withAuthors = await attachAuthors(rows);
  const { data: { session } } = await supabase.auth.getSession();
  if (!session || !rows.length) return withAuthors;
  const ids = rows.map((r) => r.id);
  const [likes, saves] = await Promise.all([
    supabase.from(T.likes).select('post_id').in('post_id', ids),
    supabase.from(T.saves).select('post_id').in('post_id', ids),
  ]);
  const L = new Set((likes.data ?? []).map((x) => x.post_id)); const S = new Set((saves.data ?? []).map((x) => x.post_id));
  return withAuthors.map((p) => ({ ...p, liked: L.has(p.id), saved: S.has(p.id) }));
}

export async function toggleReaction(kind: 'like' | 'save', postId: string, on: boolean) {
  const me = await uid();
  const table = kind === 'like' ? T.likes : T.saves;
  if (on) {
    const r = await supabase.from(table).insert({ post_id: postId, user_id: me });
    if (r.error && r.error.code !== '23505') throw new Error(r.error.message);
  } else must(await supabase.from(table).delete().eq('post_id', postId).eq('user_id', me));
}

export async function fetchComments(postId: string): Promise<Comment[]> {
  const rows = must(await supabase.from(T.comments).select('*').eq('post_id', postId).order('created_at', { ascending: false }).limit(50)) as Comment[];
  return attachAuthors(rows);
}
export async function addComment(postId: string, body: string) {
  const me = await uid();
  must(await supabase.from(T.comments).insert({ post_id: postId, user_id: me, body: body.trim().slice(0, 500) }));
}

/** Uploads a local file (photos are resized/compressed first). Remote URLs are returned as-is. */
export async function uploadMedia(uri: string, kind: 'photo' | 'video'): Promise<string> {
  if (/^https?:/.test(uri)) return uri;
  const me = await uid();
  let local = uri; let ext = 'jpg'; let type = 'image/jpeg';
  if (kind === 'photo') {
    const img = await ImageManipulator.ImageManipulator.manipulate(uri).resize({ width: 1080 }).renderAsync();
    local = (await img.saveAsync({ compress: 0.72, format: ImageManipulator.SaveFormat.JPEG })).uri;
  } else { ext = (uri.split('.').pop() || 'mp4').toLowerCase().slice(0, 4); type = `video/${ext === 'mov' ? 'quicktime' : 'mp4'}`; }
  const buf = await (await fetch(local)).arrayBuffer();
  const path = `${me}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  must(await supabase.storage.from(BUCKET).upload(path, buf, { contentType: type, upsert: false }));
  return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

export interface PostInput { id?: string; kind: Post['kind']; sources: string[]; caption: string; edit?: MediaEdit; scheduleAt?: number }

/** Save as draft or publish/schedule. Uploads media first. */
export async function savePost(p: PostInput, mode: 'draft' | 'publish'): Promise<'draft' | 'scheduled' | 'posted'> {
  const me = await uid();
  const media_urls = await Promise.all(p.sources.map((s) => uploadMedia(s, p.kind === 'photos' ? 'photo' : 'video')));
  const scheduled = mode === 'publish' && !!p.scheduleAt && p.scheduleAt > Date.now();
  const row = {
    user_id: me, kind: p.kind, media_urls, caption: p.caption.trim(), edit: p.edit ?? null,
    status: mode === 'draft' ? 'draft' : scheduled ? 'scheduled' : 'published',
    publish_at: new Date(scheduled ? p.scheduleAt! : Date.now()).toISOString(),
  };
  if (p.id) must(await supabase.from(T.posts).update(row).eq('id', p.id));
  else must(await supabase.from(T.posts).insert(row));
  return mode === 'draft' ? 'draft' : scheduled ? 'scheduled' : 'posted';
}

export async function fetchMyPosts(status: Post['status']): Promise<Post[]> {
  const me = await uid();
  return must(await supabase.from(T.posts).select('*').eq('user_id', me).eq('status', status).order('created_at', { ascending: false }).limit(50)) as Post[];
}
export async function deletePost(id: string) { must(await supabase.from(T.posts).delete().eq('id', id)); }

export async function fetchMyProfile(): Promise<Profile | null> {
  const me = await uid();
  return must(await supabase.from(T.profiles).select('*').eq('id', me).maybeSingle()) as Profile | null;
}
export async function updateProfile(patch: Partial<Omit<Profile, 'id'>>) {
  const me = await uid();
  must(await supabase.from(T.profiles).upsert({ id: me, ...patch }));
}

export async function fetchLiveRooms(category: string): Promise<LiveRoom[]> {
  let q = supabase.from(T.live).select('*').eq('is_live', true).order('created_at', { ascending: false }).limit(40);
  if (category !== 'All') q = q.eq('category', category);
  const rows = must(await q) as (LiveRoom & { user_id?: string })[];
  const withA = await attachAuthors(rows.map((r) => ({ ...r, user_id: r.host_id })));
  return withA.map((r) => ({ ...r, host: r.author }));
}
export async function createLiveRoom(title: string, category: string, cover?: string): Promise<LiveRoom> {
  const me = await uid();
  const cover_url = cover ? await uploadMedia(cover, 'photo') : null;
  return must(await supabase.from(T.live).insert({ host_id: me, title: title.trim(), category, cover_url }).select().single()) as LiveRoom;
}
export async function endLiveRoom(id: string) { must(await supabase.from(T.live).update({ is_live: false }).eq('id', id)); }

export async function getWallet(): Promise<number> { return Number(must(await supabase.rpc(RPC.wallet))); }
export async function placeRaceWager(pick: number, stake: number): Promise<{ winner: number; payout: number; coins: number }> {
  return must(await supabase.rpc(RPC.race, { p_pick: pick, p_stake: stake })) as { winner: number; payout: number; coins: number };
}
export interface Wager { id: number; pick: number; winner: number; stake: number; payout: number; created_at: string }
export async function fetchWagers(): Promise<Wager[]> {
  return must(await supabase.from(T.wagers).select('*').order('created_at', { ascending: false }).limit(30)) as Wager[];
}
