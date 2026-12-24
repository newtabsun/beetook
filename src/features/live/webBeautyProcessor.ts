// Web beauty for the LiveKit camera track: WebGL smoothing + whitening, published as the processed track.
// Best way: a worker on the camera frames themselves (initWorker). Otherwise: exactly one render per camera frame (requestVideoFrameCallback), capped at 540 px on the short side,
// with the blur on an even smaller copy, stepping down further on slow devices.
// Never black: the processed track is only used once a first frame was really drawn; if none arrives within 1.5 s
// (autoplay blocked, WebGL context lost, ...) the raw camera is used and `unsupported` is set so the UI can tell the user.
import type { Track, TrackProcessor, VideoProcessorOptions } from 'livekit-client';
import { BeautyPipeline } from '../../../modules/gpupixel-camera/webShader';
import { BEAUTY_WORKER } from './beautyWorker.generated';
import type { BeautyLevels } from '../../../modules/gpupixel-camera';
import { BEAUTY_QUALITY as QUALITY, type BeautyStats } from './beautyQuality';
import { diag } from '../../lib/liveDiag';

/** Kept while the page is open: a slow phone does not have to find its speed again at every camera flip. */
const BEST = typeof navigator !== 'undefined' && /Android|Mobi/i.test(navigator.userAgent) ? 1 : 0;
let step = BEST;
const FIRST_FRAME_MS = 1500;
const NONE: BeautyLevels = { smoothing: 0, whitening: 0 };
type VideoEl = HTMLVideoElement & {
  requestVideoFrameCallback?: (cb: (now: number) => void) => number;
  cancelVideoFrameCallback?: (id: number) => void;
};

export class WebBeautyProcessor implements TrackProcessor<Track.Kind.Video, VideoProcessorOptions> {
  name = 'bee-beauty';
  processedTrack?: MediaStreamTrack;
  /** True when the browser could not run the effect: the raw camera is passed through. */
  unsupported = false;
  private levels: BeautyLevels = { smoothing: 0, whitening: 0 };
  private video?: VideoEl;
  private canvas?: HTMLCanvasElement;
  private handle = 0;
  private stopped = true;
  /** Timing of the last two seconds (shown in the live diagnostics). */
  stats?: BeautyStats;
  private winStart = 0;
  private winFrames = 0;
  private winSource = 0;
  private gotFrame?: () => void;
  private gpuMs = 0;
  private slow = 0;

  private worker?: Worker;

  /** The phone cannot keep up (encoder short of time): one step cheaper, at last the plain camera. */
  lower(why: string) {
    if (step >= QUALITY.length) return;
    step += 1; diag('beauty', `quality step ${step} (${why})`);
    this.worker?.postMessage({ step });
  }

  setLevels(l: BeautyLevels) { this.levels = l; this.worker?.postMessage({ levels: l }); }

  /** Chrome, Edge and Android browsers: the filter runs in a worker on the raw camera frames (least delay). False = not possible here. */
  private async initWorker(track: MediaStreamTrack): Promise<boolean> {
    const W = window as unknown as { MediaStreamTrackProcessor?: new (o: { track: MediaStreamTrack; maxBufferSize?: number }) => { readable: ReadableStream }; MediaStreamTrackGenerator?: new (o: { kind: 'video' }) => MediaStreamTrack & { writable: WritableStream } };
    if (!W.MediaStreamTrackProcessor || !W.MediaStreamTrackGenerator || typeof OffscreenCanvas === 'undefined' || typeof Worker === 'undefined') return false;
    let worker: Worker | undefined; let copy: MediaStreamTrack | undefined;
    try {
      const url = URL.createObjectURL(new Blob([BEAUTY_WORKER], { type: 'text/javascript' }));
      const w = new Worker(url); worker = w; URL.revokeObjectURL(url);
      copy = track.clone(); // the camera track itself stays untouched for the fallback
      const input = new W.MediaStreamTrackProcessor({ track: copy, maxBufferSize: 1 });
      const out = new W.MediaStreamTrackGenerator({ kind: 'video' });
      const ok = new Promise<boolean>((res) => {
        const t = setTimeout(() => res(false), FIRST_FRAME_MS);
        w.onmessage = (e: MessageEvent<{ first?: boolean; w?: number; h?: number; step?: number; why?: string; stats?: BeautyStats }>) => {
          if (e.data.stats) { this.stats = e.data.stats; return; }
          if (e.data.step !== undefined) { step = e.data.step; diag('beauty', `quality step ${step} (${e.data.why})`); return; }
          clearTimeout(t);
          // A browser that hands over sideways frames would publish a lying picture: use the other way there.
          const c = track.getSettings(); const same = !c.width || !c.height || !e.data.w || !e.data.h || (c.width >= c.height) === (e.data.w >= e.data.h);
          res(!!e.data.first && same);
        };
        w.onerror = () => { clearTimeout(t); res(false); };
      });
      w.postMessage({ levels: this.levels, step, best: BEST });
      w.postMessage({ readable: input.readable, writable: out.writable }, [input.readable, out.writable] as unknown as Transferable[]);
      if (await ok) { this.worker = w; this.copy = copy; this.processedTrack = out; return true; }
      out.stop();
    } catch { /* the canvas way below */ }
    worker?.terminate(); copy?.stop();
    return false;
  }
  private copy?: MediaStreamTrack;

