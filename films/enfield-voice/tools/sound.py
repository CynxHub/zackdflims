"""Sound design and final mix, all synthesised (no sample libraries).

Reads the narration (audio/narration.raw.wav + narration.words.json) and the edit's event times (audio/cues.json,
written by `node tools/render.mjs cues`), and writes:
  audio/narration.wav  processed voice, 48 kHz stereo
  audio/bed.wav        music + effects without the voice (the player re-mixes it under an imported voice)
  audio/mix.wav        the final mix;  audio/mix.m4a  the same in AAC for the player
Levels: voice about -16 LUFS-ish (RMS around -19 dBFS while speaking), music and ambience 18-28 dB under it,
ducked further while the narrator talks; peaks limited to -1 dBFS.
"""
import json
import subprocess
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy import signal

ROOT = Path(__file__).resolve().parent.parent
A = ROOT / 'audio'
SR = 48000
rng = np.random.default_rng(1977)

words = json.loads((A / 'narration.words.json').read_text())
cues = json.loads((A / 'cues.json').read_text())
DUR = cues['duration']
N = int(DUR * SR)
cuts = cues['cuts']


def T(sec):
    return int(round(sec * SR))


def db(x):
    return 10 ** (x / 20)


def at(w, n=1):
    k = 0
    for x in words['words']:
        if x['w'].lower().strip('.,;:!?') == w and (k := k + 1) == n:
            return x['s']
    raise KeyError(w)


# ---------------- building blocks ----------------
def sos_bp(lo, hi, order=2):
    return signal.butter(order, [lo, hi], 'bandpass', fs=SR, output='sos')


def lp(x, f, order=2):
    return signal.sosfilt(signal.butter(order, f, 'lowpass', fs=SR, output='sos'), x)


def hp(x, f, order=2):
    return signal.sosfilt(signal.butter(order, f, 'highpass', fs=SR, output='sos'), x)


def bp(x, lo, hi, order=2):
    return signal.sosfilt(sos_bp(lo, hi, order), x)


def peq(x, f, gain_db, q=1.0):
    """RBJ peaking EQ"""
    A_ = 10 ** (gain_db / 40)
    w = 2 * np.pi * f / SR
    al = np.sin(w) / (2 * q)
    b = [1 + al * A_, -2 * np.cos(w), 1 - al * A_]
    a = [1 + al / A_, -2 * np.cos(w), 1 - al / A_]
    return signal.lfilter(b, a, x)


def shelf_low(x, f, gain_db):
    A_ = 10 ** (gain_db / 40)
    w = 2 * np.pi * f / SR
    al = np.sin(w) / 2 * np.sqrt(2)
    c = np.cos(w)
    b = [A_ * ((A_ + 1) - (A_ - 1) * c + 2 * np.sqrt(A_) * al), 2 * A_ * ((A_ - 1) - (A_ + 1) * c), A_ * ((A_ + 1) - (A_ - 1) * c - 2 * np.sqrt(A_) * al)]
    a = [(A_ + 1) + (A_ - 1) * c + 2 * np.sqrt(A_) * al, -2 * ((A_ - 1) + (A_ + 1) * c), (A_ + 1) + (A_ - 1) * c - 2 * np.sqrt(A_) * al]
    return signal.lfilter(b, a, x)


def noise(n, color='white'):
    w = rng.standard_normal(n)
    if color == 'pink':
        f = np.fft.rfftfreq(n, 1 / SR)
        s = np.fft.rfft(w)
        s[1:] /= np.sqrt(f[1:])
        s[0] = 0
        w = np.fft.irfft(s, n)
    elif color == 'brown':
        w = np.cumsum(w)
        w = hp(w, 20)
    return w / (np.std(w) + 1e-12)


def adsr(n, a, d, sustain=0.0, curve=4.0):
    """attack (s), then exponential decay of length d (s) towards sustain"""
    t = np.arange(n) / SR
    e = np.where(t < a, t / max(a, 1e-6), sustain + (1 - sustain) * np.exp(-(t - a) * curve / max(d, 1e-6)))
    return e


