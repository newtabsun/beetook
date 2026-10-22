// Web beauty for the LiveKit camera track: same WebGL shader as the web beauty camera, published as the processed track
// (never the raw camera). Frame rate is capped at 24 fps to keep CPU/GPU and battery low.
import type { Track, TrackProcessor, VideoProcessorOptions } from 'livekit-client';
import { BEAUTY_FS, BEAUTY_VS } from '../../../modules/gpupixel-camera/webShader';
import type { BeautyLevels } from '../../../modules/gpupixel-camera';

const FPS = 24;

export class WebBeautyProcessor implements TrackProcessor<Track.Kind.Video, VideoProcessorOptions> {
  name = 'bee-beauty';
  processedTrack?: MediaStreamTrack;
  private levels: BeautyLevels = { smoothing: 0, whitening: 0 };
  private video?: HTMLVideoElement;
  private canvas?: HTMLCanvasElement;
  private raf = 0;
  private last = 0;
  private stopped = true;

  setLevels(l: BeautyLevels) { this.levels = l; }

  async init(opts: VideoProcessorOptions) {
    this.stopped = false;
    const video = document.createElement('video');
    video.muted = true; video.playsInline = true;
    video.srcObject = new MediaStream([opts.track]);
    await video.play().catch(() => undefined);
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl', { preserveDrawingBuffer: false });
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
    const tick = (now: number) => {
      if (this.stopped) return;
      this.raf = requestAnimationFrame(tick);
      if (now - this.last < 1000 / FPS - 2 || video.readyState < 2 || !video.videoWidth) return;
      this.last = now;
      if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) { canvas.width = video.videoWidth; canvas.height = video.videoHeight; gl.viewport(0, 0, canvas.width, canvas.height); }
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, video);
      gl.uniform2f(u('px'), 1 / canvas.width, 1 / canvas.height);
      gl.uniform1f(u('sm'), this.levels.smoothing); gl.uniform1f(u('wh'), this.levels.whitening);
      gl.uniform1f(u('m'), 0); // un-mirrored: viewers see the same orientation as the native camera (preview mirrors itself)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };
    this.video = video; this.canvas = canvas;
    this.raf = requestAnimationFrame(tick);
    this.processedTrack = canvas.captureStream(FPS).getVideoTracks()[0];
  }

  async restart(opts: VideoProcessorOptions) { await this.destroy(); await this.init(opts); }

  async destroy() {
    this.stopped = true;
    cancelAnimationFrame(this.raf);
    if (this.processedTrack && this.canvas) this.processedTrack.stop();
    if (this.video) { this.video.pause(); this.video.srcObject = null; }
    this.processedTrack = undefined; this.video = undefined; this.canvas = undefined;
  }
}
