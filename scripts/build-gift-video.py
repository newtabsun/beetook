#!/usr/bin/env python3
"""Turns a video on a green, magenta or blue background into a gift video with real transparency.

  python3 scripts/build-gift-video.py <video.mp4> <art name, e.g. royal_lion_1> <cut> <still s> [x0,y0,size|-] [mode]

cut    parts of the source with an optional speed: "0-5x1.5,5-10" = seconds 0-5 at 1.5 times the speed, then 5-10 as they are.
still  second of the source for the pictures; x0,y0,size: square for the gift list as parts of the width (default: upper part).
mode   what the scene is made of, when the usual cleaning is not enough:
       clean   vehicles and white smoke on green: no green in smoke, glass and paint (grass keeps its colour)
       smoke   coloured smoke on green: thin smoke gets the colour of the thick smoke beside it
       keep    bluish walls on blue: the inside of the figure stays exactly as it is
       leaves  trees on blue: no blue between the leaves
public/gifts/<art>.mp4     one ordinary H.264 file, 1088x1280: on the left the picture (colours already weighted by opacity,
                           720x1280), on the right its transparency (360x640, white = solid). The app puts both together.
public/gifts/<art>-s.webp  gift list, public/gifts/<art>-l.webp  shown instead when the video cannot play.
"""
import pathlib, subprocess, sys
import cv2, numpy as np

W, H, SW, SH = 720, 1280, 1088, 1280

def frames(f, w=W, h=H):
    p = subprocess.Popen(['ffmpeg', '-loglevel', 'error', '-i', f, '-vf', 'scale=720:1280:in_color_matrix=bt709:in_range=tv:out_range=pc:flags=lanczos+accurate_rnd+full_chroma_int+full_chroma_inp', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], stdout=subprocess.PIPE)
    while len(b := p.stdout.read(w * h * 3)) == w * h * 3: yield np.frombuffer(b, np.uint8).reshape(h, w, 3)

def surplus(f, kind):
    """How much more of the background colour than a neutral or natural colour has."""
    R, G, B = f[..., 0], f[..., 1], f[..., 2]
    return {'green': lambda: G - np.maximum(R, B), 'blue': lambda: B - np.maximum(R, G), 'magenta': lambda: np.minimum(R, B) - G}[kind]()

def kind_of(im):
    c = np.median(im[:60].reshape(-1, 3), 0).astype(np.float32); return max(('green', 'blue', 'magenta'), key=lambda k: surplus(c, k))

