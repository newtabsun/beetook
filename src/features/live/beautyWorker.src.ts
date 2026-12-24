// Runs in a Web Worker (bundled into beautyWorker.generated.ts by scripts/build-beauty-worker.mjs — run it after a change).
// Camera frame in → filter on the graphics chip → frame out, away from the page's own thread: scrolling chat, gifts and
// games can no longer hold a video frame back. Every frame keeps its capture time.
//
// Back pressure: ONE frame is in work at a time. The graphics chip only takes orders and works later, so without waiting for
// it the orders pile up on a slow phone and the picture falls further and further behind. Each frame is therefore finished
// before the next one is read; meanwhile the browser keeps only the newest camera frame (maxBufferSize 1).
import { BeautyPipeline } from '../../../modules/gpupixel-camera/webShader';
import { BEAUTY_EASY, BEAUTY_MAX_BUSY, BEAUTY_QUALITY as QUALITY } from './beautyQuality';

/* eslint-disable @typescript-eslint/no-explicit-any */
/** A frame that waited this much longer than usual is thrown away instead of being shown late. */
const STALE_MS = 120;
let levels = { smoothing: 0, whitening: 0 };
let stop = false;
let step = 0;
let best = 0; // where this phone starts: never better than that

async function run(readable: ReadableStream<any>, writable: WritableStream<any>) {
  const canvas = new OffscreenCanvas(2, 2);
  const gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false, desynchronized: true, powerPreference: 'high-performance' }) as WebGLRenderingContext | null;
  if (!gl) throw new Error('webgl');
  const pipe = new BeautyPipeline(gl);
  const reader = readable.getReader(); const writer = writable.getWriter();
  const px = new Uint8Array(4);
  let first = true;
  let windows = 0; let slow = 0; let easy = 0; let ups = 0;
  let base = Infinity; // smallest (clock - capture time) seen: the normal waiting time, whatever clock the camera uses
  let t = { at: performance.now(), out: 0, drop: 0, wait: 0, gpu: 0, max: 0, w: 0, h: 0 };
  while (!stop) {
    const { value: frame, done } = await reader.read();
    if (done || !frame) break;
    const t0 = performance.now();
    const age = t0 - frame.timestamp / 1000;
    base = Math.min(base + 0.02, age); // slowly forgets, so a clock that drifts never drops good frames
    const wait = age - base;
    let sent = false;
    try {
      if (!first && wait > STALE_MS) { t.drop += 1; continue; }
      let ms = 0; let w = frame.displayWidth; let h = frame.displayHeight;
      if (step >= QUALITY.length && !first) { sent = true; await writer.write(frame); } // too slow for any filter: plain camera
      else {
        const q = QUALITY[Math.min(step, QUALITY.length - 1)]; const k = Math.min(1, q.out / Math.min(w, h));
        w = Math.round(w * k) & ~1; h = Math.round(h * k) & ~1;
        if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
        pipe.draw(frame, w, h, levels, false, q.blur, q.rounds);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); // waits until the chip is really done with this frame
        const out = new (globalThis as any).VideoFrame(canvas, { timestamp: frame.timestamp, alpha: 'discard' });
        await writer.write(out);
        ms = performance.now() - t0;
      }
      if (first) { first = false; postMessage({ first: true, w, h }); }
      t.out += 1; t.wait += wait; t.gpu += ms; t.max = Math.max(t.max, ms); t.w = w; t.h = h;
    } finally { if (!sent) frame.close(); }
    const dt = performance.now() - t.at;
    if (dt >= 2000 && t.out) {
      postMessage({ stats: { fps: (t.out * 1000) / dt, waitMs: t.wait / t.out, beautyMs: t.gpu / t.out, maxMs: t.max, dropped: t.drop, step, w: t.w, h: t.h } });
      // Judged every 2 s. The first window (shaders, camera and connection start) does not count; one slow moment neither.
      const busy = t.gpu / dt; windows += 1;
      slow = windows > 1 && busy > BEAUTY_MAX_BUSY ? slow + 1 : 0;
      easy = busy < BEAUTY_EASY ? easy + 1 : 0;
      if (slow >= 2 && step < QUALITY.length) { step += 1; slow = 0; windows = 0; easy = 0; postMessage({ step, why: `busy ${Math.round(busy * 100)}%` }); }
      else if (easy >= 15 && step > best && ups < 3) { step -= 1; ups += 1; easy = 0; windows = 0; postMessage({ step, why: 'room to spare' }); }
      t = { at: performance.now(), out: 0, drop: 0, wait: 0, gpu: 0, max: 0, w: 0, h: 0 };
    }
  }
  await reader.cancel().catch(() => undefined);
}

onmessage = (e: MessageEvent) => {
  const m = e.data;
  if (m.levels) levels = m.levels;
  if (m.best !== undefined) best = m.best;
  if (m.step !== undefined) step = m.step;
  if (m.stop) stop = true;
  if (m.readable) run(m.readable, m.writable).catch((x) => postMessage({ error: String(x) }));
};
