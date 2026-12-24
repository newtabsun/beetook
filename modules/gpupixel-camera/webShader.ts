// Beauty filter for the browser (Go Live preview, Create camera and the published LiveKit track). The Android live filter
// (LiveBeautyProcessor.kt) runs the SAME four passes with the same numbers, so both platforms show the same look:
//   1. scale the frame down to a small working size          2.+3. edge-preserving blur, horizontal then vertical
//   4. full-size composite: only skin is smoothed (every skin tone), pores and hair keep a natural amount of detail, eyes and
//      hair get slightly crisper, brightening follows a soft curve that keeps the skin's own colour (never grey or milky).
// Two 1-D blurs on a small image cost a fraction of one big 2-D blur on the full frame: smoother skin AND less delay.
import type { BeautyLevels } from './types';

const VS = '#ifdef GL_ES\nprecision highp float;\n#endif\nattribute vec2 p;varying vec2 uv;uniform vec2 f;void main(){vec2 q=p*0.5+0.5;uv=vec2(f.x>0.5?1.0-q.x:q.x,f.y>0.5?1.0-q.y:q.y);gl_Position=vec4(p,0.,1.);}';
const HEAD = '#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n#else\nprecision mediump float;\n#endif\nvarying vec2 uv;';
const FS_COPY = `${HEAD}uniform sampler2D t;void main(){gl_FragColor=vec4(texture2D(t,uv).rgb,1.);}`;
export const FS_BLUR = `${HEAD}uniform sampler2D t;uniform vec2 d;
void main(){vec3 c=texture2D(t,uv).rgb;vec3 sum=c;float ws=1.0;
float r=34.0*mix(3.0,1.0,smoothstep(0.1,0.55,dot(c,vec3(0.333))));
for(int i=1;i<=5;i++){float x=float(i);float g=exp(-x*x/14.0);
vec3 a=texture2D(t,uv+d*x).rgb;vec3 e=a-c;float w=g*exp(-dot(e,e)*r);sum+=a*w;ws+=w;
a=texture2D(t,uv-d*x).rgb;e=a-c;w=g*exp(-dot(e,e)*r);sum+=a*w;ws+=w;}
gl_FragColor=vec4(sum/ws,1.);}`;
export const BEAUTY_BODY = `
float skinOf(vec3 b){float s=b.r+b.g+b.b+0.001;float r=b.r/s;float g=b.g/s;
return smoothstep(0.345,0.385,r)*(1.0-smoothstep(0.54,0.62,r))*smoothstep(0.21,0.26,g)*(1.0-smoothstep(0.36,0.39,g))*smoothstep(0.12,0.3,s);}
vec3 beauty(vec3 c,vec3 b,float sm,float wh){float k=skinOf(b);vec3 hp=c-b;
vec3 skin=b+hp*(1.0-0.9*sm);vec3 rest=c+hp*0.35*max(sm,wh);
vec3 o=clamp(mix(rest,skin,k),0.0,1.0);
float y=dot(o,vec3(0.299,0.587,0.114));float q=1.0+2.6*wh;
float ny=wh>0.001?log(1.0+y*(q-1.0))/log(q):y;
float a=mix(0.45,1.0,k);float t=mix(y,ny,a);vec3 l=mix(o*(t/max(y,0.02)),o+(t-y),0.5);l+=vec3(0.018,0.004,0.010)*k*max(sm*0.6,wh);
l=clamp(l,0.0,1.0);return mix(l,l*l*(3.0-2.0*l),0.14*max(sm*0.5,wh));}`;
const FS_OUT = `${HEAD}uniform sampler2D t;uniform sampler2D u;uniform float sm;uniform float wh;${BEAUTY_BODY}
void main(){gl_FragColor=vec4(beauty(texture2D(t,uv).rgb,texture2D(u,uv).rgb,sm,wh),1.);}`;

type Prog = { p: WebGLProgram; u: Record<string, WebGLUniformLocation | null> };

