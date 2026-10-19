// Repeatable simulation of the live-race fixes. Run: node scripts/race-sim.mjs
// 1. new carState (incremental cache) == old carState (rebuilt from scratch) for random move lists;
// 2. a supporter batch arriving late: the old picture jumps, the limited picture glides;
// 3. a phone with a wrong clock: server-aligned time removes the offset.
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const out = '/tmp/race-sim';
mkdirSync(out, { recursive: true });
const build = (src, name) => {
  const js = ts.transpileModule(readFileSync(src, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  writeFileSync(`${out}/${name}.cjs`, js);
  return require(`${out}/${name}.cjs`);
};
const cur = build('src/features/games/carRace.ts', 'new');
const view = build('src/features/games/raceView.ts', 'view');
const clock = build('src/lib/serverClock.ts', 'clock');
const old = process.argv[2] ? build(process.argv[2], 'old') : null;

let fails = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fails++; };

const T0 = Date.UTC(2026, 9, 19, 12, 0, 0);
const mv = (i, side, kind, tSec) => ({ action_id: `a${i}`, session_id: 's', actor_id: 'u', side, kind, coins: 10, reward: 0, created_at: new Date(T0 + tSec * 1000).toISOString() });

// ---- 1. equivalence + incremental growth ----
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
let maxDiff = 0;
for (let run = 0; run < 20; run++) {
  const moves = [];
  for (let step = 0; step < 40; step++) {
    const t = rnd() * 120;
    moves.push(mv(`${run}-${step}`, rnd() < 0.5 ? 0 : 1, rnd() < 0.7 ? 'gas' : 'brake', t));
    const list = [...moves]; // new array identity, like React state
    for (const side of [0, 1]) for (const now of [T0 + 5000, T0 + 61000, T0 + 119000]) {
      const a = cur.carState(list, side, T0, 120, now, `r${run}`);
      const b = cur.carState([...list], side, T0, 120, now, `fresh${run}-${step}`);
      maxDiff = Math.max(maxDiff, Math.abs(a.d - b.d), Math.abs(a.v - b.v));
      if (old) { const c = old.carState([...list], side, T0, 120, now, `o${run}-${step}`); maxDiff = Math.max(maxDiff, Math.abs(a.d - c.d), Math.abs(a.v - c.v)); }
    }
  }
}
ok(maxDiff < 1e-9, `incremental cache equals a fresh rebuild${old ? ' and the old implementation' : ''} (max diff ${maxDiff.toExponential(1)})`);

// ---- 2. late supporter batch ----
// Two cars side by side for 30 s, then 25 supporter gas taps for car B whose server timestamps are 1.2 s old
// when the batch finally reaches the phone (network stall).
const scale = 0.3 * cur.baselineDistance(120);
const base = [];
for (let i = 0; i < 6; i++) { base.push(mv(`p0-${i}`, 0, 'gas', 2 + i * 5)); base.push(mv(`p1-${i}`, 1, 'gas', 3 + i * 5)); }
const batch = Array.from({ length: 25 }, (_, i) => mv(`s${i}`, 1, 'gas', 30 + i * 0.04));
const arrival = 31.5; // seconds into the race
const simulate = (limited) => {
  const views = [{ d: 0, v: 0 }, { d: 0, v: 0 }];
  let moves = base; let primed = false;
  const lead = []; const dt = 1 / 60;
  for (let t = 20; t < 45; t += dt) {
    if (t >= arrival && moves === base) moves = [...base, ...batch];
    const now = T0 + t * 1000;
    const ex = [cur.carState(moves, 0, T0, 120, now, limited ? 'L' : 'U'), cur.carState(moves, 1, T0, 120, now, limited ? 'L' : 'U')];
    if (!primed || !limited) { views.forEach((v, i) => { v.d = ex[i].d; v.v = ex[i].v; }); primed = true; }
    else views.forEach((v, i) => view.stepView(v, ex[i].d, ex[i].v, dt));
    lead.push({ t, y: view.leadOffset(views[0].d, views[1].d, scale), v: views[1].v });
  }
  return lead;
};
const worst = (l) => { let w = 0; for (let i = 0; i < l.length; i++) { const j = l.findIndex((x) => x.t >= l[i].t + 1); if (j > 0) w = Math.max(w, Math.abs(l[j].y - l[i].y)); } return w; };
const wRaw = worst(simulate(false)); const wLim = worst(simulate(true));
console.log(`      largest change of the car offset in any 1 s window: exact ${wRaw.toFixed(3)}  shown ${wLim.toFixed(3)}  (road fraction; full swing = 0.6)`);
ok(wLim < wRaw, 'limiter makes the late batch glide instead of jump');
ok(wLim < 0.2, `shown cars never travel more than a third of the full swing in 1 s (${wLim.toFixed(3)})`);

// normal play (taps every ~second) must be left untouched by the limiter
const calm = []; for (let i = 0; i < 30; i++) calm.push(mv(`c${i}`, i % 2, 'gas', 3 + i * 3));
let dev = 0; const vw = [{ d: 0, v: 0 }, { d: 0, v: 0 }]; let first = true;
for (let t = 0; t < 100; t += 1 / 60) {
  const now = T0 + t * 1000;
  const ex = [cur.carState(calm, 0, T0, 120, now, 'calm'), cur.carState(calm, 1, T0, 120, now, 'calm')];
  if (first) { vw.forEach((v, i) => { v.d = ex[i].d; v.v = ex[i].v; }); first = false; } else vw.forEach((v, i) => view.stepView(v, ex[i].d, ex[i].v, 1 / 60));
  dev = Math.max(dev, Math.abs(vw[0].d - ex[0].d), Math.abs(vw[1].d - ex[1].d));
}
ok(dev < 3, `normal play: shown distance stays within ${dev.toFixed(2)} m of the exact one (invisible)`);

// ---- 3. wrong phone clock ----
clock.resetServerClock();
const phoneAhead = 3000; // this phone is 3 s fast
const rowServerTime = T0 + 60_000; // database stamped the row now; it reaches the phone 120 ms later
clock.observeServerTime(new Date(rowServerTime).toISOString(), true, rowServerTime + phoneAhead + 120);
const est = clock.serverNow() - Date.now();
ok(Math.abs(est + phoneAhead) <= 200, `server clock offset recovered: ${est} ms (phone is ${phoneAhead} ms fast, latency 120 ms)`);

console.log(fails ? `\n${fails} check(s) FAILED` : '\nAll checks passed');
process.exit(fails ? 1 : 0);
