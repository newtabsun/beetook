#!/usr/bin/env python3
"""Turns the owner's gift pictures (big transparent PNGs) into the two light files the app loads.

  python3 scripts/build-gifts.py <folder with the PNGs>

For every entry of scripts/gifts.json that has "live": true:
  public/gifts/<art>-s.webp   256 px, gift list and side banner
  public/gifts/<art>-l.webp   720 px, centre animation (only from tier 3 up)
Empty borders are cut off. When a picture changes, raise the number at the end of "art": phones keep the files for a year.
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

if __name__ == '__main__':
    src = {p.name: p for p in pathlib.Path(sys.argv[1]).rglob('*.png')}
    OUT.mkdir(parents=True, exist_ok=True)
    for g in json.loads((ROOT / 'scripts' / 'gifts.json').read_text()):
        if not g.get('live'): continue
        im = trimmed(src[g['file']])
        for tag, size, q in [('s', 256, 82)] + ([('l', 720, 80)] if g['coins'] > 500 else []):
            p = OUT / f"{g['art']}-{tag}.webp"
            cv2.imwrite(str(p), small(im, size), [cv2.IMWRITE_WEBP_QUALITY, q])
            print(p.name, 'r =', round(im.shape[0] / im.shape[1], 3), f'{p.stat().st_size // 1024} KB')
