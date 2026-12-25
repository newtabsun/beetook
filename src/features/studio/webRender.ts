// Web: edited post → one video file. Draws the same layers as the Android renderer on a canvas and records it with its sound (real time).
import type { MediaEdit, ObjOverlay } from '../editor/edit';
import { TEXT_STICKERS } from '../editor/ObjTools';
import { layersAt, type Layer } from './bake';
import { asFile } from './files';
import { clipsOf, FH, FW, lengthOf, lookOf, photoClips, plainLook, upgrade, type LookSpec } from './model';
import { fontOf, textStyle } from './Mark';
import { Walker } from './walker';

const W = 720; const H = 1280; const K = W / FW;
const css = (l: LookSpec) => (plainLook(l) ? 'none' : `brightness(${l.b}) contrast(${l.c}) saturate(${l.s})`);

const loadImg = (src: string) => new Promise<HTMLImageElement>((ok, bad) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => ok(i); i.onerror = () => bad(new Error('A picture could not be loaded')); i.src = src; });
async function loadVideo(src: string): Promise<HTMLVideoElement> {
  const v = document.createElement('video'); v.crossOrigin = 'anonymous'; v.playsInline = true; v.preload = 'auto';
  // The whole file first: jumping between clips then never waits for the internet.
  const r = await fetch(src); if (!r.ok) throw new Error(`The video could not be loaded (HTTP ${r.status})`);
  v.src = URL.createObjectURL(await r.blob());
  await new Promise<void>((ok, bad) => { const t = setTimeout(() => bad(new Error('The video took too long to load')), 45000); v.onloadeddata = () => { clearTimeout(t); ok(); }; v.onerror = () => { clearTimeout(t); bad(new Error('The video could not be loaded')); }; });
  return v;
}

/** A text or sticker on its own transparent frame. */
function drawWords(o: ObjOverlay): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d')!; g.scale(K, K);
  g.translate((o.x / 100) * FW, (o.y / 100) * FH); g.rotate((o.rotate * Math.PI) / 180);
  const st = (o.kind === 'text' ? textStyle(o) : { fontSize: o.size, fontWeight: '900', color: '#000', ...(TEXT_STICKERS.find((x) => x.id === o.styleId)?.style ?? {}) }) as Record<string, unknown>;
  const lh = Number(st.lineHeight ?? o.size * 1.2); const family = (st.fontFamily as string) ?? 'system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
  g.font = `${st.fontStyle === 'italic' ? 'italic ' : ''}${o.kind === 'text' ? fontOf(o.font).weight : 900} ${o.size}px ${family}`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const px = Number(st.paddingHorizontal ?? 0); const py = Number(st.paddingVertical ?? 0);
  const lines: string[] = [];
  for (const raw of o.content.split('\n')) {
    let cur = '';
    for (const word of raw.split(' ')) { const next = cur ? `${cur} ${word}` : word; if (o.kind === 'text' && cur && g.measureText(next).width > FW - 24 - 2 * px) { lines.push(cur); cur = word; } else cur = next; }
    lines.push(cur);
  }
  const bw = Math.max(...lines.map((l) => g.measureText(l).width)) + 2 * px; const bh = lines.length * lh + 2 * py;
  const tilt = (st.transform as { rotate?: string }[] | undefined)?.[0]?.rotate; if (tilt) g.rotate((parseFloat(tilt) * Math.PI) / 180);
  if (st.backgroundColor) { g.fillStyle = String(st.backgroundColor); const r = Math.min(Number(st.borderRadius ?? 0), bh / 2, bw / 2); g.beginPath(); g.roundRect(-bw / 2, -bh / 2, bw, bh, r); g.fill(); }
  const off = (st.textShadowOffset as { width: number; height: number } | undefined) ?? { width: 0, height: 0 };
  if (st.textShadowColor) { g.shadowColor = String(st.textShadowColor); g.shadowBlur = Number(st.textShadowRadius ?? 0) * K; g.shadowOffsetX = off.width * K; g.shadowOffsetY = off.height * K; }
  g.fillStyle = String(st.color ?? '#000');
  lines.forEach((l, i) => g.fillText(l, 0, (i - (lines.length - 1) / 2) * lh));
  return c;
}

