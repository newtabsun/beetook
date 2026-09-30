// UI E2E step runner: reuses the logged-in state, runs a list of actions and dumps texts/labels + screenshot per step.
import { createRequire } from 'node:module';
const pw = createRequire('/tmp/pw/package.json')('playwright');
const steps = JSON.parse(process.argv[2] || '[]');
const b = await pw.chromium.launch();
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, storageState: '/tmp/pw/state.json' });
const pg = await ctx.newPage();
pg.on('pageerror', (e) => console.log('PAGEERR', e.message));
pg.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 200)); });
await pg.goto('http://localhost:3000', { waitUntil: 'networkidle' });
await pg.waitForTimeout(2000);
for (const [i, s] of steps.entries()) {
  try {
    if (s.label) await pg.getByLabel(s.label, { exact: true }).first().click();
    if (s.text) await pg.getByText(s.text, { exact: true }).last().click();
    if (s.files) {
      const [fc] = await Promise.all([pg.waitForEvent('filechooser'), pg.getByText(s.pick, { exact: true }).last().click()]);
      await fc.setFiles(s.files);
    }
    if (s.fill) await pg.getByPlaceholder(s.fill[0]).first().fill(s.fill[1]);
    if (s.type) { await pg.getByLabel(s.type[0], { exact: true }).first().click(); await pg.keyboard.type(s.type[1]); }
    await pg.waitForTimeout(s.wait ?? 1200);
  } catch (e) { console.log(`STEP ${i} FAIL`, JSON.stringify(s), e.message.split('\n')[0]); }
  if (s.shot) await pg.screenshot({ path: s.shot });
}
console.log('VIDEOS', JSON.stringify(await pg.$$eval('video', (vs) => vs.map((v) => ({ src: v.src.slice(0, 40), rs: v.readyState, d: v.duration, t: v.currentTime, err: v.error?.message, w: v.clientWidth, h: v.clientHeight })))));
console.log('TEXT', (await pg.locator('body').innerText()).split('\n').filter(Boolean).slice(0, 60).join(' | '));
console.log('LABELS', (await pg.$$eval('[aria-label]', (els) => els.map((e) => e.getAttribute('aria-label')))).join(' | '));
await b.close();
