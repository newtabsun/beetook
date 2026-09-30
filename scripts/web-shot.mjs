// Web prototype screenshot runner (390x844): runs steps against http://127.0.0.1:5199 and dumps texts/labels.
import { createRequire } from 'node:module';
const pw = createRequire('/tmp/pw/package.json')('playwright');
const steps = JSON.parse(process.argv[2] || '[]');
const b = await pw.chromium.launch();
const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
if (process.env.VIP) await ctx.addInitScript(() => localStorage.setItem('beetook_vip', JSON.stringify({ expiresAt: Date.now() + 864e5 })));
const pg = await ctx.newPage();
pg.on('pageerror', (e) => console.log('PAGEERR', e.message));
await pg.goto(process.env.URL || 'http://127.0.0.1:5199/', { waitUntil: 'networkidle' });
await pg.waitForTimeout(2500);
for (const [i, s] of steps.entries()) {
  try {
    if (s.label) await pg.getByLabel(s.label, { exact: true }).first().click();
    if (s.text) await pg.getByText(s.text, { exact: true }).last().click();
    if (s.role) await pg.getByRole('button', { name: s.role }).first().click();
    if (s.title) await pg.locator(`[title="${s.title}"]`).first().click();
    if (s.files) await pg.locator(`input[type=file][accept="${s.accept}"]`).first().setInputFiles(s.files);
    if (s.fill) await pg.getByPlaceholder(s.fill[0]).first().fill(s.fill[1]);
    await pg.waitForTimeout(s.wait ?? 1200);
  } catch (e) { console.log(`STEP ${i} FAIL`, JSON.stringify(s), e.message.split('\n')[0]); }
  if (s.shot) await pg.screenshot({ path: s.shot });
}
console.log('TEXT', (await pg.locator('body').innerText()).split('\n').filter(Boolean).slice(0, 50).join(' | '));
console.log('LABELS', (await pg.$$eval('[aria-label]', (els) => els.map((e) => e.getAttribute('aria-label')))).join(' | '));
console.log("TITLES", (await pg.$$eval("[title]", (els) => els.map((e) => e.getAttribute("title")))).join(" | "));
await b.close();
