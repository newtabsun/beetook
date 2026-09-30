// Real E2E: Share sheet persistence + owner tools (edit/pin/privacy/comments/delete) + RLS against Supabase.
import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';

const src = readFileSync(new URL('../src/lib/supabase.ts', import.meta.url), 'utf8');
const url = src.match(/SUPABASE_URL = '([^']+)'/)[1];
const key = src.match(/SUPABASE_ANON_KEY =\s*'([^']+)'/)[1];
const P = src.match(/const P = '([^']+)'/)[1];
const B = `${P}media`; const T = (n) => `${P}${n}`;
class NoWS { close() {} }
const mk = () => createClient(url, key, { auth: { persistSession: false }, realtime: { transport: NoWS } });
const log = (ok, m) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${m}`); if (!ok) process.exitCode = 1; };

execSync('ffmpeg -y -loglevel error -f lavfi -i testsrc=size=320x568:rate=24 -t 2 -pix_fmt yuv420p -movflags +faststart /tmp/oe2e.mp4');
const author = mk(); const viewer = mk(); const anon = mk();
const a = await author.auth.signUp({ email: `oa${Date.now()}@example.com`, password: 'E2e!pass12345' });
const v = await viewer.auth.signUp({ email: `ov${Date.now()}@example.com`, password: 'E2e!pass12345' });
log(!!a.data.session && !!v.data.session, 'signup author + viewer');
const me = a.data.user.id; const vid = v.data.user.id;

const path = `${me}/posts/oe2e-${Date.now()}.mp4`;
const up = await author.storage.from(B).upload(path, readFileSync('/tmp/oe2e.mp4'), { contentType: 'video/mp4' });
log(!up.error, `upload real mp4 ${up.error?.message ?? ''}`);
const vUrl = author.storage.from(B).getPublicUrl(path).data.publicUrl;
const base = { user_id: me, kind: 'video', media_urls: [vUrl], status: 'published', publish_at: new Date(Date.now() - 1000).toISOString(), privacy: 'everyone', allow_download: true, allow_comments: true, allow_duet: true, age_restricted: false, location: '' };
const ins = await author.from(T('posts')).insert([1, 2, 3, 4].map((i) => ({ ...base, caption: `owner e2e ${i}`, caption_html: `owner e2e ${i}` }))).select('id');
log(!ins.error && ins.data.length === 4, `insert 4 posts ${ins.error?.message ?? ''}`);
const ids = ins.data.map((x) => x.id); const pid = ids[0];
const get = async (c = author, id = pid) => (await c.from(T('posts')).select('*').eq('id', id).maybeSingle()).data;

// --- Share sheet
const sh = await viewer.from(T('shares')).insert({ post_id: pid, user_id: vid });
log(!sh.error, `share insert ${sh.error?.message ?? ''}`);
log((await get())?.share_count === 1, `share_count incremented exactly once (${(await get())?.share_count})`);
const msg = await viewer.from(T('messages')).insert({ sender_id: vid, recipient_id: me, body: `🎬 owner e2e\n${vUrl}` });
const inbox = await author.from(T('messages')).select('body').eq('sender_id', vid);
log(!msg.error && inbox.data?.some((m) => m.body.includes(vUrl)), `send to friend → recipient Inbox ${msg.error?.message ?? ''}`);
const sv = await viewer.from(T('saves')).insert({ post_id: pid, user_id: vid });
log(!sv.error, `save ${sv.error?.message ?? ''}`);
const rp = await viewer.from(T('reports')).insert({ post_id: pid, user_id: vid, reason: 'Spam' });
log(!rp.error, `report ${rp.error?.message ?? ''}`);
const vr = await fetch(vUrl, { headers: { Range: 'bytes=0-1023' } });
log(vr.status === 206, `shared link playable (${vr.status})`);

// --- Owner tools
const ed = await author.from(T('posts')).update({ caption: 'edited caption', caption_html: 'edited caption', allow_comments: false }).eq('id', pid).select('id');
log(!ed.error && ed.data.length === 1 && (await get())?.caption === 'edited caption' && (await get())?.allow_comments === false, 'owner edits caption + turns comments off');
for (const id of ids.slice(0, 3)) await author.from(T('posts')).update({ pinned: true }).eq('id', id);
const p4 = await author.from(T('posts')).update({ pinned: true }).eq('id', ids[3]).select('id');
log(!!p4.error && /pin up to 3/.test(p4.error.message), `4th pin rejected by server (${p4.error?.message})`);
const pc = await author.from(T('posts')).select('id', { count: 'exact', head: true }).eq('user_id', me).eq('pinned', true);
log(pc.count === 3, `3 pinned (${pc.count})`);
const un = await author.from(T('posts')).update({ pinned: false }).eq('id', ids[0]).select('id');
log(!un.error && un.data.length === 1, 'unpin');

// --- RLS: other user cannot edit/delete
const hu = await viewer.from(T('posts')).update({ caption: 'hacked' }).eq('id', pid).select('id');
log(!hu.data?.length && (await get())?.caption === 'edited caption', 'other user cannot edit (0 rows)');
const hd = await viewer.from(T('posts')).delete().eq('id', pid).select('id');
log(!hd.data?.length && !!(await get()), 'other user cannot delete (0 rows)');

// --- Privacy
await author.from(T('posts')).update({ privacy: 'only_me' }).eq('id', ids[1]);
const pq = (c) => c.from(T('posts')).select('id').eq('id', ids[1]).or(`privacy.is.null,privacy.neq.only_me`);
log(!(await pq(anon)).data?.length && !(await pq(viewer)).data?.length, 'only_me hidden from feed query (anon + viewer)');
log(!!(await get(author, ids[1])), 'owner still sees only_me post');

// --- Owner delete
const dl = await author.from(T('posts')).delete().eq('id', ids[3]).select('id');
log(!dl.error && dl.data.length === 1 && !(await get(author, ids[3])), 'owner deletes post');

// --- Cleanup
await viewer.from(T('saves')).delete().eq('user_id', vid);
await viewer.from(T('messages')).delete().eq('sender_id', vid);
const cl = await author.from(T('posts')).delete().eq('user_id', me).select('id');
const rm = await author.storage.from(B).remove([path]);
log(!cl.error && !rm.error, `cleanup posts (${cl.data?.length}) + media`);
const left = await author.from(T('posts')).select('id').eq('user_id', me);
log(!left.data?.length, 'no test posts left');
