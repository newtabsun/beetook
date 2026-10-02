// Web port of the original web app's Theme105Stage: same letterbox + verbatim drawMasterPipeline.
import { useEffect, useRef } from 'react';
import { drawMasterPipeline } from './engine.js';
import { CANVAS_H, CANVAS_W } from './index';

function letterbox(img: HTMLImageElement): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = CANVAS_W;
  c.height = CANVAS_H;
  const ctx = c.getContext('2d');
  const sw = img.naturalWidth;
  const sh = img.naturalHeight;
  if (!ctx || !sw || !sh) return c;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  const k = Math.min(CANVAS_W / sw, CANVAS_H / sh);
  ctx.drawImage(img, (CANVAS_W - sw * k) / 2, (CANVAS_H - sh * k) / 2, sw * k, sh * k);
  return c;
}

export function Theme105Stage({ sources, themeId, seconds, width, playing = true, clock }: {
  sources: string[]; themeId: number; seconds: number; width: number; playing?: boolean;
  /** External timeline (seconds); when given, the stage follows it (pause/seek shared with audio). */ clock?: { current: number };
}) {
  const height = (width * CANVAS_H) / CANVAS_W;
  const ref = useRef<HTMLCanvasElement>(null);
  const frames = useRef<HTMLCanvasElement[]>([]);
  const st = useRef({ t: 0, playing, themeId, slide: Math.max(0.3, seconds) });
  st.current = { ...st.current, playing, themeId, slide: Math.max(0.3, seconds) };
  const clk = useRef(clock);
  clk.current = clock;

  useEffect(() => {
    let alive = true;
    frames.current = [];
    sources.forEach((src, i) => {
      const img = new window.Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => { if (alive) frames.current[i] = letterbox(img); };
      img.src = src;
    });
    return () => { alive = false; };
  }, [sources]);

  useEffect(() => {
    let raf = 0;
    let prev = performance.now();
    const loop = (now: number) => {
      const s = st.current;
      const n = sources.length;
      if (clk.current && n > 0) s.t = clk.current.current % (s.slide * n);
      else if (s.playing && n > 0) s.t = (s.t + (now - prev) / 1000) % (s.slide * n);
      prev = now;
      const ctx = ref.current?.getContext('2d');
      if (ctx && n > 0) {
        const raw = s.t / s.slide;
        const a = Math.floor(raw) % n;
        const A = frames.current[a];
        const B = frames.current[(a + 1) % n] ?? A;
        if (A && B) drawMasterPipeline(ctx, A, B, raw - Math.floor(raw), s.themeId, 'none', s.t);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [sources.length]);

  return (
    <canvas ref={ref} width={CANVAS_W} height={CANVAS_H}
      style={{ width, height, backgroundColor: '#000', borderRadius: 12, display: 'block' }} />
  );
}