def key(im, kind, mode=''):
    """-> (colour weighted by opacity 0..255, opacity 0..1)"""
    f = im.astype(np.float32); m = surplus(f, kind); far = m > .6 * m.max(); bg = np.array([np.median(f[..., k][far]) for k in range(3)], np.float32)
    raw = 1 - m / surplus(bg, kind); a = np.clip((raw - .06) / (.92 - .06), 0, 1)
    # inside of the figure: small stones and flowers in the background's colour stay solid, real gaps stay open
    core = cv2.morphologyEx((raw > .6 if mode == 'keep' else a > .9).astype(np.uint8), cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
    n, l, st, _ = cv2.connectedComponentsWithStats(1 - core, connectivity=4)
    low = np.full(n, 1., np.float32); np.minimum.at(low, l.ravel(), raw.ravel()); ok = (st[:, 4] < 500) & (low > .3); ok[0] = False
    full = (core | ok[l]).astype(np.uint8); deep = cv2.erode(full, np.ones((3, 3), np.uint8)) > 0; a[deep & (raw > (.8 if mode in ('clean', 'smoke') else .4))] = 1
    C = np.clip(f - (1 - a)[..., None] * bg, 0, 255)
    # light of the background on edges, hair and sparks: only its surplus goes, gold and white keep their colour
    band = 1 - cv2.GaussianBlur(cv2.erode(full, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (13, 13))).astype(np.float32), (0, 0), 2.2)
    if kind == 'green':
        lim = np.minimum(np.maximum(C[..., 0], C[..., 2]), .75 * C[..., 0] + .26 * C[..., 2]); lim = np.maximum(lim, np.where(C[..., 2] > C[..., 0], C[..., 0] + .62 * (C[..., 2] - C[..., 0]), 0))  # blue paint, sea and smoke stay blue
        C[..., 1] = C[..., 1] * (1 - band) + np.minimum(C[..., 1], lim) * band
        C[..., 1] = np.where(deep & (raw < .62), lim * .7, C[..., 1])  # background seen through tiny gaps: a shadow, not a spot
        if mode in ('clean', 'smoke'):  # grey, white and bluish things have no green of their own
            hi, lo = np.maximum(C[..., 0], C[..., 2]), np.minimum(C[..., 0], C[..., 2]); grey = np.clip((60 - (C[..., 0] - C[..., 2])) / 25, 0, 1)
            C[..., 1] -= np.maximum(0, C[..., 1] - (lo + .5 * (hi - lo) + 2)) * grey
        if mode == 'smoke': C, a = smoke(f, C, a, bg)
    else:
        # Fur, leaves and cloth mixed with the background: the colour just inside of the figure tells what the edge would be
        # without it, and how much of the background is in every edge pixel follows from that.
        sure = cv2.erode(((raw > .965) & (full > 0)).astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9))).astype(np.float32)
        near = cv2.GaussianBlur(sure, (0, 0), 4.5); F = cv2.GaussianBlur(f * sure[..., None], (0, 0), 4.5) / np.maximum(near, 1e-4)[..., None]
        d = F - bg; est = np.clip((((f - bg) * d).sum(2) / np.maximum((d * d).sum(2), 1) - .10) / .82, 0, 1)
        n, l, st, _ = cv2.connectedComponentsWithStats((raw < .3).astype(np.uint8), connectivity=4); big = st[:, 4] > 60; big[0] = False
        rim = cv2.GaussianBlur(cv2.dilate(big[l].astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (17, 17))).astype(np.float32), (0, 0), 1.2)
        w = np.clip(near / .03, 0, 1) * (1 - cv2.GaussianBlur(sure, (0, 0), 1.2)) * rim  # only next to real background, only where the inside is close
        a = a * (1 - w) + np.minimum(a, est) * w
        C = np.clip(f - (1 - a)[..., None] * bg, 0, 255)
        C = C * (1 - .92 * w[..., None]) + F * a[..., None] * .92 * w[..., None]
        s = np.maximum(0, surplus(C, kind)) * np.maximum(band, (deep & (raw < .62)).astype(np.float32))
        for k in ((2,) if kind == 'blue' else (0, 2)): C[..., k] -= s
    # dust, smoke and the glow of fire took on the background's colour: back to grey, sand or orange
    if mode == 'keep':
        w = cv2.GaussianBlur(cv2.erode(full, np.ones((9, 9), np.uint8)).astype(np.float32), (0, 0), 1.2); C, a = C * (1 - w[..., None]) + f * w[..., None], np.maximum(a, w)
    if mode == 'leaves': C[..., 2] = np.minimum(C[..., 2], .5 * C[..., 1] + .5 * C[..., 0])
    if kind != 'green' and mode != 'keep':
        t = 1. if kind == 'blue' else np.clip((.97 - a) / .1, 0, 1); C[..., 2] -= np.maximum(0, C[..., 2] - C[..., 1]) * t
        thin = np.clip((.95 - a) / .3, 0, 1); C[..., 1] += np.maximum(0, .62 * C[..., 0] - C[..., 1]) * thin; C[..., 2] += np.maximum(0, .42 * C[..., 0] - C[..., 2]) * thin
    soft = np.clip(np.arange(H, dtype=np.float32) / 64, 0, 1)[:, None]; soft = soft * soft * (3 - 2 * soft); C, a = C * soft[..., None], a * soft  # what reaches the top edge fades out there
    return np.clip(np.minimum(C, (a * 255)[..., None]), 0, 255), a

def bundle(out):
    """The list of the videos that go into the phone app itself."""
    names = sorted(p.name[:-6] for p in out.glob('*-v.mp4'))
    (out.parent.parent / 'src/features/gifts/giftBundle.ts').write_text('// Written by scripts/build-gift-video.py: gift videos that are part of the phone app, ready without any loading.\nexport const BUNDLE: Record<string, number> = {\n' + ''.join(f"  {n}: require('../../../public/gifts/{n}-v.mp4'),\n" for n in names) + '};\n')

