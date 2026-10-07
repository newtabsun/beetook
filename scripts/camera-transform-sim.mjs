// CPU replica of BeautyRenderer VS (T29). Builds a sensor buffer that contains an upright "F" rotated the way a
// sensor with `rotationDegrees` delivers it, runs the exact shader math per output pixel and checks:
// upright (+ mirrored for front), not stretched (square stays square), no extra zoom (crop = minimal aspect-fill).
const W = 1920, H = 1080; // sensor buffer (landscape, as CameraX delivers for a 16:9 request)
const VW = 1080, VH = 2400; // phone view (portrait)

// Scene in upright display space (y down), normalised 0..1 over the content rect (portrait 1080x1920).
// "F": vertical bar + top bar + middle bar, plus a square at the bottom-right to measure stretch.
let CA = 1080 / 1920;
function scene(x, y) {
  if (x > 0.2 && x < 0.3 && y > 0.2 && y < 0.8) return 1;
  if (x > 0.2 && x < 0.7 && y > 0.2 && y < 0.3) return 1;
  if (x > 0.2 && x < 0.55 && y > 0.45 && y < 0.55) return 1;
  // square: 0.2 of content width, aspect corrected to be a real square in pixels (content 1080x1920)
  if (x > 0.45 && x < 0.55 && y > 0.65 && y < 0.65 + 0.1 * CA) return 2;
  return 0;
}
// Content (displayed orientation) is buffer rotated clockwise by R. Buffer pixel → content pixel.
function bufferPixel(bx, by, R, cw, ch) {
  // inverse: which content point lands on buffer (bx,by)?  rotate content clockwise by R → buffer.
  // We build buffer as: content rotated counter-clockwise by R (so rotating buffer clockwise by R gives content).
  let x, y;
  if (R === 0) { x = bx; y = by; }
  else if (R === 90) { x = by; y = W - bx; }          // ccw 90: content(x,y) → buffer(bx=W-y? ) see check below
  else if (R === 180) { x = W - bx; y = H - by; }
  else { x = H - by; y = bx; }
  return scene(x / cw, y / ch);
}
function run(R, front, sign) {
  const rot = R % 180 !== 0;
  const cw = rot ? H : W, ch = rot ? W : H; // content size after rotation
  CA = cw / ch;
  const ca = cw / ch, va = VW / VH;
  const sx = ca > va ? va / ca : 1, sy = ca > va ? 1 : ca / va;
  const mirror = front ? -1 : 1;
  const a = (sign * R * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  let bad = 0, n = 0, sqMinX = 1e9, sqMaxX = -1, sqMinY = 1e9, sqMaxY = -1;
  for (let py = 0; py < VH; py += 6) for (let px = 0; px < VW; px += 6) {
    const ax = ((px + 0.5) / VW) * 2 - 1, ay = 1 - ((py + 0.5) / VH) * 2; // aPos, y up
    // === shader ===
    let u = ax * sx * mirror * 0.5, v = ay * sy * 0.5;
    const ru = c * u - s * v, rv = s * u + c * v;
    u = ru + 0.5; v = rv + 0.5;
    // uST = y-flip (camera2 SurfaceTexture default) → memory coords, row 0 = image top
    const tx = u, ty = 1 - v;
    // === end ===
    const got = bufferPixel(Math.min(W - 1, tx * W), Math.min(H - 1, ty * H), R, cw, ch);
    // expected: upright scene, view shows the centre-cropped content (mirrored for front)
    const dx = (px + 0.5) / VW, dy = (py + 0.5) / VH;
    let ex = 0.5 + (dx - 0.5) * sx; const ey = 0.5 + (dy - 0.5) * sy;
    if (front) ex = 1 - ex;
    const want = scene(ex, ey);
    n++; if (got !== want) bad++;
    if (got === 2) { sqMinX = Math.min(sqMinX, px); sqMaxX = Math.max(sqMaxX, px); sqMinY = Math.min(sqMinY, py); sqMaxY = Math.max(sqMaxY, py); }
  }
  const sqAspect = (sqMaxX - sqMinX + 6) / (sqMaxY - sqMinY + 6);
  return { mismatch: bad / n, sqAspect, visible: `${(sx * 100).toFixed(1)}%x${(sy * 100).toFixed(1)}%` };
}
let fail = 0;
for (const sign of [1, -1]) {
  const rows = [];
  for (const R of [0, 90, 180, 270]) for (const front of [false, true]) {
    const r = run(R, front, sign);
    const ok = r.mismatch < 0.01 && Math.abs(r.sqAspect - 1) < 0.08;
    rows.push(`${ok ? 'PASS' : 'FAIL'} sign=${sign} R=${R} ${front ? 'front' : 'back '} mismatch=${(r.mismatch * 100).toFixed(2)}% square=${r.sqAspect.toFixed(3)} visible=${r.visible}`);
    if (!ok && sign === Number(process.argv[2] ?? -1)) fail++;
  }
  console.log(rows.join('\n'));
}
console.log(fail ? `FAILED ${fail}` : 'ALL PASS for chosen sign');
process.exit(fail ? 1 : 0);
