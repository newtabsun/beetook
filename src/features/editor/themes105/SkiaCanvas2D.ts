// Minimal CanvasRenderingContext2D → Skia adapter so the verbatim web engine.js runs natively.
// Covers exactly the API surface used by engine.js (paths, transforms, clip, gradients, shadows,
// alpha, composite ops, dashes, drawImage).
import {
  BlendMode, BlurStyle, ClipOp, PaintStyle, Skia, StrokeCap, TileMode,
  type SkCanvas, type SkImage, type SkPaint, type SkPath, type SkShader,
} from '@shopify/react-native-skia';

export interface EngineImage { width: number; height: number; sk: SkImage }

class Gradient {
  stops: { o: number; c: string }[] = [];
  constructor(private make: (colors: Float32Array[], pos: number[]) => SkShader) {}
  addColorStop(o: number, c: string) { this.stops.push({ o, c }); }
  shader() { return this.make(this.stops.map((s) => Skia.Color(s.c)), this.stops.map((s) => s.o)); }
}

type Style = string | Gradient;
interface State {
  fillStyle: Style; strokeStyle: Style; lineWidth: number; shadowBlur: number; shadowColor: string;
  globalAlpha: number; globalCompositeOperation: string; lineCap: string; dash: number[];
}

const BLEND: Record<string, BlendMode> = {
  'source-over': BlendMode.SrcOver, screen: BlendMode.Screen, lighter: BlendMode.Plus,
  multiply: BlendMode.Multiply, overlay: BlendMode.Overlay,
};
const CAP: Record<string, StrokeCap> = { round: StrokeCap.Round, square: StrokeCap.Square, butt: StrokeCap.Butt };
const DEG = 180 / Math.PI;

export class SkiaCanvas2D {
  private path: SkPath = Skia.Path.Make();
  private stack: State[] = [];
  private st: State = {
    fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, shadowBlur: 0, shadowColor: 'rgba(0,0,0,0)',
    globalAlpha: 1, globalCompositeOperation: 'source-over', lineCap: 'butt', dash: [],
  };

  constructor(private c: SkCanvas) {}

  get fillStyle() { return this.st.fillStyle; } set fillStyle(v: Style) { this.st.fillStyle = v; }
  get strokeStyle() { return this.st.strokeStyle; } set strokeStyle(v: Style) { this.st.strokeStyle = v; }
  get lineWidth() { return this.st.lineWidth; } set lineWidth(v: number) { this.st.lineWidth = v; }
  get shadowBlur() { return this.st.shadowBlur; } set shadowBlur(v: number) { this.st.shadowBlur = v; }
  get shadowColor() { return this.st.shadowColor; } set shadowColor(v: string) { this.st.shadowColor = String(v); }
  get globalAlpha() { return this.st.globalAlpha; } set globalAlpha(v: number) { this.st.globalAlpha = v; }
  get globalCompositeOperation() { return this.st.globalCompositeOperation; }
  set globalCompositeOperation(v: string) { this.st.globalCompositeOperation = v; }
  get lineCap() { return this.st.lineCap; } set lineCap(v: string) { this.st.lineCap = v; }
  setLineDash(d: number[]) { this.st.dash = d; }

  save() { this.stack.push({ ...this.st }); this.c.save(); }
  restore() { const s = this.stack.pop(); if (s) { this.st = s; this.c.restore(); } }
  translate(x: number, y: number) { this.c.translate(x, y); }
  rotate(r: number) { this.c.rotate(r * DEG, 0, 0); }
  scale(x: number, y: number) { this.c.scale(x, y); }