def smoke(f, C, a, bg):
    """Thin red, yellow or blue smoke in front of green looks olive or teal: colour and opacity follow from the thick smoke near it."""
    g = cv2.resize(f, None, fx=.25, fy=.25, interpolation=cv2.INTER_AREA); R, G, B = g[..., 0], g[..., 1], g[..., 2]; F, W = 0, 1e-4
    sat = np.maximum(R, B) - np.minimum(np.minimum(R, G), B) > 70
    for sure in (sat & (R > 150) & (G < .55 * R), sat & (R > 185) & (G < .88 * R) & (G > .6 * R) & (B < .55 * R), sat & (B > 140) & (B > 1.25 * G) & (B > 1.7 * R)):
        n = cv2.GaussianBlur(sure.astype(np.float32), (0, 0), 14); c = cv2.GaussianBlur(g * sure[..., None], (0, 0), 14) / np.maximum(n, 1e-5)[..., None]
        # how well a mix of this smoke and the background explains the pixel
        d = c - bg; k = np.clip(((g - bg) * d).sum(2) / np.maximum((d * d).sum(2), 1), 0, 1); miss = np.linalg.norm(g - bg - k[..., None] * d, axis=2)
        w = np.exp(-(miss / 22) ** 2) * np.clip(n / .02, 0, 1) + 1e-5 * n; F = F + c * w[..., None]; W = W + w
    F = cv2.resize(cv2.GaussianBlur(F, (0, 0), 1.5) / cv2.GaussianBlur(W, (0, 0), 1.5)[..., None], (f.shape[1], f.shape[0])); near = cv2.resize(np.clip(W / .02, 0, 1).astype(np.float32), (f.shape[1], f.shape[0]))
    d = F - bg; est = np.clip(((f - bg) * d).sum(2) / np.maximum((d * d).sum(2), 1), 0, 1); est = np.clip((est - .05) / .87, 0, 1)
    R, G, B = f[..., 0], f[..., 1], f[..., 2]; hi, lo = np.maximum(R, B), np.minimum(R, B)
    w = np.clip((G - np.where(R > B, np.clip(1.15 * F[..., 1] / np.maximum(F[..., 0], 1), .4, .86) * R, .74 * B)) / 22, 0, 1) * np.clip((np.maximum(G, hi) - lo - 45) / 30, 0, 1) * near  # greenish and coloured: not the plane
    w = cv2.GaussianBlur(w, (0, 0), 1.2); a = a * (1 - w) + np.minimum(a, est) * w
    return C * (1 - w[..., None]) + F * (a * w)[..., None], a

def ground(im, kind):
    """Height of a strip of background under the scene (0 when the ground reaches the bottom)."""
    f = im[-200:].astype(np.float32); hit = surplus(f, kind) < 90; first = np.where(hit.any(0), hit[::-1].argmax(0), 0); g = np.percentile(first, 99)
    return float(g) if (first > 3).mean() > .35 and g < 120 else 0.

def probe(src, what, stream='v'):
    return subprocess.run(['ffprobe', '-v', 'error', '-select_streams', stream, '-show_entries', f'stream={what}', '-of', 'csv=p=0', src], capture_output=True, text=True).stdout.strip()

