// Two-account (host + viewer) Live UI E2E at 390x844 against the mobile web preview on :3000.
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
const pw = createRequire('/tmp/pw/package.json')('playwright');
const { createClient } = createRequire('/workspace/app/mobile/package.json')('@supabase/supabase-js');
const src = readFileSync('/workspace/app/mobile/src/lib/supabase.ts', 'utf8');
const url = src.match(/SUPABASE_URL = '([^']+)'/)[1];
const key = src.match(/SUPABASE_ANON_KEY =\s*'([^']+)'/)[1];
class NoWS { close() {} }
const OUT = '/workspace/_archive/parity';
const layout = process.argv[2] || 'seats';
const mode = process.argv[3] || 'Video live';
const credFile = '/tmp/pw/live-cred.json';
const creds = existsSync(credFile) ? JSON.parse(readFileSync(credFile, 'utf8')) : {};
for (const who of ['host', 'viewer']) {
  if (creds[who]) continue;
  const c = { email: `live${who}${Date.now()}@example.com`, password: 'E2e!pass12345' };
  const sb = createClient(url, key, { auth: { persistSession: false }, realtime: { transport: NoWS } });
  const r = await sb.auth.signUp({ email: c.email, password: c.password, options: { data: { username: `e2e${who}${Date.now() % 100000}` } } });
  console.log('signup', who, r.error?.message ?? 'ok');
  c.id = r.data.user?.id; creds[who] = c;
}
writeFileSync(credFile, JSON.stringify(creds));

const results = [];
const b = await pw.chromium.launch();
async function open(who) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
  const pg = await ctx.newPage();
  pg.on('pageerror', (e) => console.log(who, 'PAGEERR', e.message));
  await pg.goto('http://localhost:3000', { waitUntil: 'networkidle' });
  await pg.waitForTimeout(1500);
  await pg.getByPlaceholder('you@example.com or +251 9…').fill(creds[who].email);
  await pg.getByPlaceholder('••••••••').fill(creds[who].password);
  await pg.getByText(/^(Log in|Sign in|Login)$/i).last().click();
  await pg.waitForTimeout(4000);
  await ctx.storageState({ path: `/tmp/pw/state-${who}.json` });
  return pg;
}
const text = async (pg) => (await pg.locator('body').innerText());
async function step(name, fn) {
  try { const r = await fn(); if (r === false) throw new Error('assertion false'); results.push([name, 'OK']); console.log('OK  ', name); }
  catch (e) { results.push([name, 'FAIL']); console.log('FAIL', name, e.message.split('\n')[0]); for (const [w, pg] of [['h', host], ['v', viewer]]) { if (!pg || pg.isClosed()) continue; await pg.screenshot({ path: `/tmp/pw/fail-${results.length}-${w}.png` }).catch(() => 0); console.log('  ', w, (await pg.locator('body').innerText().catch(() => '')).split('\n').filter(Boolean).slice(0, 25).join(' | ')); } if (results.filter((r) => r[1] === 'FAIL').length >= 2) process.exit(1); }
}
const see = async (pg, re, t = 8000) => { await pg.getByText(re).first().waitFor({ timeout: t }); return true; };
const lbl = (pg, l) => pg.getByLabel(l, { exact: true }).first();

let host, viewer;
host = await open('host');
viewer = await open('viewer');

await step('host: Go Live form', async () => {
  await host.getByText('Live', { exact: true }).last().click(); await host.waitForTimeout(1500);
  await host.getByText('Go Live', { exact: true }).first().click(); await host.waitForTimeout(800);
  const [fc] = await Promise.all([host.waitForEvent('filechooser'), lbl(host, 'Pick cover photo').click()]);
  await fc.setFiles('/tmp/pw/p1.jpg'); await host.waitForTimeout(1500);
  await host.getByPlaceholder('Live title (optional)').fill('E2E parity live');
  await host.getByText(mode, { exact: true }).first().click();
  if (layout !== 'fullscreen') { await host.getByText(/^Seats/).first().click().catch(() => undefined); await lbl(host, layout === 'seats' ? 'Layout 1' : 'Layout 2').click(); }
  await host.getByText('Go Live', { exact: true }).last().click();
  return see(host, /End Live/, 20000);
});
await host.waitForTimeout(2000);
await host.screenshot({ path: `${OUT}/mob_live_host.png` });

await step('viewer: list shows room with cover', async () => {
  await viewer.getByText('Live', { exact: true }).last().click(); await viewer.waitForTimeout(3000);
  await viewer.screenshot({ path: `${OUT}/mob_live_list.png` });
  const box = await viewer.getByText('now', { exact: true }).first().boundingBox();
  console.log('header y', box?.y);
  return (await viewer.locator('img').count()) > 0 && (await viewer.locator('[data-testid="live-featured"] img').count()) > 0;
});
await step('viewer: enter room', async () => { await viewer.locator('[data-testid="live-featured"]').click(); return see(viewer, /Say something|Top viewers|Follow/, 10000).catch(() => lbl(viewer, 'Leave live').waitFor({ timeout: 5000 }).then(() => true)); });
await viewer.waitForTimeout(4000);
await step('host sees viewer count 2', async () => { await host.waitForTimeout(3500); return (await lbl(host, 'Top viewers').innerText()).includes('2'); });
await step('viewers list sheet', async () => { await lbl(host, 'Top viewers').click(); await host.waitForTimeout(800); const ok = (await text(host)).includes('Top 1'); await host.keyboard.press('Escape'); await host.mouse.click(195, 60); await host.waitForTimeout(500); return ok; });

