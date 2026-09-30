// Opens Live panels/dialogs/games at a given viewport and reports elements that overflow the 430px phone frame.
import { createRequire } from 'node:module';
import { readFileSync, mkdirSync } from 'node:fs';
const pw = createRequire('/tmp/pw/package.json')('playwright');
const [W, H] = (process.argv[2] || '1280x800').split('x').map(Number);
const tag = W > 500 ? 'desk' : 'mob';
const OUT = '/workspace/_archive/parity';
mkdirSync(OUT, { recursive: true });
const creds = JSON.parse(readFileSync('/tmp/pw/live-cred.json', 'utf8'));
const b = await pw.chromium.launch();
const pg = await (await b.newContext({ viewport: { width: W, height: H } })).newPage();
const L = (l) => pg.getByLabel(l, { exact: true }).first();
const res = [];
const quick = process.argv[3] === 'quick';
async function check(name, fn) {
  try {
    await fn(); await pg.waitForTimeout(900);
    const left = Math.max(0, (W - 430) / 2), right = left + Math.min(430, W);
    const bad = await pg.evaluate(([l, r]) => [...document.querySelectorAll('body *')].filter((e) => {
      const b = e.getBoundingClientRect(); const cs = getComputedStyle(e);
      return b.width > 0 && b.height > 0 && cs.visibility !== 'hidden' && cs.opacity !== '0' && (b.left < l - 1 || b.right > r + 1) && !(b.left <= 0 && b.right >= window.innerWidth) && !e.closest('[data-offscreen]') && !(() => { let p = e.parentElement; while (p) { const s = getComputedStyle(p); if (/(auto|scroll|hidden)/.test(s.overflowX)) { const q = p.getBoundingClientRect(); if (q.left >= l - 1 && q.right <= r + 1) return true; } p = p.parentElement; } return false; })();
    }).map((e) => { const b = e.getBoundingClientRect(); return `${e.tagName}${e.getAttribute('aria-label') ? '[' + e.getAttribute('aria-label') + ']' : ''}${e.getAttribute('placeholder') ? '{' + e.getAttribute('placeholder') + '}' : ''}(${Math.round(b.left)}-${Math.round(b.right)}) ${(e.innerText || '').slice(0, 20).replace(/\n/g, ' ')}`; }), [left, right]);
    await pg.screenshot({ path: `${OUT}/${tag}_${name}.png` });
    res.push([name, bad.length === 0 ? 'OK' : `OVERFLOW ${bad.length}: ${bad.slice(0, 4).join(' | ')}`]);
  } catch (e) { res.push([name, 'ERR ' + e.message.split('\n')[0]]); }
}
const close = async () => { await pg.keyboard.press('Escape'); await pg.waitForTimeout(400); };
await pg.goto('http://localhost:3000', { waitUntil: 'networkidle' }); await pg.waitForTimeout(1500);
await pg.getByPlaceholder('you@example.com or +251 9…').fill(creds.host.email);
await pg.getByPlaceholder('••••••••').fill(creds.host.password);
await pg.getByText(/^(Log in|Sign in|Login)$/i).last().click(); await pg.waitForTimeout(4000);
await check('home', async () => {});
if (quick) { console.log('RESULTS', JSON.stringify(res)); await b.close(); process.exit(0); }
await check('create_sheet', async () => { await pg.getByLabel(/create/i).first().click(); });
await close(); await pg.goto('http://localhost:3000', { waitUntil: 'networkidle' }); await pg.waitForTimeout(2500);
await pg.getByText('Live', { exact: true }).last().click(); await pg.waitForTimeout(1500);
await pg.getByText('Go Live', { exact: true }).first().click(); await pg.waitForTimeout(800);
await check('dialog_cover_required', async () => { await pg.getByText('Go Live', { exact: true }).last().click(); });
const [fc] = await Promise.all([pg.waitForEvent('filechooser'), L('Pick cover photo').click()]);
await fc.setFiles('/tmp/pw/p1.jpg'); await pg.waitForTimeout(1500);
await pg.getByPlaceholder('Live title (optional)').fill('Frame check live');
await pg.getByText(/^Seats/).first().click().catch(() => undefined);
await L('Layout 1').click().catch(() => undefined);
await check('golive_form', async () => {});
await pg.getByText('Go Live', { exact: true }).last().click();
await pg.getByText(/End Live/).first().waitFor({ timeout: 20000 }); await pg.waitForTimeout(2000);
await check('live_host', async () => {});
await check('host_seat_card', async () => { await pg.getByText('🐝').first().click().catch(async () => { await pg.locator('[data-testid^="seat"]').first().click(); }); });
await close();
await check('top_viewers', async () => { await L('Top viewers').click(); }); await close();
for (const [n, l] of [['seat_requests_panel', 'Seat requests'], ['games_panel', 'Live games'], ['more_menu', 'More']]) {
  await check(n, async () => { await pg.getByLabel(new RegExp(`^${l}`)).first().click(); }); await close();
}
await check('share_panel', async () => { await L('More').click(); await pg.waitForTimeout(500); await pg.getByText(/^Share/).first().click(); }); await close();
await check('settings_panel', async () => { await L('More').click(); await pg.waitForTimeout(500); await pg.getByText(/settings/i).first().click(); }); await close();
await check('comment_input', async () => { await L('Comments').click(); });
await close();
await check('mic_toggle', async () => { await L('Mute microphone').click(); });
await pg.getByLabel(/^Live games/).first().click(); await pg.waitForTimeout(600);
await check('car_racing', async () => { await pg.getByText('Car Racing', { exact: true }).last().click({ timeout: 8000 }); await pg.waitForTimeout(3000); });
await L('Close').click().catch(() => undefined); await pg.waitForTimeout(600);
await check('game_coming_soon_toast', async () => { await pg.getByLabel(/^Live games/).first().click(); await pg.waitForTimeout(500); await pg.getByText('Marathon', { exact: true }).first().click(); });
await close();
await check('end_confirm', async () => { await pg.getByText('End Live', { exact: true }).first().click(); });
await check('end_summary', async () => { await pg.getByText(/^End live$/).last().click(); await pg.getByText('Live ended').waitFor({ timeout: 10000 }); });
await pg.getByText('Done').first().click().catch(() => undefined); await pg.waitForTimeout(1000);
await check('profile', async () => { await pg.getByText('Profile', { exact: true }).last().click(); await pg.waitForTimeout(1500); });
await check('profile_menu', async () => { await pg.getByLabel(/menu|settings/i).first().click(); }); await close();
await check('wallet', async () => { await pg.getByText(/Wallet|Coins/).first().click(); await pg.waitForTimeout(1500); });
console.log('RESULTS', JSON.stringify(res));
await b.close();
