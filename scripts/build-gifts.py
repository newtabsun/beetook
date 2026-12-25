#!/usr/bin/env python3
"""Turns the owner's gift pictures (big transparent PNGs) into the two light files the app loads.

  python3 scripts/build-gifts.py <folder with the PNGs> [more folders]

For every entry of scripts/gifts.json:
  public/gifts/<art>-s.webp   224 px, gift list and side banner
  public/gifts/<art>-l.webp   720 px, centre animation (only from tier 3 up)
It also writes the migration text with the whole catalog (scripts/gifts.sql). Empty borders are cut off. When a picture changes, raise the number at the end of "art": phones keep the files for a year.
"""
import json, pathlib, sys
import cv2, numpy as np

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / 'public' / 'gifts'

def trimmed(path):
    im = cv2.imdecode(np.fromfile(path, np.uint8), cv2.IMREAD_UNCHANGED)
    if im is None or im.ndim != 3 or im.shape[2] != 4: raise SystemExit(f'{path}: not a transparent PNG')
    x, y, w, h = cv2.boundingRect((im[..., 3] > 12).astype(np.uint8))
    return im[y:y + h, x:x + w]

def small(im, size):
    z = min(1, size / max(im.shape[:2]))
    f = im.astype(np.float32); a = f[..., 3:] / 255
    f[..., :3] *= a  # colours weighted by opacity: no dark or light edge around the picture
    f = cv2.resize(f, None, fx=z, fy=z, interpolation=cv2.INTER_AREA); a = f[..., 3:] / 255
    f[..., :3] = np.where(a > 0, f[..., :3] / np.maximum(a, 1e-4), 0)
    return np.clip(f + 0.5, 0, 255).astype(np.uint8)

def light(im):
    """The strongest colour of the picture, brightened: the light behind it in the centre animation."""
    s = cv2.resize(im, (64, 64), interpolation=cv2.INTER_AREA); hsv = cv2.cvtColor(s[..., :3], cv2.COLOR_BGR2HSV).reshape(-1, 3).astype(float)
    w = hsv[:, 1] / 255 * hsv[:, 2] / 255 * s[..., 3].reshape(-1) / 255
    h = np.histogram(hsv[:, 0], 18, (0, 180), weights=w)[0]; k = (hsv[:, 0] // 10).astype(int) == h.argmax()
    b, g, r = cv2.cvtColor(np.uint8([[[np.average(hsv[k, 0], weights=w[k] + 1e-6), min(190, np.average(hsv[k, 1], weights=w[k] + 1e-6)), 255]]]), cv2.COLOR_HSV2BGR)[0, 0]
    return f'#{r:02X}{g:02X}{b:02X}'

if __name__ == '__main__':
    src = {p.name: p for d in sys.argv[1:] for p in pathlib.Path(d).rglob('*.png')}
    OUT.mkdir(parents=True, exist_ok=True); rows = []; total = 0
    gifts = json.loads((ROOT / 'scripts' / 'gifts.json').read_text())
    for g in gifts:
        if not g.get('video'): [f.unlink() for f in OUT.glob(g['art'] + '-*.webp')]
    for g in gifts:
        if g.get('video'): continue  # made by build-gift-video.py
        im = trimmed(src[g['file']])
        art = {'src': g['art'], 'r': round(im.shape[0] / im.shape[1], 3), 'fx': g['fx'], 'glow': light(im)}
        if g.get('ribbon'): art['ribbon'] = g['ribbon']
        tier = 1 if g['coins'] < 100 else 2 if g['coins'] <= 500 else 3
        rows.append("  ('%s', '%s', '%s', %d, %d, %d, '%s')" % (g['id'], g['name'].replace("'", "''"), g['emoji'], g['coins'], tier, g['coins'], json.dumps(art, separators=(',', ':'))))
        for tag, size, q in [('s', 224, 78)] + ([('l', 720, 74)] if g['coins'] > 500 else []):
            p = OUT / f"{g['art']}-{tag}.webp"
            cv2.imwrite(str(p), small(im, size), [cv2.IMWRITE_WEBP_QUALITY, q])
            total += p.stat().st_size
    (ROOT / 'scripts' / 'gifts.sql').write_text(',\n'.join(rows) + '\n')
    print(len(rows), 'gifts', total // 1024, 'KB')