  private passThrough(track: MediaStreamTrack) {
    this.stopLoop();
    this.unsupported = true;
    this.processedTrack = track;
  }

  async init(opts: VideoProcessorOptions) {
    this.stopped = false; this.stats = undefined; this.winStart = 0; this.unsupported = false;
    if (await this.initWorker(opts.track)) return;
    const video = document.createElement('video') as VideoEl;
    video.muted = true; video.playsInline = true; video.autoplay = true;
    video.setAttribute('playsinline', ''); video.setAttribute('muted', '');
    video.srcObject = new MediaStream([opts.track]);
    this.video = video;
    const canvas = document.createElement('canvas');
    const attrs = { alpha: false, antialias: false, depth: false, stencil: false, desynchronized: true, powerPreference: 'high-performance' as const };
    const gl2 = canvas.getContext('webgl2', attrs) as WebGL2RenderingContext | null;
    const gl = gl2 ?? (canvas.getContext('webgl', attrs) as WebGLRenderingContext | null);
    if (!gl) { this.passThrough(opts.track); return; }
    let pipe: BeautyPipeline;
    try { pipe = new BeautyPipeline(gl); } catch { this.passThrough(opts.track); return; }

    let busy: WebGLSync | null = null; let began = 0;
    const schedule = () => {
      this.handle = video.requestVideoFrameCallback ? video.requestVideoFrameCallback(draw) : requestAnimationFrame(draw);
    };
    const draw = (now: number) => {
      if (this.stopped) return;
      schedule();
      const vw = video.videoWidth; const vh = video.videoHeight;
      if (!vw || !vh || video.readyState < 2) return;
      // One frame at a time: while the graphics chip still works on the last one, this frame is skipped, never queued.
      if (busy && gl2) {
        const st = gl2.clientWaitSync(busy, 0, 0);
        if (st === gl2.TIMEOUT_EXPIRED && performance.now() - began < 1000) return;
        gl2.deleteSync(busy); busy = null; this.gpuMs = this.gpuMs * 0.8 + (performance.now() - began) * 0.2;
      }
      const q = QUALITY[Math.min(step, QUALITY.length - 1)];
      const k = Math.min(1, q.out / Math.min(vw, vh));
      const w = Math.round(vw * k) & ~1; const h = Math.round(vh * k) & ~1;
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      began = performance.now();
      pipe.draw(video, w, h, step >= QUALITY.length ? NONE : this.levels, false, q.blur, q.rounds); // un-mirrored: viewers see the real orientation
      if (gl2) { busy = gl2.fenceSync(gl2.SYNC_GPU_COMMANDS_COMPLETE, 0); gl2.flush(); }
      if (this.gotFrame) { this.gotFrame(); this.gotFrame = undefined; }
      this.watch(now);
    };
    this.canvas = canvas;
    const first = new Promise<boolean>((res) => { this.gotFrame = () => res(true); setTimeout(() => res(false), FIRST_FRAME_MS); });
    const out = canvas.captureStream().getVideoTracks()[0]; // a frame is emitted on every draw: no fixed-rate padding
    void video.play().catch(() => undefined);
    schedule();
    if (await first) { this.processedTrack = out; return; }
    out.stop();
    this.passThrough(opts.track);
  }

  /** Slow device: if we render clearly fewer frames than the camera delivers, step the resolution down (never back up). */
  private watch(now: number) {
    const q = this.video?.getVideoPlaybackQuality?.();
    if (!this.winStart) { this.winStart = now; this.winFrames = 0; this.winSource = q?.totalVideoFrames ?? 0; return; }
    this.winFrames += 1;
    const dt = now - this.winStart;
    if (dt < 1200) return;
    const src = (q?.totalVideoFrames ?? 0) - this.winSource;
    const slow = src > 0 ? this.winFrames < src * 0.85 : (this.winFrames * 1000) / dt < 20;
    // Twice in a row: the start of a live or one busy moment is no reason to give up quality.
    this.slow = slow ? this.slow + 1 : 0;
    if (this.slow >= 2) { this.slow = 0; this.lower('missed camera frames'); }
    this.stats = { fps: (this.winFrames * 1000) / dt, waitMs: 0, beautyMs: this.gpuMs, maxMs: this.gpuMs, dropped: Math.max(0, src - this.winFrames), step, w: this.canvas?.width ?? 0, h: this.canvas?.height ?? 0 };
    this.winStart = now; this.winFrames = 0; this.winSource = q?.totalVideoFrames ?? 0;
  }

  private stopLoop() {
    this.stopped = true;
    if (this.video?.cancelVideoFrameCallback) this.video.cancelVideoFrameCallback(this.handle); else cancelAnimationFrame(this.handle);
    if (this.video) { this.video.pause(); this.video.srcObject = null; }
    this.video = undefined; this.canvas = undefined; this.gotFrame = undefined;
  }

  async restart(opts: VideoProcessorOptions) { await this.destroy(); await this.init(opts); }

  async destroy() {
    if (this.worker) {
      const w = this.worker; this.worker = undefined;
      w.postMessage({ stop: true }); setTimeout(() => w.terminate(), 300);
      this.copy?.stop(); this.copy = undefined;
    }
    const own = !this.unsupported;
    this.stopLoop();
    if (own) this.processedTrack?.stop(); // pass-through: the camera track belongs to LiveKit, never stop it here
    this.processedTrack = undefined;
  }
}
