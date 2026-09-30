// Browser E2E on web export: seed user + 2 videos, log in, profile grid → fullscreen, swipe, share actions, cleanup.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
const pw = createRequire('/tmp/pw/package.json')('playwright');
const { createClient } = createRequire('/workspace/app/mobile/package.json')('@supabase/supabase-js');
const src = readFileSync('/workspace/app/mobile/src/lib/supabase.ts', 'utf8');
const url = src.match(/SUPABASE_URL = '([^']+)'/)[1];
const key = src.match(/SUPABASE_ANON_KEY =\s*'([^']+)'/)[1];
const P = src.match(/const P = '([^']+)'/)[1]; const T = (n) => `${P}${n}`; const B = `${P}media`;
class NoWS { close() {} }
const log = (ok, m) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${m}`); if (!ok) process.exitCode = 1; };
const STEP = process.env.STEP ?? 'all';

execSync('ffmpeg -y -loglevel error -f lavfi -i testsrc=size=320x568:rate=24 -t 2 -pix_fmt yuv420p -movflags +faststart /tmp/ui.mp4');
const sb = createClient(url, key, { auth: { persistSession: false }, realtime: { transport: NoWS } });
const cred = { email: `pui${Date.now()}@example.com`, password: 'E2e!pass12345' };
const s = await sb.auth.signUp(cred); const me = s.data.user.id;
const path = `${me}/posts/ui-${Date.now()}.mp4`;
await sb.storage.from(B).upload(path, readFileSync('/tmp/ui.mp4'), { contentType: 'video/mp4' });
const vUrl = sb.storage.from(B).getPublicUrl(path).data.publicUrl;
const base = { user_id: me, kind: 'video', media_urls: [vUrl], status: 'published', publish_at: new Date(Date.now() - 5000).toISOString(), privacy: 'everyone', allow_download: true, allow_comments: true, allow_duet: true, age_restricted: false, location: '' };
const ins = await sb.from(T('posts')).insert([1, 2].map((i) => ({ ...base, caption: `UIVID${i}`, caption_html: `UIVID${i}` }))).select('id');
log(!ins.error, `seed 2 posts ${ins.error?.message ?? ''}`);
const pid = ins.data[0].id;

const b = await pw.chromium.launch();
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, permissions: ['clipboard-read', 'clipboard-write'] });
const pg = await ctx.newPage();
pg.on('response', async (r) => { if (/shares/.test(r.url())) console.log('NET', r.request().method(), r.status(), (await r.text().catch(() => '')).slice(0, 200)); });
pg.on('pageerror', (e) => console.log('PAGEERR', e.message));
const texts = async () => (await pg.locator('body').innerText()).split('\n').filter(Boolean);
try {
  await pg.goto('http://localhost:3000', { waitUntil: 'networkidle' });
  await pg.waitForTimeout(1500);
  await pg.getByPlaceholder('you@example.com or +251 9…').fill(cred.email);
  await pg.getByPlaceholder('••••••••').fill(cred.password);
  await pg.getByText(/^(Log in|Sign in|Login)$/i).last().click();
  await pg.waitForTimeout(4000);
  await pg.getByText(/^(Profile|Me)$/).last().click();
  await pg.waitForTimeout(3000);
  console.log('PROFILE', (await texts()).slice(0, 40));
  const vids = pg.locator('video');
  console.log('grid videos', await vids.count(), 'imgs', await pg.locator('img').count());
  if (STEP === 'dump') throw new Error('dump');
  // open first grid cell
  await pg.getByLabel('Open video').first().click();
  await pg.waitForTimeout(2500);
  const t1 = await texts();
  log(t1.some((x) => /UIVID/.test(x)), `fullscreen opened (${t1.filter((x) => /UIVID/.test(x))})`);
  await pg.screenshot({ path: '/tmp/pw/full1.png' });
  const first = t1.find((x) => /UIVID/.test(x));
  await pg.mouse.move(195, 600); await pg.mouse.wheel(0, 844); await pg.waitForTimeout(1500);
  const t2 = await texts();
  console.log('after swipe', t2.filter((x) => /UIVID/.test(x)));
  log(t2.some((x) => /UIVID/.test(x) && x !== first) , 'swipe to next video');
  console.log('FULLSCREEN', t2.slice(0, 40));
  console.log('LABELS', await pg.locator('[aria-label]').evaluateAll((l) => l.map((e) => e.getAttribute('aria-label')).slice(-40)));
  const sh = pg.getByLabel(/^Share/).last();
  if (await sh.count()) { await sh.click(); await pg.waitForTimeout(1500); console.log('SHARE SHEET ok');
    await pg.getByText('Copy link', { exact: true }).click(); await pg.waitForTimeout(2000);
    const clip = await pg.evaluate(() => navigator.clipboard.readText()).catch((e) => 'ERR ' + e.message);
    log(/http/.test(clip), `copy link → clipboard (${clip.slice(0, 80)})`); }
  await pg.keyboard.press('Escape'); await pg.waitForTimeout(800);
  const before = new Set(await texts());
  await pg.getByLabel('Video options').last().click({ force: true }); await pg.waitForTimeout(1500);
  console.log('OPTIONS', (await texts()).filter((x) => !before.has(x)));
} catch (e) { console.log('ERR', e.message); } finally {
  await pg.screenshot({ path: '/tmp/pw/last.png' });
  await b.close();
  const sc = (await sb.from(T('posts')).select('caption,share_count').eq('user_id', me)).data ?? [];
  log(sc.reduce((n, x) => n + x.share_count, 0) === 1, `UI copy link → share_count +1 exactly (${JSON.stringify(sc)})`);
  await sb.from(T('reactions')).delete().eq('user_id', me);
  await sb.from(T('posts')).delete().eq('user_id', me);
  await sb.storage.from(B).remove([path]);
  const left = await sb.from(T('posts')).select('id').eq('user_id', me);
  log(!left.data?.length, 'cleanup');
}