  beginPath() { this.path = Skia.Path.Make(); }
  closePath() { this.path.close(); }
  moveTo(x: number, y: number) { this.path.moveTo(x, y); }
  lineTo(x: number, y: number) { this.path.lineTo(x, y); }
  bezierCurveTo(a: number, b: number, c: number, d: number, x: number, y: number) { this.path.cubicTo(a, b, c, d, x, y); }
  rect(x: number, y: number, w: number, h: number) { this.path.addRect(Skia.XYWHRect(x, y, w, h)); }
  arc(x: number, y: number, r: number, s: number, e: number, ccw = false) { this.ellipse(x, y, r, r, 0, s, e, ccw); }
  ellipse(x: number, y: number, rx: number, ry: number, _rot: number, s: number, e: number, ccw = false) {
    const oval = Skia.XYWHRect(x - rx, y - ry, rx * 2, ry * 2);
    let sweep = e - s;
    if (ccw && sweep > 0) sweep -= Math.PI * 2;
    if (!ccw && sweep < 0) sweep += Math.PI * 2;
    if (Math.abs(sweep) >= Math.PI * 2 - 1e-4) {
      this.path.arcToOval(oval, s * DEG, 180, false);
      this.path.arcToOval(oval, s * DEG + 180, 180, false);
    } else this.path.arcToOval(oval, s * DEG, sweep * DEG, false);
  }
  clip() { this.c.clipPath(this.path, ClipOp.Intersect, true); }
  fill() { this.draw(this.path, 'fill'); }
  stroke() { this.draw(this.path, 'stroke'); }
  fillRect(x: number, y: number, w: number, h: number) { this.draw(Skia.Path.Make().addRect(Skia.XYWHRect(x, y, w, h)), 'fill'); }
  strokeRect(x: number, y: number, w: number, h: number) { this.draw(Skia.Path.Make().addRect(Skia.XYWHRect(x, y, w, h)), 'stroke'); }
  clearRect() { this.c.drawColor(Skia.Color('black')); }

  createLinearGradient(x0: number, y0: number, x1: number, y1: number) {
    return new Gradient((cs, pos) => Skia.Shader.MakeLinearGradient(Skia.Point(x0, y0), Skia.Point(x1, y1), cs, pos, TileMode.Clamp));
  }
  createRadialGradient(x0: number, y0: number, r0: number, x1: number, y1: number, r1: number) {
    return new Gradient((cs, pos) =>
      Skia.Shader.MakeTwoPointConicalGradient(Skia.Point(x0, y0), r0, Skia.Point(x1, y1), r1, cs, pos, TileMode.Clamp));
  }

  drawImage(img: EngineImage, ...a: number[]) {
    const src = a.length === 8 ? Skia.XYWHRect(a[0], a[1], a[2], a[3]) : Skia.XYWHRect(0, 0, img.width, img.height);
    const d = a.length === 8 ? a.slice(4) : a.length === 4 ? a : [a[0], a[1], img.width, img.height];
    const p = this.basePaint();
    p.setAlphaf(this.st.globalAlpha);
    this.c.drawImageRect(img.sk, src, Skia.XYWHRect(d[0], d[1], d[2], d[3]), p);
  }

  private basePaint(): SkPaint {
    const p = Skia.Paint();
    p.setAntiAlias(true);
    p.setBlendMode(BLEND[this.st.globalCompositeOperation] ?? BlendMode.SrcOver);
    return p;
  }

  private paint(mode: 'fill' | 'stroke'): SkPaint {
    const p = this.basePaint();
    const style = mode === 'fill' ? this.st.fillStyle : this.st.strokeStyle;
    if (mode === 'stroke') {
      p.setStyle(PaintStyle.Stroke);
      p.setStrokeWidth(this.st.lineWidth);
      p.setStrokeCap(CAP[this.st.lineCap] ?? StrokeCap.Butt);
      if (this.st.dash.length) p.setPathEffect(Skia.PathEffect.MakeDash(this.st.dash, 0));
    } else p.setStyle(PaintStyle.Fill);
    if (style instanceof Gradient) {
      p.setShader(style.shader());
      p.setAlphaf(this.st.globalAlpha);
    } else {
      const col = Skia.Color(style);
      p.setColor(col);
      p.setAlphaf(col[3] * this.st.globalAlpha);
    }
    return p;
  }

  private draw(path: SkPath, mode: 'fill' | 'stroke') {
    const { shadowBlur, shadowColor, globalAlpha } = this.st;
    if (shadowBlur > 0) {
      const col = Skia.Color(shadowColor);
      if (col[3] > 0) {
        const sp = this.paint(mode);
        sp.setShader(null);
        sp.setColor(col);
        sp.setAlphaf(col[3] * globalAlpha);
        sp.setMaskFilter(Skia.MaskFilter.MakeBlur(BlurStyle.Normal, shadowBlur / 2, true));
        this.c.drawPath(path, sp);
      }
    }
    this.c.drawPath(path, this.paint(mode));
  }
}
