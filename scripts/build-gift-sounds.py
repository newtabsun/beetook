#!/usr/bin/env python3
"""Makes the short sounds of the gift animations (assets/gifts/snd_*.mp3). Everything is computed here, no recordings, so no
rights belong to anybody else.  python3 scripts/build-gift-sounds.py
Rules: at most 2.8 s, no deep bass (phone speakers), soft start and end, all equally loud and well below a speaking voice."""
import pathlib, subprocess, tempfile, wave
import numpy as np
from scipy.signal import butter, sosfilt, fftconvolve

SR = 44100; OUT = pathlib.Path(__file__).resolve().parent.parent / 'assets' / 'gifts'; rng = np.random.default_rng(7)
T = lambda s: np.arange(int(s * SR)) / SR
N = {n: 440 * 2 ** ((i - 9) / 12) for i, n in enumerate('C Cs D Ds E F Fs G Gs A As B'.split())}
hz = lambda name: N[name[:-1]] * 2.0 ** (int(name[-1]) - 4)
def band(x, lo, hi): return sosfilt(butter(2, [lo, hi], 'band', fs=SR, output='sos'), x)
def put(buf, x, at, g=1.0): i = int(at * SR); n = min(len(x), len(buf) - i); buf[i:i + n] += g * x[:n]
def bell(f, d=1.4): t = T(d); return (np.sin(2 * np.pi * f * t) * np.exp(-3.2 * t) + .35 * np.sin(2 * np.pi * 2.76 * f * t) * np.exp(-7 * t) + .12 * np.sin(2 * np.pi * 5.4 * f * t) * np.exp(-13 * t)) * np.minimum(1, t / .004)
def pluck(f, d=1.2): t = T(d); return sum(np.sin(2 * np.pi * f * k * t) * np.exp(-(2.6 + 1.7 * k) * t) / k for k in range(1, 7)) * np.minimum(1, t / .003)
def brass(f, d=1.2, a=.06): t = T(d); e = np.minimum(1, t / a) * np.exp(-1.5 * np.maximum(0, t - .35)); v = 1 + .004 * np.sin(2 * np.pi * 5 * t); return e * sum(np.sin(2 * np.pi * f * k * t * v) * np.exp(-.35 * k * (1.6 - e)) / k ** .7 for k in range(1, 9))
def pad(f, d=2.4): t = T(d); e = np.sin(np.pi * t / d) ** .7; return e * sum(np.sin(2 * np.pi * f * m * t + p) for m, p in ((1, 0), (1.004, 1), (2.003, 2), (.997, 3))) / 4
def noise(d): return rng.standard_normal(int(d * SR))
def whoosh(d=.9, lo=300, hi=3500, peak=.55):
    t = T(d) / d; n = noise(d); e = np.where(t < peak, (t / peak) ** 2, ((1 - t) / (1 - peak)) ** 1.5); a = band(n, lo, lo * 2.5); b = band(n, hi / 2.5, hi); return e * ((1 - e) * a + e * b) * 1.6
def thump(f0=210, f1=95, d=.45): t = T(d); return np.sin(2 * np.pi * np.cumsum(f1 + (f0 - f1) * np.exp(-22 * t)) / SR) * np.exp(-9 * t) + .5 * band(noise(d), 700, 2600) * np.exp(-38 * t)
def crackle(d, rate): x = np.zeros(int(d * SR)); [put(x, band(noise(.012), 1200, 6500) * np.exp(-T(.012) * 380), rng.random() * (d - .02), rng.uniform(.2, 1)) for _ in range(int(d * rate))]; return x
def twinkle(d, n, lo='C6', scale=(0, 2, 4, 7, 9, 12, 14, 16)): x = np.zeros(int(d * SR)); [put(x, bell(hz(lo) * 2 ** (rng.choice(scale) / 12), .6), i / n * (d - .5), rng.uniform(.25, .6)) for i in range(n)]; return x
def chord(names, fn, step=.0, d=2.6): x = np.zeros(int(d * SR)); [put(x, fn(hz(n)), i * step, 1) for i, n in enumerate(names)]; return x

