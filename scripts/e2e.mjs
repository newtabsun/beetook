// Real Supabase E2E: sign up a test user, upload media, publish video/photo posts, create a live room with cover, verify, clean up.
import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../src/lib/supabase.ts', import.meta.url), 'utf8');
const url = src.match(/SUPABASE_URL = '([^']+)'/)[1];
const key = src.match(/SUPABASE_ANON_KEY =\s*'([^']+)'/)[1];
const prefix = src.match(/const P = '([^']+)'/)[1];
const B = `${prefix}media`;
class NoWS { constructor() {} close() {} }
const sb = createClient(url, key, { auth: { persistSession: false }, realtime: { transport: NoWS } });
const log = (ok, m) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${m}`); if (!ok) process.exitCode = 1; };
console.log({ prefix, B });

const email = `e2e${Date.now()}@example.com`;
const su = await sb.auth.signUp({ email, password: 'E2e!pass12345' });
log(!su.error && su.data.session, `signup ${su.error?.message ?? ''}`);
if (!su.data.session) process.exit(1);
const me = su.data.user.id;
const T = (n) => `${prefix}${n}`;
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const up = async (ext, type, body) => {
  const p = `${me}/e2e-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.${ext}`;
  const r = await sb.storage.from(B).upload(p, body, { contentType: type });
  log(!r.error, `upload ${ext} ${r.error?.message ?? ''}`);
  return { p, url: sb.storage.from(B).getPublicUrl(p).data.publicUrl };
};
const vid = await up('mp4', 'video/mp4', Buffer.alloc(2048));
const ph = [await up('jpg', 'image/png', png), await up('jpg', 'image/png', png)];
const cover = await up('jpg', 'image/png', png);
const pub = await fetch(cover.url); log(pub.ok, `public cover URL reachable (${pub.status})`);

const base = { user_id: me, status: 'published', publish_at: new Date().toISOString(), privacy: 'everyone', allow_download: true, allow_comments: true, allow_duet: true, age_restricted: false, location: '' };
const v = await sb.from(T('posts')).insert({ ...base, kind: 'video', media_urls: [vid.url], caption: 'e2e video', caption_html: '<b>e2e</b> video', edit: { filter: 'vivid', speed: 1.5, trimStart: 0.5, text: { value: 'Hi', color: '#FFA500', y: 0.8, bg: true } } }).select().single();
log(!v.error, `video post insert ${v.error?.message ?? ''}`);
const p = await sb.from(T('posts')).insert({ ...base, kind: 'photos', media_urls: ph.map((x) => x.url), caption: 'e2e photos', caption_html: 'e2e photos', edit: { themeId: 901, seconds: 2, filter: 'mono' } }).select().single();
log(!p.error, `photo post insert ${p.error?.message ?? ''}`);
const mine = await sb.from(T('posts')).select('id,kind,edit').eq('user_id', me).eq('status', 'published');
log(mine.data?.length === 2 && mine.data.some((x) => x.edit?.speed === 1.5), `profile shows 2 posts with edits persisted`);

const room = await sb.from(T('live_rooms')).insert({ host_id: me, title: 'e2e live', category: 'Music', cover_url: cover.url, mode: 'audio', layout: 'seats2' }).select().single();
log(!room.error, `live room insert ${room.error?.message ?? ''}`);
const list = await sb.from(T('live_rooms')).select('*').eq('id', room.data?.id);
log(list.data?.[0]?.cover_url === cover.url && list.data[0].layout === 'seats2', 'live list shows cover + layout');

// cleanup
await sb.from(T('live_rooms')).delete().eq('id', room.data?.id);
await sb.from(T('posts')).delete().eq('user_id', me);
const rm = await sb.storage.from(B).remove([vid.p, ...ph.map((x) => x.p), cover.p]);
log(!rm.error, 'cleanup posts/rooms/media');
const left = await sb.from(T('posts')).select('id').eq('user_id', me);
log(left.data?.length === 0, 'no test posts left');