def slow_lfo(n, rate, seed=0):
    """smooth random modulation 0..1"""
    k = max(4, int(n / SR * rate) + 4)
    r = np.random.default_rng(seed).random(k)
    x = np.linspace(0, k - 3, n)
    i = np.floor(x).astype(int)
    f = x - i
    f = f * f * (3 - 2 * f)
    return r[i] * (1 - f) + r[i + 1] * f


def stereo(x, pan=0.0, width=0.0):
    """pan -1..1; width adds a short decorrelating delay on one side"""
    l, r = np.cos((pan + 1) * np.pi / 4), np.sin((pan + 1) * np.pi / 4)
    if width > 0:
        d = int(width * SR / 1000)
        y = np.concatenate([np.zeros(d), x[:-d] if d else x])
        return np.stack([x * l * np.sqrt(2), y * r * np.sqrt(2)], 1)
    return np.stack([x * l * np.sqrt(2), x * r * np.sqrt(2)], 1)


def make_ir(seconds, damp=6000, pre=0.012, seed=3, early=True):
    n = int(seconds * SR)
    g = np.random.default_rng(seed)
    t = np.arange(n) / SR
    ir = np.zeros((n, 2))
    for ch in range(2):
        tail = g.standard_normal(n) * np.exp(-t * 6.9 / seconds)
        tail = lp(tail, damp)
        ir[:, ch] = tail
    p = int(pre * SR)
    ir = np.concatenate([np.zeros((p, 2)), ir])
    if early:
        for k in range(6):
            d = int(g.uniform(0.004, 0.035) * SR)
            ir[d, k % 2] += g.uniform(0.3, 0.7)
    return ir / np.sqrt(np.sum(ir ** 2) / 2)


IR_ROOM = make_ir(0.55, 5000, 0.004, 5)
IR_HALL = make_ir(1.6, 4000, 0.02, 7)
IR_STREET = make_ir(2.4, 2500, 0.05, 9)


def verb(x, ir, wet):
    if x.ndim == 1:
        x = stereo(x)
    y = np.stack([signal.fftconvolve(x[:, c], ir[:, c])[: len(x)] for c in range(2)], 1)
    return x * (1 - wet) + y * wet


class Track:
    def __init__(self):
        self.buf = np.zeros((N, 2))

    def add(self, x, t0, gain_db=0.0, pan=0.0):
        if x.ndim == 1:
            x = stereo(x, pan)
        i = T(t0)
        if i >= N:
            return
        j = min(N, i + len(x))
        if i < 0:
            x = x[-i:]
            j = min(N, len(x))
            i = 0
        self.buf[i:j] += x[: j - i] * db(gain_db)


# ---------------- sound effects ----------------
def knock(kind='wood', dist=0.0, seed=0):
    """a knuckle knock on a door or a wall: click + modal resonances + body thump; dist 0 near .. 1 far"""
    g = np.random.default_rng(seed)
    n = int(0.6 * SR)
    t = np.arange(n) / SR
    modes = [(95, 0.09, 1.0), (150, 0.07, 0.7), (232, 0.05, 0.55), (390, 0.035, 0.4), (610, 0.022, 0.25), (980, 0.012, 0.15)]
    if kind == 'wall':
        modes = [(70, 0.12, 1.0), (118, 0.08, 0.6), (190, 0.05, 0.4), (330, 0.03, 0.25), (520, 0.018, 0.12)]
    x = np.zeros(n)
    for f, d, a in modes:
        f *= g.uniform(0.96, 1.04)
        x += a * np.sin(2 * np.pi * f * t + g.uniform(0, 6)) * np.exp(-t / d)
    click = noise(n) * np.exp(-t / 0.003)
    x += bp(click, 800, 5000) * 0.5
    x += np.sin(2 * np.pi * 52 * t) * np.exp(-t / 0.06) * 0.8
    x = np.tanh(x * 0.8)
    if dist > 0:
        x = lp(x, 4000 - 3000 * dist)
    return x / np.max(np.abs(x))


