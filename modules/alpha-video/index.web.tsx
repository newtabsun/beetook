// Gift videos with real transparency in the browser: a hidden <video> and a WebGL canvas that puts colour and transparency together.
import { useEffect, useRef } from 'react';
import type { AlphaVideoProps } from './index';

export type { AlphaVideoProps } from './index';
export const NEAR_END_MS = 580;
export const canPlay = () => true;

const VS = `attribute vec2 p; varying vec2 vC; varying vec2 vA;
void main(){ gl_Position=vec4(p*2.0-1.0,0.0,1.0); float y=1.0-p.y; vC=vec2((0.5+p.x*719.0)/1088.0,y); vA=vec2((728.5+p.x*359.0)/1088.0,(0.5+y*639.0)/1280.0); }`;
const FS = `precision mediump float; uniform sampler2D t; varying highp vec2 vC; varying highp vec2 vA;
void main(){ float a=clamp((texture2D(t,vA).r-0.02)/0.96,0.0,1.0); gl_FragColor=vec4(min(texture2D(t,vC).rgb,vec3(a)),a); }`;

function painter(canvas: HTMLCanvasElement) {
  const g = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false }); if (!g) return null;
  const prog = g.createProgram()!;
  for (const [type, src] of [[g.VERTEX_SHADER, VS], [g.FRAGMENT_SHADER, FS]] as const) { const s = g.createShader(type)!; g.shaderSource(s, src); g.compileShader(s); g.attachShader(prog, s); }
  g.linkProgram(prog); if (!g.getProgramParameter(prog, g.LINK_STATUS)) return null;
  g.useProgram(prog); g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer()); g.bufferData(g.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), g.STATIC_DRAW);
  const p = g.getAttribLocation(prog, 'p'); g.enableVertexAttribArray(p); g.vertexAttribPointer(p, 2, g.FLOAT, false, 0, 0);
  g.bindTexture(g.TEXTURE_2D, g.createTexture());
  for (const [k, v] of [[g.TEXTURE_MIN_FILTER, g.LINEAR], [g.TEXTURE_MAG_FILTER, g.LINEAR], [g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE], [g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE]]) g.texParameteri(g.TEXTURE_2D, k, v);
  return { draw: (v: HTMLVideoElement) => { g.texImage2D(g.TEXTURE_2D, 0, g.RGB, g.RGB, g.UNSIGNED_BYTE, v); g.drawArrays(g.TRIANGLE_STRIP, 0, 4); }, close: () => g.getExtension('WEBGL_lose_context')?.loseContext() };
}

/** Without WebGL: the same by hand at half size. Slower, but it works everywhere. */
function byHand(canvas: HTMLCanvasElement) {
  const g = canvas.getContext('2d'); const c = document.createElement('canvas'); c.width = 544; c.height = 640; const q = c.getContext('2d', { willReadFrequently: true }); if (!g || !q) return null;
  canvas.width = 360; canvas.height = 640; const out = g.createImageData(360, 640);
  return { draw: (v: HTMLVideoElement) => {
    q.drawImage(v, 0, 0, 544, 640); const d = q.getImageData(0, 0, 544, 640).data; const o = out.data;
    for (let y = 0; y < 640; y++) for (let x = 0; x < 360; x++) {
      const i = (y * 544 + x) * 4; const k = (y * 360 + x) * 4; const a = Math.min(1, Math.max(0, (d[((y >> 1) * 544 + 364 + (x >> 1)) * 4] / 255 - 0.02) / 0.96)); const f = a > 0.004 ? 1 / a : 0;
      o[k] = d[i] * f; o[k + 1] = d[i + 1] * f; o[k + 2] = d[i + 2] * f; o[k + 3] = a * 255;
    }
    g.putImageData(out, 0, 0);
  }, close: () => undefined };
}

export function AlphaVideo({ uri, volume, simple, onStart, onNearEnd, onEnd, onFail }: AlphaVideoProps) {
  const canvas = useRef<HTMLCanvasElement>(null); const cb = useRef({ onStart, onNearEnd, onEnd, onFail }); cb.current = { onStart, onNearEnd, onEnd, onFail };
  useEffect(() => {
    let over = false; let shown = false; let near = false; let raf = 0;
    const stop = (f?: () => void) => { if (over) return; over = true; cancelAnimationFrame(raf); f?.(); };
    const paint = canvas.current && ((simple ? null : painter(canvas.current)) ?? byHand(canvas.current));
    if (!paint) { cb.current.onFail('no canvas'); return undefined; }
    const v = document.createElement('video'); v.playsInline = true; v.preload = 'auto'; v.src = uri; v.muted = volume <= 0; v.volume = Math.min(1, Math.max(0, volume));
    let last = -1;
    const tick = () => {
      if (over) return; raf = requestAnimationFrame(tick);
      if (v.readyState < 2 || v.currentTime === last) return;
      last = v.currentTime;
      try { paint.draw(v); } catch (e) { stop(() => cb.current.onFail(String(e))); return; }
      if (!shown && !v.paused) { shown = true; cb.current.onStart(); }
      if (!near && v.duration - v.currentTime <= NEAR_END_MS / 1000) { near = true; cb.current.onNearEnd(); }
    };
    v.onended = () => stop(() => cb.current.onEnd()); v.onerror = () => stop(() => cb.current.onFail(`video ${v.error?.code}`));
    // Sound needs a tap first in some browsers: then without sound. A tab nobody looks at may refuse altogether: try again until it plays.
    let again: ReturnType<typeof setTimeout> | undefined;
    const go = () => { if (over) return; v.play().catch(() => { if (over) return undefined; v.muted = true; return v.play(); }).catch(() => { if (!over) again = setTimeout(go, 400); }); };
    go();
    raf = requestAnimationFrame(tick);
    return () => { stop(); clearTimeout(again); v.onended = null; v.onerror = null; v.pause(); v.removeAttribute('src'); v.load(); paint.close(); };
  }, [uri]); // eslint-disable-line react-hooks/exhaustive-deps
  return <canvas ref={canvas} width={720} height={1280} data-testid="gift-video" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} />;
}
