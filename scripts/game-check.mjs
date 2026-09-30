// UI-click check: Car Racing play (distance grows, game over + restart), all game tiles, mic confirm, host gift.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const pw = createRequire('/tmp/pw/package.json')('playwright');
const OUT = '/workspace/_archive/parity';
const creds = JSON.parse(readFileSync('/tmp/pw/live-cred.json', 'utf8'));
const b = await pw.chromium.launch();
const pg = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
const L = (l) => pg.getByLabel(l, { exact: true }).first();
const res = [];
const ok = (n, c, extra = '') => res.push(`${c ? 'OK' : 'FAIL'} ${n} ${extra}`);
await pg.goto('http://localhost:3000', { waitUntil: 'networkidle' }); await pg.waitForTimeout(1500);
await pg.getByPlaceholder('you@example.com or +251 9…').fill(creds.host.email);
await pg.getByPlaceholder('••••••••').fill(creds.host.password);
await pg.getByText(/^(Log in|Sign in|Login)$/i).last().click(); await pg.waitForTimeout(4000);
await pg.getByText('Live', { exact: true }).last().click(); await pg.waitForTimeout(1500);
await pg.getByText('Go Live', { exact: true }).first().click(); await pg.waitForTimeout(800);
const [fc] = await Promise.all([pg.waitForEvent('filechooser'), L('Pick cover photo').click()]);
await fc.setFiles('/tmp/pw/p1.jpg'); await pg.waitForTimeout(1500);
await pg.getByPlaceholder('Live title (optional)').fill('Game check live');
await pg.getByText(/^Seats/).first().click().catch(() => undefined);
await pg.getByText('Go Live', { exact: true }).last().click();
await pg.getByText(/End Live/).first().waitFor({ timeout: 20000 }); await pg.waitForTimeout(2000);
// mic confirm
await L('Mute microphone').click(); await pg.waitForTimeout(600);
const micCard = await pg.getByText('Mute microphone?').isVisible();
await pg.screenshot({ path: `${OUT}/mob_mic_confirm.png` });
await pg.getByText('OK', { exact: true }).last().click(); await pg.waitForTimeout(1500);
ok('mic confirm card', micCard, `muted=${await L('Unmute microphone').isVisible()}`);
// host gift: host has no gift button (web same: giftsOn && !isHost)
ok('host gift button hidden (web parity)', !(await L('Gift box').isVisible()));
// games panel
await L('Live games').click(); await pg.waitForTimeout(700);
await pg.screenshot({ path: `${OUT}/mob_game_panel.png` });
for (const n of ['Front War', 'Motor Racing', 'Marathon', 'Boxing Match', 'Shootout', 'Number Spin', 'Fast Tap', 'Gift Bomb']) {
  const v = await pg.getByText(n, { exact: true }).last().isVisible(); ok(`tile ${n}`, v);
}
await pg.getByText('Car Racing', { exact: true }).last().click(); await pg.waitForTimeout(1500);
await pg.screenshot({ path: `${OUT}/mob_game_car_setup.png` });
await pg.getByTestId('start-race').click(); await pg.waitForTimeout(800);
for (let i = 0; i < 6; i++) { await pg.getByTestId('p1-gas').click(); await pg.waitForTimeout(150); }
await pg.getByTestId('p2-brake').click();
// fps
const fps = await pg.evaluate(() => new Promise((r) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 2000) requestAnimationFrame(f); else r(Math.round(n / 2)); }; requestAnimationFrame(f); }));
const d1 = await pg.getByTestId('p1-distance').innerText(); const d2 = await pg.getByTestId('p2-distance').innerText();
const lead = await pg.getByTestId('lead-banner').innerText();
await pg.screenshot({ path: `${OUT}/mob_game_car_race.png` });
ok('race distance/leader', parseFloat(d1) > parseFloat(d2) && /LEADER: PLAYER 1/.test(lead), `p1=${d1} p2=${d2} "${lead}" fps=${fps}`);
await pg.getByTestId('winner-text').waitFor({ timeout: 140000 });
const win = await pg.getByTestId('winner-text').innerText();
await pg.screenshot({ path: `${OUT}/mob_game_car_finish.png` });
ok('game over + winner', /PLAYER 1 WINS/.test(win), win);
await pg.getByTestId('restart-race').click(); await pg.waitForTimeout(500);
ok('restart → setup', await pg.getByTestId('start-race').isVisible());
await L('Close').click(); await pg.waitForTimeout(800);
await pg.getByText('End Live', { exact: true }).first().click(); await pg.waitForTimeout(500);
await pg.getByText(/^End live$/).last().click(); await pg.waitForTimeout(3000);
console.log('RESULTS\n' + res.join('\n'));
await b.close();