def creak(dur=0.8, f0=420, seed=0):
    """a floorboard creak: stick-slip impulses through wooden resonances, the rate sweeping"""
    g = np.random.default_rng(seed)
    n = int(dur * SR)
    x = np.zeros(n)
    t = 0.0
    while t < dur:
        u = t / dur
        rate = 35 + 70 * np.sin(np.pi * u) + g.normal(0, 6)
        i = int(t * SR)
        if i < n:
            x[i] += g.uniform(0.5, 1.0) * np.sin(np.pi * u) ** 0.5
        t += 1 / max(rate, 10)
    y = np.zeros(n)
    for f, q, a in [(f0, 18, 1.0), (f0 * 1.63, 14, 0.6), (f0 * 2.4, 10, 0.35), (f0 * 0.55, 12, 0.5)]:
        b, a_ = signal.iirpeak(f, q, fs=SR)
        y += signal.lfilter(b, a_, x) * a
    return y / (np.max(np.abs(y)) + 1e-9)


def scrape(dur, seed=0, heavy=1.0):
    """furniture dragged over carpet and floorboards: grainy low noise with stick-slip jerks"""
    g = np.random.default_rng(seed)
    n = int(dur * SR)
    base = bp(noise(n, 'pink'), 90, 900)
    jerk = slow_lfo(n, 22, seed) ** 2
    grain = np.clip(bp(noise(n), 30, 120), 0, None)
    x = base * (0.35 + jerk) + bp(noise(n), 1200, 3500) * 0.08 * jerk
    x += creak(dur, 300 + 80 * heavy, seed + 3) * 0.35
    x += lp(grain, 200) * 0.6 * heavy
    env = np.minimum(1, np.arange(n) / (0.03 * SR)) * np.minimum(1, (n - np.arange(n)) / (0.08 * SR))
    return x * env / (np.max(np.abs(x)) + 1e-9)


def boom(dur=2.4, f0=78, f1=32):
    """cinematic low hit: falling sine, saturated, with a transient"""
    n = int(dur * SR)
    t = np.arange(n) / SR
    f = f1 + (f0 - f1) * np.exp(-t * 3.2)
    ph = 2 * np.pi * np.cumsum(f) / SR
    x = np.sin(ph) * np.exp(-t * 1.6)
    x = np.tanh(x * 2.2) * 0.8
    x += lp(noise(n), 900) * np.exp(-t * 18) * 0.5
    return x / np.max(np.abs(x))


def riser(dur, f_lo=300, f_hi=4000, seed=0):
    """a breath-like noise swell rising in pitch (the ghost)"""
    n = int(dur * SR)
    x = noise(n, 'pink')
    out = np.zeros(n)
    seg = 2048
    for i in range(0, n, seg):
        u = i / n
        fc = f_lo * (f_hi / f_lo) ** u
        out[i:i + seg] = bp(x[max(0, i - 4096):i + seg], fc * 0.8, min(fc * 1.25, SR / 2 - 100))[-len(x[i:i + seg]):]
    env = (np.arange(n) / n) ** 2
    return out * env / (np.max(np.abs(out)) + 1e-9)


def click(seed=0, bright=1.0):
    n = int(0.08 * SR)
    t = np.arange(n) / SR
    x = bp(noise(n), 1500, 7000) * np.exp(-t / 0.002) * bright + np.sin(2 * np.pi * 180 * t) * np.exp(-t / 0.01) * 0.4
    return x / np.max(np.abs(x))


