# Build the three race-audio layers from the single user recording (no other sound, no music).
import json, math, os, subprocess as sp
import numpy as np

SR = 44100
SRC = "/workspace/uploads/car_racing_sound[1].mp3"
OUT = "/workspace/app/mobile/assets/music"
os.makedirs(OUT, exist_ok=True)

raw = sp.run(["ffmpeg", "-v", "error", "-i", SRC, "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"],
             capture_output=True, check=True).stdout
x = np.frombuffer(raw, dtype="<f4").astype(np.float64)
DUR = len(x) / SR

def seg(t0, t1):
    return x[int(t0 * SR):int(t1 * SR)].copy()

def biquad(y, fc, q=0.707):
    w0 = 2 * math.pi * fc / SR
    a = math.sin(w0) / (2 * q); c = math.cos(w0)
    b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0
    a0 = 1 + a; a1 = -2 * c; a2 = 1 - a
    b0, b1, b2, a1, a2 = b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0
    out = np.empty_like(y); x1 = x2 = y1 = y2 = 0.0
    for i in range(len(y)):
        v = b0 * y[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
        x2, x1 = x1, y[i]; y2, y1 = y1, v; out[i] = v
    return out

def resample_pitch(y, semitones):
    """Lower the pitch by reading the signal slower (linear interpolation)."""
    r = 2 ** (semitones / 12.0)
    n = int(len(y) / r)
    idx = np.arange(n) * r
    i0 = np.floor(idx).astype(np.int64); fr = idx - i0
    i1 = np.minimum(i0 + 1, len(y) - 1)
    return y[i0] * (1 - fr) + y[i1] * fr

def dc_remove(y):
    return y - np.mean(y)

def shape(y, xfade=0.6, drive=1.15):
    """Smooth level, gentle saturation, and a click-free seamless loop."""
    y = dc_remove(y)
    # moving-average level control keeps the engine bed even, without killing the character
    w = int(SR * 0.25); k = np.ones(w) / w
    env = np.sqrt(np.convolve(y * y, k, mode="same")) + 1e-6
    y = y / env
    y = np.tanh(y * drive * 0.5) / np.tanh(drive * 0.5)
    y = y / (np.abs(y).max() + 1e-9) * 0.92
    f = int(SR * xfade)
    n = len(y) - f
    loop = y[:n].copy()
    fi = np.linspace(0, 1, f) ** 0.5          # equal-power crossfade
    fo = np.linspace(1, 0, f) ** 0.5
    loop[:f] = loop[:f] * fi + y[n:] * fo
    return loop / (np.abs(loop).max() + 1e-9) * 0.92

def write_wav(path, y):
    a = np.clip(y, -1, 1)
    pcm = (a * 32767).astype("<i2").tobytes()
    sp.run(["ffmpeg", "-y", "-v", "error", "-f", "s16le", "-ar", str(SR), "-ac", "1", "-i", "-", path],
           input=pcm, check=True)

def dominant(y, lo=40, hi=900):
    s = np.abs(np.fft.rfft(y[:SR * 4] * np.hanning(len(y[:SR * 4]))))
    f = np.fft.rfftfreq(len(y[:SR * 4]), 1 / SR)
    m = (f > lo) & (f < hi)
    return float(f[m][s[m].argmax()])

def loop_residual(y):
    """How big the step is at the loop point, relative to the signal level."""
    return float(abs(y[0] - y[-1]) / (np.abs(y).max() + 1e-9))

# 1) cruise: steady part, pitch down 4 semitones, softened top end — a relaxed engine hum
cruise = shape(resample_pitch(biquad(seg(16.0, 20.0), 1600), -4), xfade=0.7, drive=0.9)
# 2) high: steady flat-out part, only mildly softened — the revved engine
high = shape(biquad(seg(14.0, 18.0), 3200), xfade=0.6, drive=1.2)
# 3) rev: the rev-up burst at the very start, used once per gas tap
rev_src = biquad(seg(0.0, 0.85), 4500)
e = np.ones_like(rev_src)
a = int(SR * 0.015); e[:a] = np.linspace(0, 1, a) ** 0.7
b = int(SR * 0.14); e[-b:] = np.linspace(1, 0, b) ** 0.8
rev = rev_src * e
rev = rev / (np.abs(rev).max() + 1e-9) * 0.95

names = {"engine_cruise_loop": cruise, "engine_high_loop": high, "engine_rev_oneshot": rev}
report = {}
for name, y in names.items():
    wav = f"/tmp/{name}.wav"
    write_wav(wav, y)
    mp3 = f"{OUT}/{name}.mp3"
    sp.run(["ffmpeg", "-y", "-v", "error", "-i", wav, "-ar", str(SR), "-ac", "1", "-b:a", "160k", mp3], check=True)
    os.remove(wav)
    rep = sp.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", mp3],
                 capture_output=True, text=True).stdout.strip()
    report[name] = {
        "seconds": round(float(rep), 3),
        "pitch_hz": round(dominant(y), 1) if name != "engine_rev_oneshot" else None,
        "loop_step": round(loop_residual(y), 4) if name != "engine_rev_oneshot" else None,
        "peak_dbfs": round(float(20 * np.log10(np.abs(y).max() + 1e-9)), 1),
        "kb": round(os.path.getsize(mp3) / 1024, 1),
    }
# 4) numeric check of the on-screen position mapping (client formula)
BASE, MAX_OFF = 10.0, 0.30
checks = []
for dur in (60, 300):
    ref = BASE * dur; scale = max(60.0, 0.3 * ref)
    for diff in (0, 5, 20, 80, 300, 1200):
        lead = math.tanh(diff / scale)
        checks.append({"dur_s": dur, "scale_m": round(scale, 1), "diff_m": diff,
                       "offset": round(MAX_OFF * lead, 3),
                       "carA_frac": round(0.5 - MAX_OFF * lead, 3), "carB_frac": round(0.5 + MAX_OFF * lead, 3)})
print(json.dumps({"source_seconds": round(DUR, 2), "layers": report, "position_map": checks}, indent=1))