await step('viewer comment → host sees', async () => {
  await lbl(viewer, 'Comments').click(); await viewer.waitForTimeout(500);
  await viewer.getByPlaceholder('Say something nice…').first().fill('hello from viewer'); await lbl(viewer, 'Send comment').click();
  return see(host, /hello from viewer/, 9000);
});
await step('host comment → viewer sees', async () => {
  await lbl(host, 'Comments').click(); await host.waitForTimeout(500);
  await host.getByPlaceholder('Say something to your viewers…').first().fill('welcome viewer'); await lbl(host, 'Send comment').click();
  return see(viewer, /welcome viewer/, 9000);
});
await step('viewer like → host like count', async () => {
  const before = await text(host);
  await lbl(viewer, 'Like').click(); await host.waitForTimeout(4500);
  return (await text(host)) !== before;
});
await step('viewer gift box → send gift', async () => {
  const cnt = async () => ((await text(host)).match(/🎁 (\d+)/) ?? [])[1];
  const before = await cnt();
  await lbl(viewer, 'Gift box').click(); await viewer.waitForTimeout(600);
  await viewer.locator('[data-testid^="gift-"]').first().click();
  const banner = await host.getByTestId('gift-banner').waitFor({ timeout: 8000 }).then(() => true).catch(() => false);
  await host.waitForTimeout(1500);
  await lbl(viewer, 'Close panel').click().catch(() => undefined);
  const after = await cnt(); console.log('   gift', before, '→', after, 'banner', banner);
  return banner && after !== before;
});
await step('viewer request seat → host accepts', async () => {
  await lbl(viewer, 'Join a seat').click(); await viewer.waitForTimeout(500);
  await viewer.getByText('Ask the host', { exact: true }).click(); await viewer.waitForTimeout(500);
  await lbl(viewer, 'Close panel').click().catch(() => undefined);
  await host.waitForTimeout(3500);
  await lbl(host, 'Seat requests').click(); await host.waitForTimeout(600);
  await host.getByLabel(/^Accept /).first().click(); await host.waitForTimeout(800);
  await lbl(host, 'Close panel').click().catch(() => undefined);
  await viewer.waitForTimeout(4000);
  return lbl(viewer, 'Mute microphone').isVisible();
});
await viewer.screenshot({ path: `${OUT}/mob_live_viewer.png` });
await step('viewer mic mute → host sees', async () => {
  await lbl(viewer, 'Mute microphone').click(); await viewer.waitForTimeout(600); await viewer.getByText('OK', { exact: true }).last().click(); await host.waitForTimeout(4500);
  return (await host.locator('[aria-label$=" seat"]').count()) >= 2;
});
await step('viewer leave seat', async () => {
  await lbl(viewer, 'Join a seat').click(); await viewer.waitForTimeout(500);
  await viewer.getByText('Leave my seat', { exact: true }).click(); await viewer.waitForTimeout(1500);
  await lbl(viewer, 'Close panel').click().catch(() => undefined);
  return !(await lbl(viewer, 'Unmute microphone').isVisible().catch(() => false));
});
await step('share panel', async () => { await lbl(viewer, 'More').click(); await viewer.waitForTimeout(500); await viewer.getByText('Share live', { exact: true }).click(); await viewer.waitForTimeout(1200); const ok = /SHARE LIVE|Share live/i.test(await text(viewer)); await lbl(viewer, 'Close panel').click().catch(() => undefined); return ok; });
await step('host settings: comments off → viewer sees', async () => {
  await lbl(host, 'More').click(); await host.waitForTimeout(500);
  await host.getByText('Live settings', { exact: true }).click(); await host.waitForTimeout(600);
  await lbl(host, 'Allow comments').click(); await viewer.waitForTimeout(4500);
  const ok = (await text(viewer)).includes('Comments are turned off');
  await lbl(host, 'Allow comments').click(); await lbl(host, 'Close panel').click().catch(() => undefined);
  return ok;
});
await step('games panel', async () => { await lbl(viewer, 'Live games').click(); await viewer.waitForTimeout(500); const ok = (await text(viewer)).includes('Car Racing'); await lbl(viewer, 'Close panel').click(); return ok; });
await step('viewer leave → host count 1', async () => {
  await lbl(viewer, 'Leave live').click(); await viewer.waitForTimeout(1500);
  await host.waitForTimeout(5000);
  return (await lbl(host, 'Top viewers').innerText()).trim().startsWith('1');
});
await step('host End → summary', async () => {
  await host.getByText('End Live', { exact: true }).click(); await host.waitForTimeout(500);
  await host.getByText('End live', { exact: true }).last().click();
  return see(host, /Live ended/, 10000);
});
await host.screenshot({ path: `/tmp/pw/summary.png` });
await step('ended room removed from list', async () => { await viewer.waitForTimeout(3000); await viewer.reload({ waitUntil: 'networkidle' }); await viewer.waitForTimeout(2000); await viewer.getByText('Live', { exact: true }).last().click(); await viewer.waitForTimeout(2500); return (await viewer.getByText('E2E parity live').count()) === 0; });
console.log('RESULTS', JSON.stringify(results));
await b.close();