def clunk():
    """a tape recorder key going down"""
    n = int(0.25 * SR)
    t = np.arange(n) / SR
    x = np.zeros(n)
    x[: int(0.08 * SR)] += click(2, 0.6)
    x += np.sin(2 * np.pi * 120 * t) * np.exp(-t / 0.03) * 0.7 + np.sin(2 * np.pi * 260 * t) * np.exp(-t / 0.02) * 0.3
    return x / np.max(np.abs(x))


def tape_bed(dur, fast=1.0, seed=0):
    """tape hiss, motor hum and wow of a running recorder"""
    n = int(dur * SR)
    t = np.arange(n) / SR
    hiss = hp(noise(n), 3500) * 0.5
    motor = (np.sin(2 * np.pi * 50 * fast * t) * 0.5 + np.sin(2 * np.pi * 100 * fast * t) * 0.3 + np.sin(2 * np.pi * 150 * fast * t) * 0.15)
    whirr = bp(noise(n), 400 * fast, 1200 * fast) * 0.25 * (fast > 1.5)
    return hiss + motor * 0.12 + whirr


def mains_hum(dur):
    n = int(dur * SR)
    t = np.arange(n) / SR
    return sum(np.sin(2 * np.pi * 50 * k * t + k) * a for k, a in [(1, 1.0), (2, 0.5), (3, 0.35), (5, 0.12), (7, 0.06)])


def breath(dur=0.45, seed=0):
    """a soft inhalation for the narrator's pauses"""
    n = int(dur * SR)
    u = np.arange(n) / n
    env = np.sin(np.pi * u) ** 1.5 * (0.6 + 0.4 * u)
    x = bp(noise(n, 'pink'), 500, 2600) + bp(noise(n), 2500, 6000) * 0.3
    return x * env / (np.max(np.abs(x * env)) + 1e-9)


def ticks(dur, rate, seed=0):
    n = int(dur * SR)
    x = np.zeros(n)
    k = 0
    while (i := int(k / rate * SR)) < n:
        c = click(seed + k, 0.5)
        x[i:i + len(c)] += c[: n - i] * (0.7 if k % 2 else 1.0)
        k += 1
    return lp(x, 5000)


# ---------------- music: a slow, dissonant drone that tightens scene by scene ----------------
def music():
    t = np.arange(N) / SR
    s3, s4, s5 = cuts['s3a'], cuts['s4a'], cuts['s5a']
    # intensity: low under scene 1, rising through 2-3, pulled away at the voice's claim, building to the end
    inten = np.interp(t, [0, 3, cuts['s2a'], s3, s3 + 0.1, cuts['s3c'], s4, s4 + 0.2, cuts['s4b'], cuts['s4c'], s5, cuts['s5b'], cuts['s5c'], cues['lightsOff'], cues['lightsOff'] + 0.3, DUR],
                      [0.25, 0.3, 0.45, 0.55, 0.8, 0.9, 0.9, 0.12, 0.2, 0.55, 0.6, 0.75, 0.95, 0.4, 0.0, 0.0])
    drone = np.zeros(N)
    for f, a, ph in [(41.2, 1.0, 0), (55.0, 0.8, 1), (58.27, 0.35, 2), (82.4, 0.4, 3), (110.0, 0.15, 4)]:
        lfo = 0.6 + 0.4 * slow_lfo(N, 0.3, int(f))
        drone += a * np.sin(2 * np.pi * f * t + 0.3 * np.sin(2 * np.pi * 0.07 * t + ph)) * lfo
    drone = np.tanh(drone * 0.6)
    air = lp(noise(N, 'brown'), 300) * (0.5 + 0.5 * slow_lfo(N, 0.2, 5)) * 0.6
    # a high, glassy cluster (minor seconds) that enters as the tension rises
    hi = np.zeros(N)
    for f, a in [(622.25, 0.5), (659.26, 0.45), (932.33, 0.25), (987.77, 0.2)]:
        vib = 1 + 0.003 * np.sin(2 * np.pi * (4.5 + a) * t)
        hi += a * np.sin(2 * np.pi * f * np.cumsum(vib) / SR) * (0.5 + 0.5 * slow_lfo(N, 0.5, int(f)))
    hi_env = np.clip((inten - 0.5) * 2, 0, 1) ** 1.5
    # a slow, heartbeat-like low throb under scene 3
    pulse = np.zeros(N)
    k = s3
    while k < s4:
        for off, f0, f1, a in [(0.0, 60, 40, 0.6), (0.28, 55, 38, 0.35)]:
            b = boom(0.6, f0, f1)
            i = T(k + off)
            m = max(0, min(len(b), N - i))
            pulse[i:i + m] += b[:m] * a
        k += 0.8
    m = stereo(drone * 0.5 + air * 0.5, 0, 9) * inten[:, None]
    m += stereo(hi * 0.05, 0, 13) * hi_env[:, None]
    m += stereo(lp(pulse, 150) * 0.35, 0)
    return verb(m, IR_HALL, 0.3)