type Pic = { el: CanvasImageSource; w: number; h: number };
export function paint(g: CanvasRenderingContext2D, layers: Layer[], pic: (tex: number) => Pic | null, look: LookSpec) {
  g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.filter = 'none'; g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  for (const l of layers) {
    const [kind, tex, opacity, blur] = l; const h = l.slice(4, 13); const extra = l[13]; let bw = l[14]; let bh = l[15]; const radius = l[16];
    g.globalAlpha = Math.max(0, Math.min(1, opacity)); g.filter = 'none';
    if (kind === 3) { g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = `rgb(${h.slice(0, 3).map((x) => Math.round(x * 255)).join(',')})`; g.fillRect(0, 0, W, H); continue; }
    if (kind === 4) { g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#000'; g.fillRect(0, 0, W, H * extra); g.fillRect(0, H * (1 - extra), W, H * extra); continue; }
    const p = pic(tex); if (!p || !p.w) continue;
    const back = kind === 5; const w = h[8] || 1;
    g.setTransform((h[0] / w) * K, (h[3] / w) * K, (h[1] / w) * K, (h[4] / w) * K, (h[2] / w) * K + W / 2, (h[5] / w) * K + H / 2);
    let sx = 0; let sy = 0; let sw = p.w; let sh = p.h; const a = p.w / p.h; const box = bw / bh;
    if (kind === 1) { if (a > box) bh = bw / a; else bw = bh * a; } else if (kind !== 2) { if (a > box) { sw = p.h * box; sx = (p.w - sw) / 2; } else { sh = p.w / box; sy = (p.h - sh) / 2; } }
    g.save();
    if (radius > 0) { g.beginPath(); g.roundRect(-bw / 2, -bh / 2, bw, bh, radius); g.clip(); }
    const plain = kind === 2 || tex === -2;
    const f = [plain ? '' : css(look).replace('none', ''), blur > 0.3 ? `blur(${blur * K}px)` : '', back ? `blur(${24 * K}px)` : ''].filter(Boolean).join(' ');
    if (f) g.filter = f;
    const grow = back ? 1.15 : 1;
    g.drawImage(p.el, sx, sy, sw, sh, (-bw / 2) * grow, (-bh / 2) * grow, bw * grow, bh * grow);
    g.filter = 'none';
    if (!plain) {
      const [r, gg, b, ta] = look.tint;
      if (ta) { g.fillStyle = `rgba(${Math.round(r * 255)},${Math.round(gg * 255)},${Math.round(b * 255)},${ta})`; g.fillRect(-bw / 2, -bh / 2, bw, bh); }
      if (look.vignette && !back) {
        g.scale(bw, bh); const v = g.createRadialGradient(0, 0, 0, 0, 0, 0.704);
        v.addColorStop(0.45, 'rgba(0,0,0,0)'); v.addColorStop(0.72, `rgba(0,0,0,${look.vignette * 0.375})`); v.addColorStop(1, `rgba(0,0,0,${look.vignette * 0.75})`);
        g.fillStyle = v; g.fillRect(-0.5, -0.5, 1, 1);
      }
    }
    if (back) { g.fillStyle = `rgba(0,0,0,${extra})`; g.fillRect(-FW, -FH, 2 * FW, 2 * FH); }
    g.restore();
  }
}

export const canRecord = () => typeof MediaRecorder !== 'undefined' && !!HTMLCanvasElement.prototype.captureStream;

export async function renderWeb(p: { kind: 'photos' | 'video'; sources: string[]; edit?: MediaEdit | null }, onPct: (n: number) => void, stop: () => boolean): Promise<{ blob: Blob; ext: string }> {
  if (!canRecord()) throw new Error('This browser cannot save edited videos. Use the Android app.');
  const photos = p.kind === 'photos';
  const v = photos ? null : await loadVideo(await asFile(p.sources[0]));
  const dur = v?.duration ?? 0;
  const edit = upgrade(p.edit, dur); const clips = photos ? photoClips(edit, p.sources.length) : clipsOf(edit, dur); const total = lengthOf(clips);
  const pics = photos ? await Promise.all(p.sources.map(loadImg)) : [];
  const list = (edit.overlays ?? []).filter((o) => o.mediaType !== 'video');
  const marks: Pic[] = []; const ratio: Record<string, number> = {};
  for (const o of list) {
    if (o.kind === 'media') { const i = await loadImg(o.content); ratio[o.id] = i.naturalWidth / Math.max(1, i.naturalHeight); marks.push({ el: i, w: i.naturalWidth, h: i.naturalHeight }); } else { const c = drawWords(o); marks.push({ el: c, w: W, h: H }); }
  }
  const other = edit.duet && !photos ? await loadVideo(await asFile(edit.duet.url)) : null;
  const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
  const g = canvas.getContext('2d')!;

  const ctx = new AudioContext(); const dest = ctx.createMediaStreamDestination(); await ctx.resume().catch(() => undefined);
  const wire = (el: HTMLMediaElement, vol: number) => { const n = ctx.createGain(); n.gain.value = vol; ctx.createMediaElementSource(el).connect(n).connect(dest); return n; };
  const own = v ? wire(v, 1) : null;
  const ownVol = edit.muted || (edit.soundUrl && !edit.mix) ? 0 : edit.volume ?? 1;
  if (other) wire(other, edit.duet!.vol ?? 1);
  let music: HTMLAudioElement | null = null; let mg: GainNode | null = null;
  if (edit.soundUrl && !(photos && edit.muted)) {
    music = new Audio(); music.crossOrigin = 'anonymous'; music.src = edit.soundUrl; music.preload = 'auto';
    await new Promise<void>((ok, bad) => { music!.oncanplay = () => ok(); music!.onerror = () => bad(new Error('The sound could not be loaded')); });
    music.loop = edit.soundLoop !== false && !edit.soundDuration; music.currentTime = Math.min(edit.soundStart ?? 0, Math.max(0, music.duration - 0.2));
    mg = wire(music, edit.soundVolume ?? 1);
  }
  const type = ['video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t)) ?? '';
  const stream = canvas.captureStream(30); dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
  const rec = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), videoBitsPerSecond: 5_000_000 });
  const parts: Blob[] = []; rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
  const input = { edit, clips, photos, marks0: pics.length, markIds: list.map((o) => o.id), ratio, otherAspect: other ? other.videoWidth / Math.max(1, other.videoHeight) : undefined };
  const look = lookOf(edit);
  const pic = (t: number): Pic | null => (t === -1 ? (v ? { el: v, w: v.videoWidth, h: v.videoHeight } : null) : t === -2 ? (other ? { el: other, w: other.videoWidth, h: other.videoHeight } : null)
    : t < pics.length ? { el: pics[t], w: pics[t].naturalWidth, h: pics[t].naturalHeight } : marks[t - pics.length] ?? null);
  const draw = (t: number) => paint(g, layersAt(input, Math.min(t, total - 1e-3), total), pic, look);
  const walk = new Walker();
  try {
    if (v) { v.loop = false; const s0 = walk.seek(clips, 0); if (Math.abs(v.currentTime - s0) > 0.02) { v.currentTime = s0; await new Promise((r) => { v.onseeked = r; setTimeout(r, 4000); }); } }
    draw(0);
    rec.start(500);
    if (v) await v.play(); if (other) await other.play(); if (music) await music.play();
    await new Promise<void>((ok, bad) => {
      let last = 0; let at = performance.now(); let seeking = false; let played = 0;
      // A timer, not animation frames: those stop when the tab is in the background.
      const iv = setInterval(() => {
        const end = (e?: Error) => { clearInterval(iv); if (e) bad(e); else ok(); };
        if (stop()) { end(new Error('Cancelled')); return; }
        const n = performance.now(); let t: number;
        if (v) {
          const was = walk.i; const w = walk.step(clips, v.currentTime, dur);
          if (w.seek != null && walk.i < was) { end(); return; }
          if (w.seek != null) { v.currentTime = w.seek; if (rec.state === 'recording') rec.pause(); music?.pause(); seeking = true; if (v.paused) void v.play().catch(() => undefined); return; }
          if (seeking) { if (v.seeking) return; seeking = false; rec.resume(); if (music) void music.play(); }
          const c = w.clip!; if (Math.abs(v.playbackRate - c.sp) > 0.01) v.playbackRate = c.sp; own!.gain.value = ownVol * c.vol;
          t = w.t; if (v.ended || t >= total - 0.04 || (walk.i === 0 && t < last - 0.5)) { draw(total); end(); return; }
        } else { played += (n - at) / 1000; t = played; if (t >= total) { end(); return; } }
        at = n; last = t; draw(t);
        if (music && mg) { const f = edit.soundFade ?? 0; mg.gain.value = (edit.soundVolume ?? 1) * (f > 0 ? Math.max(0, Math.min(1, (total - t) / f)) : 1); if (edit.soundDuration && t > edit.soundDuration) music.pause(); }
        onPct(Math.min(99, (t / total) * 100));
      }, 33);
    });
    await new Promise<void>((ok) => { rec.onstop = () => ok(); if (rec.state === 'inactive') ok(); else rec.stop(); });
  } finally {
    [v, other, music].forEach((m) => { if (m) { m.pause(); if (m.src.startsWith('blob:')) URL.revokeObjectURL(m.src); m.removeAttribute('src'); m.load(); } });
    if (rec.state !== 'inactive') rec.stop();
    void ctx.close().catch(() => undefined);
  }
  const mp4 = (rec.mimeType || type).includes('mp4');
  return { blob: new Blob(parts, { type: mp4 ? 'video/mp4' : 'video/webm' }), ext: mp4 ? 'mp4' : 'webm' };
}
