// Profile ☰ menu UI-click check (Wallet → Follow us) on real Supabase; screenshots → _archive/parity/mob_menu_*.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const pw = createRequire('/tmp/pw/package.json')('playwright');
const { createClient } = createRequire('/workspace/app/mobile/package.json')('@supabase/supabase-js');
const src = readFileSync('/workspace/app/mobile/src/lib/supabase.ts', 'utf8');
const url = src.match(/SUPABASE_URL = '([^']+)'/)[1];
const key = src.match(/SUPABASE_ANON_KEY =\s*'([^']+)'/)[1];
class NoWS { close() {} }
const OUT = '/workspace/_archive/parity';
const res = [];
const ok = (n, c, d = '') => { res.push([c ? 'OK' : 'FAIL', n, d]); console.log(c ? 'OK  ' : 'FAIL', n, d); };

for (const [vw, vh, tag] of [[390, 844, 'm'], [1280, 800, 'd']]) {
  const email = `menue2e${Date.now()}@example.com`, password = 'E2e!pass12345';
  const sb = createClient(url, key, { auth: { persistSession: false }, realtime: { transport: NoWS } });
  await sb.auth.signUp({ email, password });
  const b = await pw.chromium.launch();
  const pg = await (await b.newContext({ viewport: { width: vw, height: vh } })).newPage();
  pg.on('pageerror', (e) => console.log('PAGEERR', e.message));
  const shot = (n) => pg.screenshot({ path: `${OUT}/mob_menu_${n}${tag === 'd' ? '_desk' : ''}.png` });
  const lbl = (l) => pg.locator(`[aria-label="${l}"]`).last();
  const body = () => pg.locator('body').innerText();
  const openMenu = async (item) => {
    await lbl('Profile').click(); await pg.waitForTimeout(1200);
    await lbl('Menu').click(); await pg.waitForTimeout(600);
    await lbl(item).click(); await pg.waitForTimeout(1800);
  };
  const back = async () => { await lbl('Back').click(); await pg.waitForTimeout(800); };
  const navHidden = async () => !(await pg.locator('[aria-label="Profile"]').count());

  await pg.goto('http://localhost:3000', { waitUntil: 'networkidle' });
  await pg.waitForTimeout(1500);
  await pg.getByPlaceholder('you@example.com or +251 9…').fill(email);
  await pg.getByPlaceholder('••••••••').fill(password);
  await pg.getByText(/^(Log in|Sign in|Login)$/i).last().click();
  await pg.waitForTimeout(4000);
  const reload = async () => { await pg.reload({ waitUntil: 'networkidle' }); await pg.waitForTimeout(3000); };

  // Wallet
  await openMenu('Wallet'); await shot('wallet');
  ok(`${tag} wallet full-screen, nav hidden`, await navHidden());
  const bal0 = await pg.getByTestId('wallet-balance').innerText();
  await pg.locator('[aria-label="Recharge"]').first().click(); await pg.waitForTimeout(800);
  await pg.locator('[aria-label^="Pack "]').nth(1).click(); await pg.waitForTimeout(300); await shot('wallet_recharge');
  await lbl('Or enter an amount (ETB)').fill('1000'); await pg.getByText(/^Recharge .*ETB/).last().click(); await pg.waitForTimeout(2500);
  const bal1 = await pg.getByTestId('wallet-balance').innerText();
  ok(`${tag} recharge RPC`, bal1 !== bal0, `${bal0} → ${bal1}`);
  await pg.locator('[aria-label="Payment method"]').first().click(); await pg.waitForTimeout(400); await lbl('CBE Birr').click(); await pg.waitForTimeout(1200);
  await reload(); await openMenu('Wallet');
  await pg.locator('[aria-label="Withdraw"]').first().click(); await pg.waitForTimeout(400);
  await lbl('Coins to withdraw').fill('1000'); await lbl('Account / phone number').fill('1000123456');
  await shot('wallet_withdraw');
  await lbl('Request withdrawal').click(); await pg.waitForTimeout(2500);
  await reload(); await openMenu('Wallet');
  const t = await body();
  ok(`${tag} wallet persists after reload`, t.includes('Pending') && t.includes('Recharge'), '');
  await pg.locator('[aria-label="Payment method"]').first().click(); await pg.waitForTimeout(600);
  ok(`${tag} default method persists`, (await pg.locator('[aria-label="CBE Birr"]').last().evaluate((e) => getComputedStyle(e).borderColor)).includes('165'));
  await pg.mouse.click(vw / 2, 30); await pg.waitForTimeout(300); await back();

  // Analytics
  await openMenu('Analytics'); await shot('analytics'); ok(`${tag} analytics`, (await body()).includes('Dashboard') && await navHidden()); await back();
  // VIP
  await openMenu('VIP'); await shot('vip');
  await lbl('Auto-renew').click(); await pg.waitForTimeout(1200);
  await pg.getByText('Subscribe · 12,500 coins').click(); await pg.waitForTimeout(2500);
  await reload(); await openMenu('VIP');
  ok(`${tag} VIP subscribe + auto-renew persist`, (await pg.getByTestId('vip-member').count()) > 0 && (await lbl('Auto-renew').locator('[data-testid=toggle-on]').count()) > 0);
  await shot('vip_member'); await back();
  // Settings
  await openMenu('Settings & privacy'); await shot('settings');
  await lbl('Private account').click(); await lbl('Data saver').click(); await pg.getByText('friends', { exact: true }).click();
  await pg.waitForTimeout(1500);
  await lbl('Phone number').click(); await pg.waitForTimeout(400);
  await pg.getByPlaceholder('+251 9xx xxx xxx').fill('+251911' + String(Date.now()).slice(-6));
  await pg.getByText('Save number').click(); await pg.waitForTimeout(2000);
  await lbl('Remove account').click(); await pg.waitForTimeout(400); await shot('settings_remove');
  await pg.getByText('Cancel — keep my account').click(); await pg.waitForTimeout(300);
  await reload(); await openMenu('Settings & privacy');
  ok(`${tag} settings persist`, (await lbl('Private account').locator('[data-testid=toggle-on]').count()) > 0 && (await lbl('Data saver').locator('[data-testid=toggle-on]').count()) > 0 && (await body()).includes('+251911'));
  await back();
  // Help
  await openMenu('Help & support'); await lbl('Open chat').click(); await pg.waitForTimeout(1000);
  await lbl('Support message').fill('menu e2e hello'); await lbl('Send').click(); await pg.waitForTimeout(2000);
  await shot('help_chat');
  await reload(); await openMenu('Help & support'); await lbl('Open chat').click(); await pg.waitForTimeout(1500);
  ok(`${tag} support chat persists`, (await pg.getByTestId('support-msg').count()) >= 1);
  await pg.mouse.click(vw / 2, 30); await pg.waitForTimeout(300); await back();
  // About / Share / Rank / Follow
  await openMenu('About Bee Took'); await shot('about'); ok(`${tag} about`, (await body()).includes('Version 1.4.0') && await navHidden()); await back();
  await openMenu('Share profile'); await pg.waitForTimeout(800); await shot('share'); ok(`${tag} share QR`, (await pg.getByTestId('share-qr').locator('svg').count()) > 0); await back();
  await openMenu('Rank'); await shot('rank'); ok(`${tag} rank shows me with coins`, (await pg.getByTestId('rank-me').innerText()).length > 0); await back();
  await openMenu('Follow us'); await shot('follow'); ok(`${tag} follow us links from DB`, (await body()).includes('https://t.me/beetook')); await back();
  ok(`${tag} back → profile, nav visible`, !(await navHidden()));

  // cleanup: delete account through the real RPC
  await sb.auth.signInWithPassword({ email, password });
  const d = await sb.rpc('app_9e1318caf6_delete_account');
  ok(`${tag} cleanup delete_account`, !d.error, d.error?.message ?? '');
  await b.close();
}
console.log(`\n${res.filter((r) => r[0] === 'OK').length}/${res.length} OK`);