# ---------------- assemble ----------------
def build():
    fx = Track()       # effects
    amb = Track()      # room tones and ambience
    # ambience per shot, crossfaded over 60 ms
    for sh in cues['shots']:
        s, e, kind = sh['s'], min(sh['e'], DUR), sh['set']
        if e <= s or kind == 'black':
            continue
        dur = e - s + 0.12
        n = int(dur * SR)
        if kind == 'exterior':
            wind = bp(noise(n, 'pink'), 150, 900) * (0.4 + 0.6 * slow_lfo(n, 0.4, 2)) + lp(noise(n, 'brown'), 120) * 0.6
            x = stereo(wind, 0, 15) * db(-38)
        else:
            tone = lp(noise(n, 'pink'), 600) * 0.5 + mains_hum(dur) * (0.05 if kind in ('bedroom', 'living', 'desk') else 0.02)
            x = stereo(tone, 0, 7) * db(-40)
        fade = np.minimum(1, np.minimum(np.arange(n), n - np.arange(n)) / (0.06 * SR))
        amb.add(x * fade[:, None], s - 0.06)

    # scene 1: distant knocking interrupts the silence
    for i, k in enumerate([1.15, 1.45, 1.75, 4.45, 4.72]):
        fx.add(verb(knock('wood', 0.75, i), IR_STREET, 0.5), k, -19 - (i > 2) * 2, 0.2)
    fx.add(verb(creak(1.0, 380, 4) * 0.6, IR_STREET, 0.5), 6.2, -30, 0.3)

    # scene 2: the chest of drawers, creaking boards on the landing, knocks in the wall, the chair
    sl = cues['slides']
    for k, (a, b) in enumerate([sl['chest1'], sl['chest2']]):
        fx.add(verb(scrape(b - a + 0.1, 10 + k, 1.2), IR_ROOM, 0.25), a, -19, 0.25)
    fx.add(verb(knock('wood', 0.1, 21), IR_ROOM, 0.2), sl['chest2'][1] + 0.02, -18, 0.25)  # it bumps to a stop
    for i, k in enumerate(np.arange(cuts['s2b'] + 0.1, cuts['s2c'], 0.62)):
        fx.add(verb(creak(0.55, 360 + 60 * (i % 3), 30 + i) * 0.7, IR_ROOM, 0.3), k, -27, -0.1)
    for i, k in enumerate(cues['kWall']):
        for j in range(3):
            fx.add(verb(knock('wall', 0.05, 40 + i * 3 + j), IR_ROOM, 0.3), k + j * 0.17, -16 - j * 1.5, -0.35)
    a, b = sl['chair']
    fx.add(verb(scrape(b - a + 0.05, 50, 0.6), IR_ROOM, 0.3), a, -21, -0.2)

    # scene 3: the hit on "But", the recorder starting, tape running, the deep voice moment
    fx.add(verb(boom(2.6), IR_HALL, 0.25), at('but') - 0.02, -18)
    fx.add(verb(clunk(), IR_ROOM, 0.2), cuts['s3a'] + 0.25, -20, 0.2)
    span = cuts['s4a'] - cuts['s3a'] - 0.3
    tb = tape_bed(span, 1.0)
    tb *= np.minimum(1, np.arange(len(tb)) / (0.2 * SR))
    fx.add(stereo(tb, 0.15) * db(-34), cuts['s3a'] + 0.3)
    fx.add(verb(boom(3.0, 60, 26), IR_HALL, 0.35), at('deep') - 0.04, -17)
    n = int(1.6 * SR)
    rasp = bp(noise(n), 200, 1800) * adsr(n, 0.15, 1.4, 0, 3) * (0.5 + 0.5 * np.sign(np.sin(2 * np.pi * 31 * np.arange(n) / SR)))
    fx.add(verb(lp(rasp, 2500), IR_ROOM, 0.3), at('deep') + 0.05, -32)   # tape distortion texture, not a voice

    # scene 4: near silence at the claim, then a shimmer as the figure appears and fades
    fx.add(verb(riser(1.4, 400, 5000, 3), IR_HALL, 0.6), at('previously') - 0.9, -26)
    n = int(2.2 * SR)
    tt = np.arange(n) / SR
    shimmer = sum(np.sin(2 * np.pi * f * tt) * a for f, a in [(1318.5, 0.5), (1396.9, 0.4), (1975.5, 0.2)]) * adsr(n, 0.4, 1.8, 0, 2.5) * (0.6 + 0.4 * np.sin(2 * np.pi * 6 * tt))
    fx.add(verb(shimmer, IR_HALL, 0.7), at('previously') + 0.3, -34, 0.3)
    fx.add(verb(boom(2.0, 70, 30), IR_HALL, 0.3), at('lived') - 0.03, -21)
    # hours of tape: fast reels and a racing clock
    span = cuts['s5a'] - cuts['s4c']
    fx.add(stereo(tape_bed(span, 2.2, 3) * adsr(int(span * SR), 0.15, span, 0.9, 0.5), -0.1) * db(-32), cuts['s4c'])
    fx.add(verb(ticks(span, 9.0, 60), IR_ROOM, 0.2), cuts['s4c'] + 0.05, -31, 0.35)
    fx.add(verb(clunk(), IR_ROOM, 0.2), cuts['s4c'] + 0.1, -21)

    # scene 5: playback hiss at the desk, a low hit on "faked", the lamp clicks off, the house goes dark, three knocks
    span = cuts['s5c'] - cuts['s5a'] + 0.8
    fx.add(stereo(tape_bed(span, 1.0, 5), 0.2) * db(-35), cuts['s5a'])
    fx.add(verb(boom(2.0, 66, 30), IR_HALL, 0.3), at('faked') - 0.03, -21)
    fx.add(verb(click(7, 1.0), IR_ROOM, 0.2), cuts['s5c'] + 0.35, -18, -0.2)
    fx.add(verb(click(8, 0.6), IR_STREET, 0.4), cues['lightsOff'] - 0.02, -26, 0.15)
    for i, k in enumerate(cues['knocks']):
        fx.add(verb(knock('wood', 0.25, 90 + i), IR_HALL, 0.35), k, -12 - i * 0.5, 0.0)
    return fx, amb


