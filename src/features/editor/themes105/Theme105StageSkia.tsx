// Native port of web Theme105Stage: letterbox each photo into 720×1280, then drive drawMasterPipeline.
import { Canvas, Picture, Skia, type SkImage, type SkPicture } from '@shopify/react-native-skia';
import { useEffect, useRef, useState } from 'react';
import { drawMasterPipeline } from './engine.js';
import { CANVAS_H, CANVAS_W } from './index';
import { SkiaCanvas2D, type EngineImage } from './SkiaCanvas2D';

function letterbox(img: SkImage): EngineImage | null {
  const surface = Skia.Surface.Make(CANVAS_W, CANVAS_H);
  if (!surface) return null;
  const c = surface.getCanvas();
  c.drawColor(Skia.Color('black'));
  const sw = img.width();
  const sh = img.height();
  const k = Math.min(CANVAS_W / sw, CANVAS_H / sh);
  const w = sw * k;
  const h = sh * k;
  c.drawImageRect(img, Skia.XYWHRect(0, 0, sw, sh), Skia.XYWHRect((CANVAS_W - w) / 2, (CANVAS_H - h) / 2, w, h), Skia.Paint());
  surface.flush();
  return { width: CANVAS_W, height: CANVAS_H, sk: surface.makeImageSnapshot() };
}

async function loadFrame(uri: string): Promise<EngineImage | null> {
  try {
    const data = await Skia.Data.fromURI(uri);
    const img = Skia.Image.MakeImageFromEncoded(data);
    return img ? letterbox(img) : null;
  } catch {
    return null;
  }
}

export function Theme105Stage({ sources, themeId, seconds, width, playing = true, clock }: {
  sources: string[]; themeId: number; seconds: number; width: number; playing?: boolean;
  /** External timeline (seconds); when given, the stage follows it (pause/seek shared with audio). */ clock?: { current: number };
}) {
  const height = (width * CANVAS_H) / CANVAS_W;
  const [pic, setPic] = useState<SkPicture | null>(null);
  const frames = useRef<(EngineImage | null)[]>([]);
  const st = useRef({ t: 0, playing, themeId, slide: Math.max(0.3, seconds) });
  st.current = { ...st.current, playing, themeId, slide: Math.max(0.3, seconds) };
  const clk = useRef(clock);
  clk.current = clock;

  useEffect(() => {
    let alive = true;
    frames.current = [];
    sources.forEach((uri, i) => loadFrame(uri).then((f) => { if (alive) frames.current[i] = f; }));
    return () => { alive = false; };
  }, [sources]);

  useEffect(() => {
    let raf = 0;
    let prev = Date.now();
    const loop = () => {
      const now = Date.now();
      const s = st.current;
      const n = sources.length;
      if (clk.current && n > 0) s.t = clk.current.current % (s.slide * n);
      else if (s.playing && n > 0) s.t = (s.t + (now - prev) / 1000) % (s.slide * n);
      prev = now;
      const raw = s.t / s.slide;
      const a = Math.floor(raw) % Math.max(1, n);
      const A = frames.current[a];
      const B = frames.current[(a + 1) % Math.max(1, n)] ?? A;
      if (A && B) {
        const rec = Skia.PictureRecorder();
        const canvas = rec.beginRecording(Skia.XYWHRect(0, 0, width, height));
        canvas.scale(width / CANVAS_W, height / CANVAS_H);
        drawMasterPipeline(new SkiaCanvas2D(canvas), A, B, raw - Math.floor(raw), s.themeId, 'none', s.t);
        setPic(rec.finishRecordingAsPicture());
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [sources.length, width, height]);

  return (
    <Canvas style={{ width, height, backgroundColor: '#000', borderRadius: 12 }}>
      {pic && <Picture picture={pic} />}
    </Canvas>
  );
}
