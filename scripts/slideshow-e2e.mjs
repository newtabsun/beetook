// Browser E2E: 15 photos → theme #605 → Vivid → audio file → Post → feed. Measures frames + slide-audio state per stage.
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readdirSync } from 'node:fs';
const pw = createRequire('/tmp/pw/package.json')('playwright');
const theme = process.argv[2] || '#605';
const files = readdirSync('/tmp/pw/assets').filter((f) => f.endsWith('.png')).sort().map((f) => `/tmp/pw/assets/${f}`);
const b = await pw.chromium.launch({ args: ['--autoplay-policy=user-gesture-required'] });
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, storageState: '/tmp/pw/state.json' });
const pg = await ctx.newPage();
pg.on('pageerror', (e) => console.log('PAGEERR', e.message));
const slide = async () => ((await pg.evaluate(() => window.__mediaAudit?.()))?.items ?? []).filter((i) => i.slide);
const audit = async () => pg.evaluate(() => window.__mediaAudit());
const frames = async (tag) => {
  const h = [];
  for (let i = 0; i < 3; i++) {
    const buf = await pg.screenshot({ path: `/tmp/pw/${tag}-${i}.png`, clip: { x: 0, y: 120, width: 390, height: 500 } });
    h.push(createHash('md5').update(buf).digest('hex').slice(0, 8));
    await pg.waitForTimeout(1500);
  }
  console.log(`${tag} frames`, h.join(','), 'distinct', new Set(h).size);
};
const measure = async (tag) => {
  const a = await slide(); await pg.waitForTimeout(3000); const c = await slide(); const all = await audit();
  console.log(`${tag} audio t0`, JSON.stringify(a), '\n', `${tag} audio t3`, JSON.stringify(c), 'audible', all.audible);
};
const step = async (name, fn) => { try { await fn(); } catch (e) { console.log('FAIL', name, e.message.split('\n')[0]); } };

await pg.goto('http://localhost:3000', { waitUntil: 'networkidle' });
await pg.waitForTimeout(2000);
await step('create', () => pg.getByLabel('Create', { exact: true }).first().click());
await pg.waitForTimeout(1500);
await step('upload', async () => {
  const [fc] = await Promise.all([pg.waitForEvent('filechooser'), pg.getByText('Upload', { exact: true }).last().click()]);
  await fc.setFiles(files);
});
await pg.waitForTimeout(5000);
await step('theme', async () => {
  await pg.getByLabel('Themes', { exact: true }).first().click(); await pg.waitForTimeout(800);
  await pg.getByText(process.argv[3] || 'Ethiopian Flag', { exact: true }).first().click(); await pg.waitForTimeout(800);
  await pg.getByText(theme, { exact: true }).first().click(); await pg.waitForTimeout(500);
  await pg.getByLabel('Apply', { exact: true }).first().click();
});
await pg.waitForTimeout(800);
await step('filter', async () => {
  await pg.getByLabel('Filters', { exact: true }).first().click(); await pg.waitForTimeout(800);
  await pg.getByText('Vivid', { exact: true }).first().click(); await pg.waitForTimeout(500);
  await pg.getByLabel('Apply', { exact: true }).first().click();
});
await pg.waitForTimeout(800);
await step('audio', async () => {
  await pg.getByLabel('Audio', { exact: true }).first().click(); await pg.waitForTimeout(800);
  const [fc] = await Promise.all([pg.waitForEvent('filechooser'), pg.getByText('Choose audio file', { exact: true }).last().click()]);
  await fc.setFiles('/tmp/pw/assets/tone.wav'); await pg.waitForTimeout(1500);
  await pg.getByLabel('Apply', { exact: true }).first().click();
});
await pg.waitForTimeout(1000);
await pg.mouse.click(195, 400); // user gesture for autoplay policy
await pg.waitForTimeout(800);
console.log('EDITOR TEXT', (await pg.locator('body').innerText()).split('\n').filter(Boolean).slice(0, 14).join(' | '));
await frames('editor'); await measure('editor');

await step('next', () => pg.getByText('Next', { exact: true }).last().click());
await pg.waitForTimeout(2500);
console.log('PREVIEW TEXT', (await pg.locator('body').innerText()).split('\n').filter(Boolean).slice(0, 20).join(' | '));
console.log('PREVIEW LABELS', (await pg.$$eval('[aria-label]', (e) => e.map((x) => x.getAttribute('aria-label')))).join(' | ').slice(0, 900));
await frames('preview'); await measure('preview');

await step('caption', async () => {
  await pg.getByLabel('Caption', { exact: true }).last().click(); await pg.keyboard.type('E2E slideshow test');
  await pg.waitForTimeout(500);
  for (let i = 0; i < 2; i++) { await pg.getByText('Next', { exact: true }).last().click(); await pg.waitForTimeout(1200); }
});
console.log('STEP3 audio', JSON.stringify(await slide()));
await step('post', () => pg.getByText(/^Post( · \d+%)?$/).last().click());
await pg.waitForTimeout(12000);
console.log('AFTER POST TEXT', (await pg.locator('body').innerText()).split('\n').filter(Boolean).slice(0, 20).join(' | '));
await step('home', () => pg.getByLabel('Home', { exact: true }).first().click());
await pg.waitForTimeout(3000);
await pg.mouse.click(30, 400);
await pg.waitForTimeout(1500);
await frames('feed'); await measure('feed');
await pg.mouse.move(195, 400); await pg.mouse.wheel(0, 900);
await pg.waitForTimeout(3000);
console.log('AFTER SCROLL', JSON.stringify(await slide()), 'audible', (await audit()).audible);
await b.close();