def process_voice():
    v, sr = sf.read(A / 'narration.raw.wav')
    if v.ndim > 1:
        v = v.mean(1)
    v = signal.resample_poly(v, SR, sr)
    v = hp(v, 70, 4)
    v = shelf_low(v, 160, 2.5)          # warmth
    v = peq(v, 2800, 2.0, 0.9)          # presence
    v = peq(v, 7200, -3.0, 2.0)         # tame sibilance
    # gentle compression (RMS, 3:1 above -24 dB)
    env = np.sqrt(signal.sosfilt(signal.butter(1, 12, 'lowpass', fs=SR, output='sos'), v ** 2) + 1e-12)
    lvl = 20 * np.log10(env)
    gr = np.where(lvl > -24, (lvl + 24) * (1 - 1 / 3), 0)
    v = v * db(-gr)
    out = np.zeros(N)
    out[: min(N, len(v))] = v[:N]
    # quiet breaths in the pauses before the sentences that raise the tension
    for k, sid in enumerate(['s3', 's4', 's6', 's7']):
        s = next(x['s'] for x in words['sentences'] if x['id'] == sid)
        b = breath(0.42, 11 + k)
        i = T(s - 0.5)
        out[i:i + len(b)] += b * db(-34)
    # level: RMS of the speech to about -19 dBFS
    speech = np.abs(out) > db(-45)
    out *= db(-19) / np.sqrt(np.mean(out[speech] ** 2))
    return verb(out, IR_ROOM, 0.07), out