export class BeautyPipeline {
  private copy: Prog; private blur: Prog; private out: Prog;
  private src: WebGLTexture; private a: { t: WebGLTexture; f: WebGLFramebuffer }; private b: { t: WebGLTexture; f: WebGLFramebuffer };
  private sw = 0; private sh = 0;

  /** Throws when the browser cannot compile or run the filter (the caller then shows the normal camera). */
  constructor(private gl: WebGLRenderingContext | WebGL2RenderingContext) {
    this.copy = this.prog(FS_COPY, ['t', 'f']); this.blur = this.prog(FS_BLUR, ['t', 'd', 'f']); this.out = this.prog(FS_OUT, ['t', 'u', 'sm', 'wh', 'f']);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.src = this.tex();
    const fb = () => ({ t: this.tex(), f: gl.createFramebuffer()! });
    this.a = fb(); this.b = fb();
  }

  private prog(fs: string, names: string[]): Prog {
    const { gl } = this; const p = gl.createProgram()!;
    [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, fs]].forEach(([k, s]) => { const o = gl.createShader(k as number)!; gl.shaderSource(o, s as string); gl.compileShader(o); gl.attachShader(p, o); });
    gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('beauty shader');
    return { p, u: Object.fromEntries(names.map((n) => [n, gl.getUniformLocation(p, n)])) };
  }

  private tex() {
    const { gl } = this; const t = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, t);
    [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T].forEach((k) => gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE));
    [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER].forEach((k) => gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR));
    return t;
  }

  private quad(pr: Prog, target: WebGLFramebuffer | null, w: number, h: number, fx = 0, fy = 0) {
    const { gl } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target); gl.viewport(0, 0, w, h);
    gl.uniform2f(pr.u.f, fx, fy); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  /** `short`: working size of the blur (short side in px); smaller = cheaper on weak devices. */
  draw(source: TexImageSource, w: number, h: number, lv: BeautyLevels, mirror: boolean, short = 360, rounds = 2) {
    const { gl } = this;
    const k = Math.min(1, short / Math.min(w, h));
    const sw = Math.max(2, Math.round(w * k)); const sh = Math.max(2, Math.round(h * k));
    if (sw !== this.sw || sh !== this.sh) {
      this.sw = sw; this.sh = sh;
      for (const o of [this.a, this.b]) {
        gl.bindTexture(gl.TEXTURE_2D, o.t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, sw, sh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, o.f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, o.t, 0);
      }
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.src); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, source);
    if (lv.smoothing <= 0 && lv.whitening <= 0) { gl.useProgram(this.copy.p); this.quad(this.copy, null, w, h, mirror ? 1 : 0, 1); return; }
    gl.useProgram(this.copy.p); this.quad(this.copy, this.a.f, sw, sh);
    const step = (Math.min(sw, sh) / 360) * 1.9;
    gl.useProgram(this.blur.p);
    // The second round (finer steps) evens out what the first one left: soft skin without a plastic edge.
    for (let i = 0; i < (lv.smoothing > 0 ? rounds : 0); i++) {
      const d = i ? step * 0.6 : step;
      gl.bindTexture(gl.TEXTURE_2D, this.a.t); gl.uniform2f(this.blur.u.d, d / sw, 0); this.quad(this.blur, this.b.f, sw, sh);
      gl.bindTexture(gl.TEXTURE_2D, this.b.t); gl.uniform2f(this.blur.u.d, 0, d / sh); this.quad(this.blur, this.a.f, sw, sh);
    }
    gl.useProgram(this.out.p);
    gl.uniform1i(this.out.u.t, 0); gl.uniform1i(this.out.u.u, 1);
    gl.uniform1f(this.out.u.sm, lv.smoothing); gl.uniform1f(this.out.u.wh, lv.whitening);
    gl.bindTexture(gl.TEXTURE_2D, this.src);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.a.t); gl.activeTexture(gl.TEXTURE0);
    this.quad(this.out, null, w, h, mirror ? 1 : 0, 1);
    // Texture unit 1 must not keep the texture that the next frame renders into.
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, null); gl.activeTexture(gl.TEXTURE0);
  }
}
