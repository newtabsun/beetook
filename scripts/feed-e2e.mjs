// Real feed E2E: real mp4 + image upload -> posts insert -> feed query (anon + other user + following) -> media URL checks -> cleanup.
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
const feed = (sb) => sb.from(T('posts')).select('*').in('status', ['published', 'scheduled'])
  .lte('publish_at', new Date().toISOString()).order('publish_at', { ascending: false }).limit(20);

execSync('ffmpeg -y -loglevel error -f lavfi -i testsrc=size=320x568:rate=24 -t 2 -pix_fmt yuv420p -movflags +faststart /tmp/fe2e.mp4');
execSync('ffmpeg -y -loglevel error -f lavfi -i testsrc=size=320x568 -frames:v 1 /tmp/fe2e.jpg');

const author = mk(); const viewer = mk(); const anon = mk();
const a = await author.auth.signUp({ email: `fa${Date.now()}@example.com`, password: 'E2e!pass12345' });
const v = await viewer.auth.signUp({ email: `fv${Date.now()}@example.com`, password: 'E2e!pass12345' });
log(!!a.data.session && !!v.data.session, 'signup author + viewer');
const me = a.data.user.id; const vid = v.data.user.id;
const paths = [];
const up = async (file, ext, type) => {
  const p = `${me}/posts/fe2e-${Date.now()}.${ext}`;
  const r = await author.storage.from(B).upload(p, readFileSync(file), { contentType: type });
  log(!r.error, `upload ${ext} ${r.error?.message ?? ''}`); paths.push(p);
  return author.storage.from(B).getPublicUrl(p).data.publicUrl;
};
const vUrl = await up('/tmp/fe2e.mp4', 'mp4', 'video/mp4');
const iUrl = await up('/tmp/fe2e.jpg', 'jpg', 'image/jpeg');
const base = { user_id: me, status: 'published', publish_at: new Date(Date.now() - 1000).toISOString(), privacy: 'everyone', allow_download: true, allow_comments: true, allow_duet: true, age_restricted: false, location: '' };
const pv = await author.from(T('posts')).insert({ ...base, kind: 'video', media_urls: [vUrl], caption: 'feed e2e video', caption_html: 'feed e2e video' }).select().single();
const pp = await author.from(T('posts')).insert({ ...base, kind: 'photos', media_urls: [iUrl], caption: 'feed e2e photo', caption_html: 'feed e2e photo' }).select().single();
log(!pv.error && !pp.error, `posts insert ${pv.error?.message ?? ''}${pp.error?.message ?? ''}`);
const ids = [pv.data?.id, pp.data?.id];

for (const [name, c] of [['anon', anon], ['viewer For You', viewer]]) {
  const r = await feed(c);
  log(!r.error && ids.every((id) => r.data?.some((x) => x.id === id)), `${name} feed returns both posts (${r.data?.length ?? r.error?.message})`);
}
const f = await viewer.from(T('follows')).insert({ follower_id: vid, following_id: me });
const fl = await viewer.from(T('follows')).select('following_id').eq('follower_id', vid);
const fr = await feed(viewer);
log(!f.error && fl.data?.some((x) => x.following_id === me) && fr.data?.some((x) => x.user_id === me), `Following feed shows author ${f.error?.message ?? ''}`);

const vr = await fetch(vUrl, { headers: { Range: 'bytes=0-1023' } });
log(vr.status === 206 && (vr.headers.get('content-type') ?? '').startsWith('video/mp4'), `video URL range playable (${vr.status} ${vr.headers.get('content-type')})`);
const ir = await fetch(iUrl);
log(ir.ok && (ir.headers.get('content-type') ?? '').startsWith('image/'), `image URL (${ir.status} ${ir.headers.get('content-type')})`);

const la = await anon.storage.from(B).list('', { limit: 100 });
log(!(la.data ?? []).length, `anon cannot list bucket (${la.data?.length ?? la.error?.message})`);
const lv = await viewer.storage.from(B).list(me, { limit: 100 });
log(!(lv.data ?? []).length, `other user cannot list author folder (${lv.data?.length ?? lv.error?.message})`);
const lo = await author.storage.from(B).list(`${me}/posts`, { limit: 100 });
log((lo.data ?? []).length === 2, `owner lists own folder (${lo.data?.length ?? lo.error?.message})`);
const dv = await viewer.storage.from(B).remove([paths[0]]);
const still = await fetch(vUrl, { method: 'HEAD' });
log(still.ok, `other user cannot delete author media (${dv.data?.length ?? 0} removed)`);

if (process.env.KEEP !== '1') {
  await viewer.from(T('follows')).delete().eq('follower_id', vid);
  await author.from(T('posts')).delete().eq('user_id', me);
  const rm = await author.storage.from(B).remove(paths);
  const left = await author.from(T('posts')).select('id').eq('user_id', me);
  const gone = await fetch(vUrl, { method: 'HEAD' });
  log(!rm.error && left.data?.length === 0 && !gone.ok, 'cleanup posts/follows/media');
} else console.log('KEPT', JSON.stringify({ ids, vUrl }));
