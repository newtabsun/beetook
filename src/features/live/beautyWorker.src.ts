// Runs in a Web Worker (bundled into beautyWorker.generated.ts by scripts/build-beauty-worker.mjs — run it after a change).
// Camera frame in → filter on the graphics chip → frame out, away from the page's own thread: scrolling chat, gifts and
// games can no longer hold a video frame back. Every frame keeps its capture time, so the voice is never delayed to wait for
// a late picture; while one frame is worked on, newer ones replace each other instead of queueing up.
import { BeautyPipeline } from '../../../modules/gpupixel-camera/webShader';

/* eslint-disable @typescript-eslint/no-explicit-any */
const QUALITY = [{ out: 540, blur: 320, rounds: 2 }, { out: 540, blur: 240, rounds: 1 }, { out: 432, blur: 200, rounds: 1 }, { out: 360, blur: 160, rounds: 1 }];
let levels = { smoothing: 0, whitening: 0 };
let stop = false;

async function run(readable: ReadableStream<any>, writable: WritableStream<any>, mobile: boolean) {
  const canvas = new OffscreenCanvas(2, 2);
  const gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false, desynchronized: true, powerPreference: 'high-performance' }) as WebGLRenderingContext | null;
  if (!gl) throw new Error('webgl');
  const pipe = new BeautyPipeline(gl);
  const reader = readable.getReader(); const writer = writable.getWriter();
  const px = new Uint8Array(4);
  let step = mobile ? 1 : 0; let n = 0; let ema = 0; let first = true;
  while (!stop) {
    const { value: frame, done } = await reader.read();
    if (done || !frame) break;
    try {
      const q = QUALITY[step]; const k = Math.min(1, q.out / Math.min(frame.displayWidth, frame.displayHeight));
      const w = Math.round(frame.displayWidth * k) & ~1; const h = Math.round(frame.displayHeight * k) & ~1;
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      const t0 = performance.now();
      pipe.draw(frame, w, h, levels, false, q.blur, q.rounds);
      n += 1;
      if (n % 10 === 0) {
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); // waits for the chip: the honest time of one frame
        const ms = performance.now() - t0; ema = ema ? ema * 0.7 + ms * 0.3 : ms;
        if (n > 40 && ema > 18 && step < QUALITY.length - 1) { step += 1; ema = 0; n = 0; }
      }
      const out = new (globalThis as any).VideoFrame(canvas, { timestamp: frame.timestamp, alpha: 'discard' });
      await writer.write(out);
      if (first) { first = false; postMessage({ first: true, w, h }); }
    } finally { frame.close(); }
  }
  await reader.cancel().catch(() => undefined);
}

onmessage = (e: MessageEvent) => {
  const m = e.data;
  if (m.levels) levels = m.levels;
  if (m.stop) stop = true;
  if (m.readable) run(m.readable, m.writable, !!m.mobile).catch((x) => postMessage({ error: String(x) }));
};
