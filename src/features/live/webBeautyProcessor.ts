// Web beauty for the LiveKit camera track: WebGL smoothing + whitening, published as the processed track.
// Low latency: exactly one render per camera frame (requestVideoFrameCallback), capped at 640 px on the short side,
// with the blur on an even smaller copy, stepping down further on slow devices.
// Never black: the processed track is only used once a first frame was really drawn; if none arrives within 1.5 s
// (autoplay blocked, WebGL context lost, ...) the raw camera is used and `unsupported` is set so the UI can tell the user.
import type { Track, TrackProcessor, VideoProcessorOptions } from 'livekit-client';
import { BeautyPipeline } from '../../../modules/gpupixel-camera/webShader';
import type { BeautyLevels } from '../../../modules/gpupixel-camera';

// Short side of the published picture and of the blur's working image, best first (a slow device steps down, never up).
const QUALITY = [{ out: 640, blur: 360 }, { out: 540, blur: 270 }, { out: 432, blur: 216 }, { out: 360, blur: 180 }];
const FIRST_FRAME_MS = 1500;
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
  private step = 0;
  private winStart = 0;
  private winFrames = 0;
  private winSource = 0;
  private gotFrame?: () => void;

  setLevels(l: BeautyLevels) { this.levels = l; }

  private passThrough(track: MediaStreamTrack) {
    this.stopLoop();
    this.unsupported = true;
    this.processedTrack = track;
  }

  async init(opts: VideoProcessorOptions) {
    this.stopped = false; this.step = 0; this.winStart = 0; this.unsupported = false;
    const video = document.createElement('video') as VideoEl;
    video.muted = true; video.playsInline = true; video.autoplay = true;
    video.setAttribute('playsinline', ''); video.setAttribute('muted', '');
    video.srcObject = new MediaStream([opts.track]);
    this.video = video;
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false, desynchronized: true, powerPreference: 'high-performance' });
    if (!gl) { this.passThrough(opts.track); return; }
    let pipe: BeautyPipeline;
    try { pipe = new BeautyPipeline(gl); } catch { this.passThrough(opts.track); return; }

    const schedule = () => {
      this.handle = video.requestVideoFrameCallback ? video.requestVideoFrameCallback(draw) : requestAnimationFrame(draw);
    };
    const draw = (now: number) => {
      if (this.stopped) return;
      schedule();
      const vw = video.videoWidth; const vh = video.videoHeight;
      if (!vw || !vh || video.readyState < 2) return;
      const q = QUALITY[this.step];
      const k = Math.min(1, q.out / Math.min(vw, vh));
      const w = Math.round(vw * k) & ~1; const h = Math.round(vh * k) & ~1;
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      pipe.draw(video, w, h, this.levels, false, q.blur); // un-mirrored: viewers see the real orientation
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
    if (dt < 2000) return;
    const src = (q?.totalVideoFrames ?? 0) - this.winSource;
    const slow = src > 0 ? this.winFrames < src * 0.85 : (this.winFrames * 1000) / dt < 20;
    if (slow && this.step < QUALITY.length - 1) this.step += 1;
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
    const own = !this.unsupported;
    this.stopLoop();
    if (own) this.processedTrack?.stop(); // pass-through: the camera track belongs to LiveKit, never stop it here
    this.processedTrack = undefined;
  }
}