def make():
    s = {}; z = lambda d=2.7: np.zeros(int(d * SR))
    x = z(); put(x, whoosh(.35, 400, 4000, .8), 0, .5); put(x, thump(), .36, 1.5); put(x, chord(['D4', 'A4', 'D5', 'Fs5'], brass), .42, .42); put(x, twinkle(1.6, 9, 'D6'), .7, .4); s['hero'] = x
    x = z(); put(x, whoosh(.7, 250, 2200, .7), 0, .9); put(x, crackle(2.2, 60), .3, .55); r = band(noise(2.2), 220, 900) * np.sin(np.pi * T(2.2) / 2.2) * (1 + .4 * np.sin(2 * np.pi * 7 * T(2.2))); put(x, r, .3, .45); put(x, chord(['A4', 'E5'], brass), .4, .16); s['fire'] = x
    x = z(); [put(x, brass(hz(n), .5 if i < 3 else 1.5, .03), t, .5) for i, (n, t) in enumerate((('G4', .15), ('C5', .33), ('E5', .5), ('G5', .7)))]; put(x, chord(['C5', 'E5'], brass), .7, .3); put(x, twinkle(1.6, 10), .9, .4); s['royal'] = x
    x = z(); put(x, chord(['F4', 'A4', 'C5', 'E5', 'G5', 'C6'], pluck, .11), .1, .8); put(x, chord(['A5', 'F5'], bell, .16), .95, .5); put(x, pad(hz('F4')), .2, .22); s['love'] = x
    x = z(); [put(x, band(noise(.09), 500, 5000) * np.exp(-T(.09) * 55), t, 1.1) for t in (.12, .3, .42)]; put(x, crackle(1.4, 45), .2, .28); put(x, chord(['C5', 'E5', 'G5', 'C6'], bell, .09), .18, .6); put(x, chord(['F5', 'A5', 'C6'], bell, .03), .85, .4); s['party'] = x
    x = z(); put(x, pad(hz('D5')), .1, .3); put(x, pad(hz('A5')), .1, .2); put(x, twinkle(2.4, 16, 'D6', (0, 2, 5, 7, 9, 12)), .15, .7); s['magic'] = x
    x = z(); [put(x, bell(hz(n) * 2, .9), t, .55) for n, t in (('E5', .1), ('B5', .17), ('Gs5', .28), ('E6', .4), ('B5', .62), ('Ds6', .8))]; put(x, band(noise(1.8), 4000, 9000) * np.exp(-2.2 * T(1.8)) * np.minimum(1, T(1.8) / .1), .1, .12); put(x, pad(hz('E5')), .2, .18); s['frost'] = x
    x = z(); g = 'C5 D5 E5 G5 A5 C6 D6 E6 G6 A6'.split(); put(x, chord(g, pluck, .055), .08, .7); put(x, bell(hz('C6')), .75, .4); put(x, pad(hz('C5')), .3, .16); s['harp'] = x
    x = z(); put(x, thump(260, 130, .3), .3, 1.3); put(x, thump(240, 120, .3), .5, .8); put(x, chord(['E4', 'B4', 'E5'], brass), .34, .4); put(x, chord(['B5', 'E6'], bell, .06), .6, .35); s['punch'] = x
    x = z(); put(x, whoosh(.8, 300, 3000, .75), 0, .55); put(x, chord(['G4', 'B4', 'D5', 'G5', 'B5'], bell, .1), .3, .7); put(x, twinkle(1.4, 8, 'G5'), .9, .4); s['shine'] = x
    x = z(); put(x, whoosh(1.0, 350, 4200, .5), 0, 1); put(x, whoosh(.7, 300, 2600, .5), .85, .5); put(x, chord(['A4', 'E5', 'A5'], pluck, .08), .6, .6); s['soar'] = x
    x = z(); t = T(.5); [put(x, np.sin(2 * np.pi * np.cumsum(f * (1 + .9 * T(.16) / .16)) / SR) * np.exp(-T(.16) * 16), a, .9) for f, a in ((300, .42), (420, .62), (360, .86), (520, 1.1))]; put(x, thump(230, 140, .3), .4, .9); put(x, chord(['F5', 'A5', 'C6'], pluck, .1), .7, .6); s['honey'] = x
    x = z(); w = band(noise(2.6), 350, 2400) * (.5 + .5 * np.sin(2 * np.pi * .9 * T(2.6) - 1)) ** 1.6; put(x, w, 0, .9); put(x, chord(['G4', 'D5'], brass), .5, .22); put(x, twinkle(1.4, 6, 'G5'), 1, .3); s['sail'] = x
    return s

ir = noise(.55) * np.exp(-T(.55) * 9) * .06; ir[0] = 1  # a little room
if __name__ == '__main__':
    for name, x in make().items():
        x = fftconvolve(x, ir)[:int(2.8 * SR)]; x = sosfilt(butter(2, 160, 'high', fs=SR, output='sos'), x)
        n = int(.35 * SR); x[-n:] *= np.linspace(1, 0, n) ** 1.5; x[:220] *= np.linspace(0, 1, 220)
        for _ in range(3):  # same loudness for all, peaks rounded off
            rms = np.sqrt(np.mean(np.sort(x ** 2)[-int(len(x) * .4):])); x = np.tanh(x / rms * .11 / .5) * .5
        with tempfile.NamedTemporaryFile(suffix='.wav') as f:
            with wave.open(f.name, 'wb') as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes((np.clip(x, -1, 1) * 32767).astype('<i2').tobytes())
            o = OUT / f'snd_{name}.mp3'; subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', f.name, '-c:a', 'libmp3lame', '-b:a', '64k', str(o)], check=True)
        print(f'{name:6} {o.stat().st_size // 1024} KB  peak {np.abs(x).max():.2f}')
