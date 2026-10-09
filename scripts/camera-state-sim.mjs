// Models the vC38 camera-thread rules: closeCamera bumps gen + counts closing devices; openCamera waits (pendingOpen)
// until every previous device reported onClosed; stale-generation callbacks are ignored. Asserts: never 2 devices open.
let owner = null, closing = 0, pendingOpen = null, openDevices = 0, maxOpen = 0, stale = 0; const q = [];
const post = (f, d = 0) => q.push({ t: now + d + Math.random() * 5, f }); let now = 0;
class View { constructor(n) { this.n = n; this.gen = 0; this.dev = null; this.alive = false; }
  start() { if (this.alive) return; this.alive = true; const prev = owner; owner = this; post(() => { if (prev && prev !== this) prev.close(); if (this.alive && owner === this) this.open(); }); }
  stop() { if (!this.alive) return; this.alive = false; if (owner === this) owner = null; post(() => { if (pendingOpen === this) pendingOpen = null; this.close(); }); }
  open() { if (!this.alive || owner !== this) return; if (closing > 0) { pendingOpen = this; return; } const g = ++this.gen;
    post(() => { if (!this.alive || g !== this.gen) { stale++; closeDev(); return; } this.dev = 1; openDevices++; maxOpen = Math.max(maxOpen, openDevices); }, 20); }
  close() { this.gen++; if (this.dev) { this.dev = null; openDevices--; closeDev(); } } }
function closeDev() { closing++; post(() => { closing--; if (closing === 0 && pendingOpen) { const v = pendingOpen; pendingOpen = null; v.open(); } }, 30); }
const views = ['Create', 'GoLive', 'LiveRoom', 'Create2'].map((n) => new View(n));
for (let k = 0; k < 2000; k++) { const v = views[k % 4]; now += Math.random() * 15; Math.random() < 0.6 ? v.start() : v.stop();
  q.sort((a, b) => a.t - b.t); while (q.length && q[0].t <= now) q.shift().f(); }
now += 1e6; q.sort((a, b) => a.t - b.t); while (q.length) { q.sort((a, b) => a.t - b.t); q.shift().f(); }
console.log(`maxOpenDevices=${maxOpen} staleIgnored=${stale} closingLeft=${closing}`); process.exit(maxOpen <= 1 && closing === 0 ? 0 : 1);
