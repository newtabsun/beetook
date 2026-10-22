// Web beauty for the LiveKit camera track: the same WebGL shader as the web beauty camera, published as the processed
// track (never the raw camera). Built for low latency: it renders exactly once per camera frame (requestVideoFrameCallback,
// no timer, no backlog), at a capped resolution, and steps the resolution down by itself when the device cannot keep up.
// "None" (0/0) is handled by the caller, which removes the processor so the raw camera is published with zero extra cost.
import type { Track, TrackProcessor, VideoProcessorOptions } from 'livekit-client';
import { BEAUTY_FS, BEAUTY_VS } from '../../../modules/gpupixel-camera/webShader';
import type { BeautyLevels } from '../../../modules/gpupixel-camera';

const MAX_WIDTHS = [960, 720, 540, 426, 320];
type VideoEl = HTMLVideoElement & {
  requestVideoFrameCallback?: (cb: (now: number) => void) => number;
  cancelVideoFrameCallback?: (id: number) => void;
};

export class WebBeautyProcessor implements TrackProcessor<Track.Kind.Video, VideoProcessorOptions> {
  name = 'bee-beauty';
  processedTrack?: MediaStreamTrack;
  private levels: BeautyLevels = { smoothing: 0, whitening: 0 };
  private video?: VideoEl;
  private canvas?: HTMLCanvasElement;
  private handle = 0;
  private stopped = true;
  private step = 0;
  private winStart = 0;
  private winFrames = 0;
  private winSource = 0;

  setLevels(l: BeautyLevels) { this.levels = l; }

  async init(opts: VideoProcessorOptions) {
    this.stopped = false; this.step = 0; this.winStart = 0;
    const video = document.createElement('video') as VideoEl;
    video.muted = true; video.playsInline = true;
    video.srcObject = new MediaStream([opts.track]);
    await video.play().catch(() => undefined);
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false, desynchronized: true, powerPreference: 'high-performance' });
    if (!gl) { this.processedTrack = opts.track; return; } // no WebGL: publish the camera as is, never a black frame
    const sh = (t: number, s: string) => { const o = gl.createShader(t)!; gl.shaderSource(o, s); gl.compileShader(o); return o; };
    const pr = gl.createProgram()!;
    gl.attachShader(pr, sh(gl.VERTEX_SHADER, BEAUTY_VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, BEAUTY_FS)); gl.linkProgram(pr); gl.useProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) { this.processedTrack = opts.track; return; }
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T].forEach((k) => gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    const u = (n: string) => gl.getUniformLocation(pr, n);
    gl.uniform1f(u('m'), 0); // un-mirrored: viewers see the same orientation as the native camera (the preview mirrors itself)

    const schedule = () => {
      this.handle = video.requestVideoFrameCallback ? video.requestVideoFrameCallback(draw) : requestAnimationFrame(draw);
    };
    const draw = (now: number) => {
      if (this.stopped) return;
      schedule();
      const vw = video.videoWidth;
      if (!vw || video.readyState < 2) return;
      const w = Math.min(vw, MAX_WIDTHS[this.step]) & ~1;
      const h = Math.round((video.videoHeight * w) / vw) & ~1;
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; gl.viewport(0, 0, w, h); }
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, video);
      gl.uniform2f(u('px'), 1 / w, 1 / h);
      gl.uniform1f(u('sm'), this.levels.smoothing); gl.uniform1f(u('wh'), this.levels.whitening);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      this.watch(now);
    };
    this.video = video; this.canvas = canvas;
    this.processedTrack = canvas.captureStream().getVideoTracks()[0]; // a frame is emitted on every draw: no fixed-rate padding
    schedule();
  }

  /** Slow device: if we render clearly fewer frames than the camera delivers, step the resolution down (never back up). */
  private watch(now: number) {
    const q = this.video?.getVideoPlaybackQuality?.();
    if (!this.winStart) { this.winStart = now; this.winFrames = 0; this.winSource = q?.totalVideoFrames ?? 0; return; }
    this.winFrames += 1;
    const dt = now - this.winStart;
    if (dt < 2500) return;
    const src = (q?.totalVideoFrames ?? 0) - this.winSource;
    const slow = src > 0 ? this.winFrames < src * 0.8 : (this.winFrames * 1000) / dt < 20;
    if (slow && this.step < MAX_WIDTHS.length - 1) this.step += 1;
    this.winStart = now; this.winFrames = 0; this.winSource = q?.totalVideoFrames ?? 0;
  }

  async restart(opts: VideoProcessorOptions) { await this.destroy(); await this.init(opts); }

  async destroy() {
    this.stopped = true;
    if (this.video?.cancelVideoFrameCallback) this.video.cancelVideoFrameCallback(this.handle); else cancelAnimationFrame(this.handle);
    if (this.processedTrack && this.canvas) this.processedTrack.stop();
    if (this.video) { this.video.pause(); this.video.srcObject = null; }
    this.processedTrack = undefined; this.video = undefined; this.canvas = undefined;
  }
}
