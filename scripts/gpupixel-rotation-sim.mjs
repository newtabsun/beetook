// Pixel-level check: a synthetic upright scene is captured by a Camera2 sensor mounted with SENSOR_ORIENTATION,
// then the app pipeline (rotateRgbaImage clockwise by Camera2 rule, then mirror for front) must give back the scene
// upright; front must equal the selfie mirror. Also reproduces the vC34 error (CCW rotateM on uv).
const W = 16, H = 9; // sensor buffer is landscape
// Scene in portrait (9 wide x 16 tall): marker "top" = row 0, "left" = col 0.
const scene = (x, y) => `${x},${y}`;
const rotCW = (img, w, h) => { const o = []; for (let y = 0; y < w; y++) { o.push([]); for (let x = 0; x < h; x++) o[y].push(img[h - 1 - x][y]); } return o; };
const rot = (img, deg) => { let a = img; for (let i = 0; i < deg / 90; i++) a = rotCW(a, a[0].length, a.length); return a; };
const mirror = (img) => img.map((r) => [...r].reverse());
const eq = (a, b) => a.length === b.length && a.every((r, y) => r.every((v, x) => v === b[y][x]));
const upright = Array.from({ length: W }, (_, y) => Array.from({ length: H }, (_, x) => scene(x, y)));
// What a sensor sees: scene rotated CCW by sensor orientation (that's why it needs CW to fix); front lens additionally mirrors.
// Camera2 buffers are never mirrored; SENSOR_ORIENTATION = CW degrees to make them upright (display 0).
const capture = (sensor) => rot(upright, (360 - sensor) % 360);
const rule = (s, d, f) => (f ? (s + d) % 360 : (s - d + 360) % 360);
let pass = 0, total = 0;
for (const front of [true, false]) for (const sensor of [90, 270]) {
  const raw = capture(sensor);
  const r = rule(sensor, 0, front);
  let out = rot(raw, r);
  if (front) out = mirror(out); // display mirror (selfie)
  const want = front ? mirror(upright) : upright; // selfie view = mirror of scene
  const ok = eq(out, want) && out.length === W && out[0].length === H;
  // vC34 style: rotate the other way (CCW) by same degrees
  let bad = rot(raw, (360 - r) % 360); if (front) bad = mirror(bad);
  total++; if (ok) pass++;
  console.log(`${front ? 'front' : 'back '} sensor=${sensor} rot=${r} -> ${ok ? 'PASS upright' : 'FAIL'} | CCW(vC34-style) upright? ${eq(bad, want)}`);
}
console.log(`${pass}/${total}`); process.exit(pass === total ? 0 : 1);