if __name__ == '__main__':
    src, art, cut, still = sys.argv[1], sys.argv[2], sys.argv[3], float(sys.argv[4])
    out = pathlib.Path(__file__).resolve().parent.parent / 'public' / 'gifts'; a, b = map(int, probe(src, 'r_frame_rate').split('/')); rate = a / b; FPS = 24
    parts = []
    for p in cut.split(','):
        r, _, x = p.partition('x'); s, e = map(float, r.split('-')); parts.append((s, e, float(x or 1)))
    master = out.parent.parent / 'scripts' / 'gift-masters' / f'{art}.mp4'; master.parent.mkdir(exist_ok=True)
    dur = sum((e - s) / x for s, e, x in parts); times = []
    for s, e, x in parts: times += [s + i * x / FPS for i in range(round((e - s) / x * FPS))]
    fade = min(.6, dur / 6); sound = bool(probe(src, 'codec_name', 'a'))
    af = ';'.join(f'[1:a]atrim={s}:{e},asetpts=PTS-STARTPTS,atempo={x},afade=in:d=0.03,afade=out:st={(e - s) / x - .03}:d=0.03[p{i}]' for i, (s, e, x) in enumerate(parts)) + ';' + ''.join(f'[p{i}]' for i in range(len(parts))) + \
        f'concat=n={len(parts)}:v=0:a=1,afade=out:st={dur - fade}:d={fade},loudnorm=I=-20:TP=-3:LRA=9,aresample=44100[a]'
    enc = subprocess.Popen(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{SW}x{SH}', '-r', str(FPS), '-i', '-'] + (['-i', src, '-filter_complex', af, '-map', '0:v', '-map', '[a]', '-c:a', 'aac', '-b:a', '96k', '-ac', '1'] if sound else []) +
        ['-vf', 'scale=out_color_matrix=bt709:out_range=tv', '-c:v', 'libx264', '-profile:v', 'high', '-level', '4.0', '-preset', 'slow', '-crf', '25', '-maxrate', '3500k', '-bufsize', '5000k', '-pix_fmt', 'yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
         '-movflags', '+faststart', str(master)], stdin=subprocess.PIPE)
    want = [round(t * rate) for t in times]; need = set(want); at = 0; kind = None; photo = round(still * rate)
    gaps = []
    for im in frames(src): kind = kind or kind_of(im); gaps.append(ground(im, kind))
    drop = np.minimum.accumulate(1.12 * np.convolve(np.pad(gaps, 12, 'edge'), np.ones(25) / 25, 'valid')) if gaps[0] > 0 and np.median(gaps[len(gaps) // 2:]) == 0 else np.zeros(len(gaps))  # sets a floating scene down on the bottom
    for i, im in enumerate(frames(src)):
        if i not in need and i != photo: continue
        if drop[i] >= 1: k = int(round(drop[i])); im = np.vstack([np.repeat(im[:1], k, 0), im[:-k]])
        C, a = key(im, kind, sys.argv[6] if len(sys.argv) > 6 else '')
        if i == photo:
            s = np.dstack([np.clip(C / np.maximum(a, 1e-3)[..., None], 0, 255)[..., ::-1], a * 255]).astype(np.uint8)
            x, y, w, h = cv2.boundingRect(cv2.morphologyEx((s[..., 3] > 60).astype(np.uint8), cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))); whole = s[y:y + h, x:x + w]
            if len(sys.argv) > 5 and sys.argv[5] != '-': x0, y0, z0 = (int(float(v) * W) for v in sys.argv[5].split(',')); part = s[y0:y0 + z0, x0:x0 + z0]
            else: part = whole[:int(w * 1.02)]
            for tag, size, q in (('s', 224, part), ('l', 720, whole)):
                z = min(1, size / max(q.shape[:2])); cv2.imwrite(str(out / f'{art}-{tag}.webp'), cv2.resize(q, None, fx=z, fy=z, interpolation=cv2.INTER_AREA), [cv2.IMWRITE_WEBP_QUALITY, 78])
            print('r =', round(h / w, 3))
        while at < len(want) and want[at] == i:
            if not at or want[at - 1] != i:
                sheet = np.zeros((SH, SW, 3), np.uint8); sheet[:, :W] = (C + .5).astype(np.uint8)
                sheet[:SH // 2, 728:] = cv2.resize(np.clip(a * 255 + .5, 0, 255).astype(np.uint8), (360, 640), interpolation=cv2.INTER_AREA)[..., None]
            enc.stdin.write(sheet.tobytes()); at += 1
    enc.stdin.close(); enc.wait()
    # what people get: one small file for everybody
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', str(master), '-vf', 'scale=816:960:flags=lanczos', '-c:v', 'libx264', '-profile:v', 'high', '-preset', 'veryslow', '-crf', '31', '-x264-params', 'aq-mode=3:ref=4:bframes=4:deblock=-1,-1', '-maxrate', '1000k', '-bufsize', '1800k', '-pix_fmt', 'yuv420p',
        '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv', '-c:a', 'aac', '-b:a', '48k', '-movflags', '+faststart', str(out / f'{art}-v.mp4')], check=True)
    bundle(out)
    print(kind, at, 'frames', round(dur, 2), 's', (out / f'{art}-v.mp4').stat().st_size // 1024, 'KB')
