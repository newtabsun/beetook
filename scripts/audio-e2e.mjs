// Browser E2E: 3 photos + real audio file (mp3/m4a) → editor → preview → Post → feed tap/seek → "Use this sound".
import { createRequire } from 'node:module';
import { readdirSync } from 'node:fs';
const pw = createRequire('/tmp/pw/package.json')('playwright');
const audioFile = process.argv[2] || '/tmp/pw/assets/song.mp3';
const files = readdirSync('/tmp/pw/assets').filter((f) => f.endsWith('.png')).sort().slice(0, 3).map((f) => `/tmp/pw/assets/${f}`);
const b = await pw.chromium.launch({ args: ['--autoplay-policy=user-gesture-required'] });
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, storageState: '/tmp/pw/state.json' });
const pg = await ctx.newPage();
pg.on('pageerror', (e) => console.log('PAGEERR', e.message));
const aud = () => pg.evaluate(() => [...document.querySelectorAll('audio[data-slide-audio]')].map((a) => ({ src: a.src.split('/').pop(), t: +a.currentTime.toFixed(2), paused: a.paused, muted: a.muted, ready: a.readyState })));
const ss = () => pg.evaluate(() => window.__slideshow ?? null);
const step = async (name, fn) => { try { await fn(); } catch (e) { console.log('FAIL', name, e.message.split('\n')[0]); } };
const span = async (tag) => { const a = await aud(); await pg.waitForTimeout(2500); console.log(tag, JSON.stringify(a), '→', JSON.stringify(await aud())); };

await pg.goto('http://localhost:3000', { waitUntil: 'networkidle' });
await pg.waitForTimeout(2000);
await step('create', () => pg.getByLabel('Create', { exact: true }).first().click());
await pg.waitForTimeout(1500);
await step('upload', async () => {
  const [fc] = await Promise.all([pg.waitForEvent('filechooser'), pg.getByText('Upload', { exact: true }).last().click()]);
  await fc.setFiles(files);
});
await pg.waitForTimeout(4000);
await step('audio', async () => {
  await pg.getByLabel('Audio', { exact: true }).first().click(); await pg.waitForTimeout(800);
  const [fc] = await Promise.all([pg.waitForEvent('filechooser'), pg.getByText('Choose audio file', { exact: true }).last().click()]);
  await fc.setFiles(audioFile); await pg.waitForTimeout(5000);
  await pg.getByLabel('Apply', { exact: true }).first().click();
});
const src = await pg.evaluate(() => document.querySelector('audio[data-slide-audio]')?.src ?? null);
console.log('PICKED SRC', src);
if (src) console.log('STORAGE', JSON.stringify(await pg.evaluate(async (u) => { const r = await fetch(u); const buf = await r.arrayBuffer(); return { status: r.status, type: r.headers.get('content-type'), bytes: buf.byteLength }; }, src)));
await pg.mouse.click(195, 400); await pg.waitForTimeout(500);
await span('EDITOR');
await step('next', () => pg.getByText('Next', { exact: true }).last().click());
await pg.waitForTimeout(2000);
await span('PREVIEW');
await step('caption', async () => {
  await pg.getByLabel('Caption', { exact: true }).last().click(); await pg.keyboard.type('E2E audio test');
  for (let i = 0; i < 2; i++) { await pg.getByText('Next', { exact: true }).last().click(); await pg.waitForTimeout(1200); }
});
await step('post', () => pg.getByText(/^Post( · \d+%)?$/).last().click());
await pg.waitForTimeout(12000);
await step('home', () => pg.getByLabel('Home', { exact: true }).first().click());
await pg.waitForTimeout(3000);
await pg.mouse.click(30, 300); await pg.waitForTimeout(1500);
await span('FEED');
console.log('FEED SLIDESHOW', JSON.stringify(await ss()));
await step('tap-pause', () => pg.locator('[data-testid="video-tap"]').first().click());
await pg.waitForTimeout(400);
const p1 = { ss: await ss(), a: await aud() }; await pg.waitForTimeout(1500);
console.log('PAUSED', JSON.stringify(p1), '→ after 1.5s', JSON.stringify({ ss: await ss(), a: await aud() }));
await step('tap-play', () => pg.locator('[data-testid="video-tap"]').first().click());
await pg.waitForTimeout(1500);
console.log('RESUMED', JSON.stringify({ ss: await ss(), a: await aud() }));
await step('seek', async () => {
  const bar = pg.locator('[data-testid="video-scrub"]').first(); const bb = await bar.boundingBox();
  await pg.mouse.move(bb.x + bb.width * 0.8, bb.y + bb.height / 2); await pg.mouse.down(); await pg.mouse.up();
});
await pg.waitForTimeout(200);
console.log('AFTER SEEK 80%', JSON.stringify({ ss: await ss(), a: await aud() }));
await step('use-sound', () => pg.getByLabel('Open sound', { exact: true }).first().click());
await pg.waitForTimeout(4000);
const txt = (await pg.locator('body').innerText()).split('\n').filter(Boolean);
console.log('SOUND PAGE', txt.slice(0, 16).join(' | '), '| hasNoSoundError', txt.some((l) => /no sound/i.test(l)));
await b.close();
