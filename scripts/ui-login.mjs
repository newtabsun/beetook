// UI E2E login step: creates (once) a test account, logs in through the UI and dumps clickable labels.
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
const pw = createRequire('/tmp/pw/package.json')('playwright');
const req = createRequire('/workspace/app/mobile/package.json');
const { createClient } = req('@supabase/supabase-js');
const src = readFileSync('/workspace/app/mobile/src/lib/supabase.ts', 'utf8');
const url = src.match(/SUPABASE_URL = '([^']+)'/)[1];
const key = src.match(/SUPABASE_ANON_KEY =\s*'([^']+)'/)[1];
class NoWS { close() {} }
const credFile = '/tmp/pw/cred.json';
let cred = existsSync(credFile) ? JSON.parse(readFileSync(credFile, 'utf8')) : null;
if (!cred) {
  cred = { email: `uie2e${Date.now()}@example.com`, password: 'E2e!pass12345' };
  const sb = createClient(url, key, { auth: { persistSession: false }, realtime: { transport: NoWS } });
  const r = await sb.auth.signUp({ email: cred.email, password: cred.password });
  console.log('signup', r.error?.message ?? 'ok', r.data.user?.id);
  cred.id = r.data.user?.id;
  writeFileSync(credFile, JSON.stringify(cred));
}
const b = await pw.chromium.launch();
const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
const pg = await ctx.newPage();
pg.on('pageerror', (e) => console.log('PAGEERR', e.message));
await pg.goto('http://localhost:3000', { waitUntil: 'networkidle' });
await pg.waitForTimeout(1500);
await pg.getByPlaceholder('you@example.com or +251 9…').fill(cred.email);
await pg.getByPlaceholder('••••••••').fill(cred.password);
console.log('texts', (await pg.locator('body').innerText()).split('\n').filter(Boolean).slice(0, 30));
await pg.getByText(/^(Log in|Sign in|Login)$/i).last().click();
await pg.waitForTimeout(4000);
await pg.screenshot({ path: '/tmp/pw/s1.png' });
console.log('labels', await pg.$$eval('[aria-label]', (els) => els.map((e) => e.getAttribute('aria-label'))));
await ctx.storageState({ path: '/tmp/pw/state.json' });
await b.close();
