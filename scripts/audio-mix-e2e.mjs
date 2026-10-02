// Browser E2E: mode = photos1 | photos15 | video. Picks a real mp3 in the editor, measures audio/video state
// (muted, volume, currentTime) in editor → feed and reads the saved post.edit from Supabase.
import { createRequire } from 'node:module';
import { readdirSync, readFileSync } from 'node:fs';
const pw = createRequire('/tmp/pw/package.json')('playwright');
const mode = process.argv[2] || 'video';
const mp3 = process.env.MP3 || '/tmp/pw/assets/song.mp3';
const pngs = readdirSync('/tmp/pw/assets').filter((f) => f.endsWith('.png')).sort().map((f) => `/tmp/pw/assets/${f}`);
const files = mode === 'video' ? ['/tmp/pw/clip.webm'] : pngs.slice(0, mode === 'photos1' ? 1 : 15);
const src = readFileSync(new URL('../src/lib/supabase.ts', import.meta.url), 'utf8');
const SURL = src.match(/SUPABASE_URL = '([^']+)'/)[1];
const KEY = src.match(/SUPABASE_ANON_KEY =\s*'([^']+)'/)[1];
const P = src.match(/const P = '([^']+)'/)[1];
const state = JSON.parse(readFileSync('/tmp/pw/state.json', 'utf8'));

const b = await pw.chromium.launch({ args: ['--autoplay-policy=user-gesture-required'] });
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36', storageState: '/tmp/pw/state.json' });
const pg = await ctx.newPage();
pg.on('pageerror', (e) => console.log('PAGEERR', e.message));
const st = () => pg.evaluate(() => ({
  audio: [...document.querySelectorAll('audio[data-slide-audio]')].map((a) => ({ f: a.src.split('/').pop().slice(-12), t: +a.currentTime.toFixed(2), paused: a.paused, muted: a.muted, vol: a.volume })),
  video: [...document.querySelectorAll('video')].filter((v) => v.getBoundingClientRect().width > 200).map((v) => ({ t: +v.currentTime.toFixed(2), paused: v.paused, muted: v.muted, vol: +v.volume.toFixed(2) })),
}));
const span = async (tag) => { const a = await st(); await pg.waitForTimeout(2500); console.log(tag, JSON.stringify(a), '\n  →', JSON.stringify(await st())); };
const step = async (name, fn) => { try { await fn(); } catch (e) { console.log('FAIL', name, e.message.split('\n')[0]); } };
const swipe = async (id, frac) => {
  const bb = await pg.getByTestId(id).last().boundingBox();
  const y = bb.y + bb.height / 2;
  await pg.mouse.move(bb.x + bb.width * 0.5, y); await pg.mouse.down();
  await pg.mouse.move(bb.x + bb.width * frac, y, { steps: 8 }); await pg.mouse.up();
};

await pg.goto('http://localhost:3000', { waitUntil: 'networkidle' });
await pg.waitForTimeout(2000);
await step('create', () => pg.getByLabel('Create', { exact: true }).first().click());
await pg.waitForTimeout(1500);
await step('upload', async () => {
  const [fc] = await Promise.all([pg.waitForEvent('filechooser'), pg.getByText('Upload', { exact: true }).last().click()]);
  await fc.setFiles(files);
});
await pg.waitForTimeout(6000);
await step('audio-tool', async () => {
  const a = pg.getByLabel('Audio', { exact: true });
  if (await a.count()) await a.first().click(); else await pg.getByLabel('Sound', { exact: true }).first().click();
});
await pg.waitForTimeout(800);
const pickLabel = mode === 'video' ? 'Add audio file' : 'Choose audio file';
await step('pick', async () => {
  const [fc] = await Promise.all([pg.waitForEvent('filechooser'), pg.getByText(pickLabel, { exact: true }).last().click()]);
  await fc.setFiles(mp3); await pg.waitForTimeout(5000);
});
const url = await pg.evaluate(() => document.querySelector('audio[data-slide-audio]')?.src ?? null);
console.log(mode, 'PICKED', url?.split('/').pop());
if (url) console.log('STORAGE', JSON.stringify(await pg.evaluate(async (u) => { const r = await fetch(u); return { status: r.status, type: r.headers.get('content-type'), bytes: (await r.arrayBuffer()).byteLength }; }, url)));
await pg.mouse.click(195, 300); await pg.waitForTimeout(600);
await span('EDITOR before');
console.log('DEFAULT', (await pg.$$eval('[aria-label*="volume"]', (e) => e.map((x) => x.getAttribute('aria-label')))).join(' | '));
if (mode === 'video') {
  await step('mute-orig', () => pg.getByText('Mute original', { exact: true }).last().click());
  await pg.waitForTimeout(500); console.log('AFTER MUTE ORIGINAL', JSON.stringify(await st()));
  await step('unmute-orig', () => pg.getByText('Unmute original', { exact: true }).last().click());
  await pg.waitForTimeout(300);
  await step('swipe-orig', () => swipe('vol-Original', 0.35));
  await pg.waitForTimeout(500); console.log('AFTER SWIPE ORIGINAL -70%', JSON.stringify(await st()));
  await step('swipe-added', () => swipe('vol-Added', 0.999));
} else await step('swipe-audio', () => swipe('vol-Audio', 0.999));
await pg.waitForTimeout(500);
console.log('LABELS', (await pg.$$eval('[aria-label*="volume"]', (e) => e.map((x) => x.getAttribute('aria-label')))).join(' | '));
await span('EDITOR after swipes');
console.log('DEBUGLINE', await pg.locator('[data-testid="audio-debug"]').first().textContent().catch(() => 'none'));
await step('apply', () => pg.getByLabel('Apply', { exact: true }).first().click());
await pg.waitForTimeout(800);
await step('next', () => pg.getByText('Next', { exact: true }).last().click());
await pg.waitForTimeout(2000);
await span('PREVIEW');
await step('caption', async () => {
  await pg.getByLabel('Caption', { exact: true }).last().click(); await pg.keyboard.type(`E2E ${mode}`);
  for (let i = 0; i < 2; i++) { await pg.getByText('Next', { exact: true }).last().click(); await pg.waitForTimeout(1200); }
});
await step('post', () => pg.getByText(/^Post( · \d+%)?$/).last().click());
await pg.waitForTimeout(15000);
const tok = await pg.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.includes('auth-token')))).access_token);
const r = await fetch(`${SURL}/rest/v1/${P}posts?select=id,kind,media_urls,edit&caption=eq.E2E%20${mode}&order=created_at.desc&limit=1`, { headers: { apikey: KEY, Authorization: `Bearer ${tok}` } });
const row = (await r.json())[0];
console.log('DB', row ? JSON.stringify({ kind: row.kind, photos: row.media_urls.length, muted: row.edit?.muted, volume: row.edit?.volume, soundVolume: row.edit?.soundVolume, mix: row.edit?.mix, soundUrl: row.edit?.soundUrl?.split('/').pop() }) : 'NOT FOUND');
await step('home', () => pg.getByLabel('Home', { exact: true }).first().click());
await pg.waitForTimeout(3500);
await pg.mouse.click(30, 300); await pg.waitForTimeout(1500);
await span('FEED');
await b.close();
