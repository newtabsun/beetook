"""Builds the soft exhaust-smoke textures used by the race stage.

The plume must never look like a row of circles, so every texture is a radial
alpha gradient modulated by multi-octave value noise: the centre is semi
transparent, the alpha wobbles, and it reaches exactly zero at 85 % of the
radius, so no hard edge can ever show (all blur lives inside the texture, which
keeps the phone GPU free of filters at runtime).

Usage:  python3 scripts/build_smoke_textures.py
Output: assets/games/car-racing/smoke_{a,b}_{64,128}.png
"""

import os

import numpy as np
from PIL import Image

OUT_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "assets", "games", "car-racing")

COLOR = np.array([232, 230, 225], dtype=float)  # warm grey, like real exhaust vapour
CENTER_ALPHA = 0.46  # centre alpha lands at ~0.5–0.6 after the noise modulation
FADE_START, FADE_END = 0.60, 0.85  # alpha is 0 from 85 % of the radius outwards
OCTAVE_WEIGHTS = {"a": (0.50, 0.30, 0.20), "b": (0.45, 0.35, 0.20)}


def smoothstep(edge0, edge1, x):
    t = np.clip((x - edge0) / (edge1 - edge0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def value_noise(size, res, rng):
    """One octave of bilinear value noise: `res` random cells across the tile."""
    grid = rng.random((res + 2, res + 2))
    lines = np.linspace(0.0, res, size, endpoint=False)
    idx = np.floor(lines).astype(int)
    frac = lines - idx
    frac = frac * frac * (3.0 - 2.0 * frac)  # smooth interpolation, no visible grid
    a, b = grid[np.ix_(idx, idx)], grid[np.ix_(idx, idx + 1)]
    c, d = grid[np.ix_(idx + 1, idx)], grid[np.ix_(idx + 1, idx + 1)]
    top = a + (b - a) * frac[None, :]
    bottom = c + (d - c) * frac[None, :]
    return top + (bottom - top) * frac[:, None]


def build(size, seed, octaves, weights):
    rng = np.random.default_rng(seed)
    coords = (np.arange(size) - (size - 1) / 2.0) / (size / 2.0)
    radius = np.sqrt(coords[:, None] ** 2 + coords[None, :] ** 2)

    core = 1.0 - smoothstep(FADE_START, FADE_END, radius)
    noise = np.zeros((size, size))
    for res, weight in zip(octaves, weights):
        noise += weight * value_noise(size, res, rng)
    noise /= sum(weights)

    alpha = np.clip(CENTER_ALPHA * core * (0.55 + 0.85 * noise), 0.0, 1.0)
    alpha[radius >= FADE_END] = 0.0  # hard guarantee: fully transparent outside
    alpha[0, 0] = alpha[0, -1] = alpha[-1, 0] = alpha[-1, -1] = 0.0

    shade = (0.94 + 0.12 * noise)[..., None]
    rgb = np.clip(COLOR * shade, 0, 255).astype(np.uint8)
    return Image.fromarray(np.dstack([rgb, (alpha * 255).round().astype(np.uint8)]))


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    variants = list(OCTAVE_WEIGHTS)
    for size in (64, 128):
        base = max(2, size // 8)
        for i, name in enumerate(variants):
            octaves = tuple(max(2, base // (2 ** k)) for k in range(3))
            img = build(size, seed=1000 + size + i * 7, octaves=octaves, weights=OCTAVE_WEIGHTS[name])
            path = os.path.join(OUT_DIR, f"smoke_{name}_{size}.png")
            img.save(path)
            print(f"{path}  {size}x{size}  octaves={octaves}")


if __name__ == "__main__":
    main()