def limiter(x, ceiling=-1.0):
    """look-ahead peak limiter: the gain each peak needs is held for 5 ms either side, then smoothed"""
    from scipy.ndimage import minimum_filter1d, uniform_filter1d
    c = db(ceiling)
    peak = np.max(np.abs(x), 1)
    need = np.minimum(1, c / np.maximum(peak, 1e-9))
    win = int(0.005 * SR)
    g = uniform_filter1d(minimum_filter1d(need, 2 * win + 1), win)
    return np.clip(x * g[:, None], -c, c)


def main():
    voice, mono = process_voice()
    fx, amb = build()
    mus = music()
    t = np.arange(N) / SR
    # duck the music and ambience while the narrator speaks
    env = np.sqrt(signal.sosfilt(signal.butter(1, 6, 'lowpass', fs=SR, output='sos'), mono ** 2) + 1e-12)
    duck = 1 - 0.6 * np.clip((20 * np.log10(env) + 40) / 15, 0, 1)
    duck = signal.sosfilt(signal.butter(1, 3, 'lowpass', fs=SR, output='sos'), duck)[:, None]
    # after the lights go out the music and room tone fall away; only the three knocks remain, then silence
    hush = np.interp(t, [cues['lightsOff'] - 0.1, cues['lightsOff'] + 0.35], [1, 0.08])[:, None]
    tail = np.where(t < cues['blackAt'] + 0.35, 1.0, np.exp(-np.maximum(0, t - cues['blackAt'] - 0.35) * 20))[:, None]
    music_bus = mus * db(-26)
    bed = ((music_bus * duck + amb.buf * (0.6 + 0.4 * duck)) * hush + fx.buf) * tail
    # the bed without ducking, for the player to re-mix under an imported voice
    bed_free = ((music_bus + amb.buf) * hush + fx.buf) * tail
    mix = limiter(voice * tail + bed, -1.0)
    sf.write(A / 'mix.wav', mix, SR, subtype='PCM_16')
    sf.write(A / 'narration.wav', limiter(voice, -1.0), SR, subtype='PCM_16')
    sf.write(A / 'bed.wav', limiter(bed_free, -1.0), SR, subtype='PCM_16')
    for src, dst, rate in [('mix.wav', 'mix.m4a', '192k'), ('bed.wav', 'bed.m4a', '160k')]:
        subprocess.run(['ffmpeg', '-y', '-v', 'error', '-i', str(A / src), '-c:a', 'aac', '-b:a', rate, str(A / dst)], check=True)
    sp = np.abs(mono) > db(-45)
    r = lambda x: 20 * np.log10(np.sqrt(np.mean(x ** 2)) + 1e-12)
    print(f'voice RMS while speaking {r(mono[sp]):.1f} dBFS | bed RMS {r(bed):.1f} dBFS | '
          f'bed RMS while speaking {r(bed[sp]):.1f} dBFS | mix peak {20 * np.log10(np.max(np.abs(mix))):.1f} dBFS')
    print('wrote audio/mix.wav, mix.m4a, narration.wav, bed.wav, bed.m4a')


if __name__ == '__main__':
    main()
