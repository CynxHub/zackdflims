"""Sound design and final mix for "The Night the Devil Left Footprints".

Everything here is synthesized (no samples): winter wind, a dark drone score, distant church
bells, snow footsteps, a door creak, candle crackle, paper rustle, sub-bass rumbles, risers and
whooshes, and the final distant footstep. Events are placed from the narration's forced-alignment
timestamps (src/timing.json), using the same anchors as the picture edit (src/shots/*.js).

The narration is mixed on top with side-chain ducking, then the whole mix is normalised to about
-14 LUFS (two-pass ffmpeg loudnorm) and written to audio/soundtrack.wav (24-bit master) and public/audio/soundtrack.mp3 (the player's copy;
Chromium decodes it sample-exact, so captions stay locked to the voice).

    python tools/sfx.py            (needs numpy, scipy, soundfile; ffmpeg on PATH)
"""
import json
import os
import subprocess
import sys

import numpy as np
import soundfile as sf
from scipy import signal

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SR = 48000
DUR = 40.0
N = int(SR * DUR)
rng = np.random.default_rng(1855)
T = np.arange(N) / SR

timing = json.load(open(os.path.join(ROOT, 'src', 'timing.json')))
WORDS = timing['words']
LINES = timing['lines']


def at(word, k=0):
    ws = [w for w in WORDS if ''.join(ch for ch in w['w'].lower() if ch.isalnum()) == word]
    return ws[k]['s']


# the same anchors the shots use
FINAL_STEP = min(DUR - 0.9, timing['speechEnd'] + 0.75)
CUT = FINAL_STEP + 0.42
cuts = {
    'cutA': at('disturbing') - 0.02, 's2': LINES[1]['s'] - 0.35, 'map': at('appeared') - 0.06, 'trail': at('forming') - 0.08,
    's3': LINES[2]['s'] - 0.3, 'face': at('was') - 0.05, 'roof': at('rooftops') - 0.16, 'gate': at('behind') - 0.1,
    'wall': at('beyond') - 0.12, 's4': LINES[4]['s'] - 0.37, 'paper': at('wandered') - 0.1, 'spec': at('while') - 0.15,
    's5': LINES[5]['s'] - 0.3, 'snow': at('unusual') - 0.12, 'hoax': at('even') - 0.12, 's6': LINES[6]['s'] - 0.3,
}


# ---------------------------------------------------------------- helpers
def stereo(x, pan=0.0):
    l = np.cos((pan + 1) * np.pi / 4)
    r = np.sin((pan + 1) * np.pi / 4)
    return np.stack([x * l, x * r], axis=1)


def place(bus, clip, t0, gain=1.0):
    """Add a stereo clip into the bus at time t0 (seconds)."""
    i0 = int(t0 * SR)
    if clip.ndim == 1:
        clip = stereo(clip)
    i1 = min(N, i0 + len(clip))
    if i1 <= max(0, i0):
        return
    c0 = max(0, -i0)
    bus[max(0, i0):i1] += clip[c0:c0 + i1 - max(0, i0)] * gain


def env(n, a, d, sustain=0.0, curve=4.0):
    """attack seconds, decay time-constant seconds."""
    tt = np.arange(n) / SR
    e = np.minimum(1.0, tt / max(a, 1e-4)) * np.exp(-np.maximum(0, tt - a) / max(d, 1e-4))
    return e * (1 - sustain) + sustain


def bp(x, lo, hi, order=2):
    sos = signal.butter(order, [lo, hi], btype='band', fs=SR, output='sos')
    return signal.sosfilt(sos, x, axis=0)


def lp(x, f, order=2):
    sos = signal.butter(order, f, btype='low', fs=SR, output='sos')
    return signal.sosfilt(sos, x, axis=0)


def hp(x, f, order=2):
    sos = signal.butter(order, f, btype='high', fs=SR, output='sos')
    return signal.sosfilt(sos, x, axis=0)


def smooth_noise(n, rate, seed):
    """band-limited random curve in [-1, 1] at `rate` Hz."""
    r = np.random.default_rng(seed)
    k = int(n / SR * rate) + 4
    pts = r.uniform(-1, 1, k)
    xs = np.linspace(0, n / SR, k)
    return np.interp(np.arange(n) / SR, xs, pts)


def impulse(seconds, decay, seed, bright=6000):
    """stereo synthetic reverb impulse: decorrelated noise with exponential decay."""
    n = int(seconds * SR)
    r = np.random.default_rng(seed)
    tt = np.arange(n) / SR
    ir = r.standard_normal((n, 2)) * np.exp(-tt / decay)[:, None]
    ir = lp(ir, bright)
    ir[: int(0.012 * SR)] *= np.linspace(0, 1, int(0.012 * SR))[:, None]
    return ir / np.sqrt((ir ** 2).sum(axis=0, keepdims=True))


def reverb(x, ir, wet=0.4):
    if x.ndim == 1:
        x = stereo(x)
    out = np.stack([signal.fftconvolve(x[:, c], ir[:, c])[: len(x)] for c in range(2)], axis=1)
    return x * (1 - wet) + out * wet


def db(v):
    return 10 ** (v / 20)


def ramp(points):
    """piecewise-linear automation curve from [(t, value), ...]."""
    ts, vs = zip(*points)
    return np.interp(T, ts, vs)


IR_OUT = impulse(3.5, 0.9, 7, 5000)      # open air, snow: soft, damped
IR_FAR = impulse(5.0, 1.6, 8, 3000)      # distance
IR_ROOM = impulse(0.8, 0.18, 9, 7000)    # small cottage room

# ---------------------------------------------------------------- sound sources
def wind(n, seed, gust_rate=0.25):
    """howling winter wind: two noise bands whose level and centre move with gusts."""
    r = np.random.default_rng(seed)
    w = r.standard_normal(n)
    g = 0.55 + 0.45 * smooth_noise(n, gust_rate, seed + 1)
    g2 = 0.5 + 0.5 * smooth_noise(n, gust_rate * 2.3, seed + 2)
    low = lp(w, 380, 2) * g
    # moving resonant band ('howl'), filtered in blocks
    out = np.zeros(n)
    blk = 4800
    zi = None
    for i in range(0, n, blk):
        c = 500 + 450 * g2[i]
        sos = signal.butter(2, [c * 0.8, c * 1.25], btype='band', fs=SR, output='sos')
        if zi is None:
            zi = signal.sosfilt_zi(sos) * 0
        seg, zi = signal.sosfilt(sos, w[i:i + blk], zi=zi)
        out[i:i + blk] = seg * (0.6 + 0.8 * g2[i] ** 2)
    hiss = hp(w, 3000) * 0.08 * g
    return low * 0.9 + out * 0.6 + hiss


def bell(freq=196.0, dur=7.0, seed=0):
    """church bell: inharmonic partials (hum, prime, tierce, quint, nominal...) with long decays."""
    n = int(dur * SR)
    tt = np.arange(n) / SR
    partials = [(0.5, 1.0, 4.5), (1.0, 0.8, 3.2), (1.19, 0.55, 2.4), (1.5, 0.35, 2.0), (2.0, 0.6, 1.8),
                (2.5, 0.25, 1.2), (2.67, 0.2, 1.0), (3.01, 0.18, 0.8), (4.07, 0.1, 0.5)]
    x = np.zeros(n)
    r = np.random.default_rng(seed)
    for ratio, amp, dec in partials:
        f = freq * ratio * (1 + r.uniform(-0.002, 0.002))
        beat = 1 + 0.15 * np.sin(2 * np.pi * r.uniform(0.6, 1.8) * tt)
        x += amp * np.sin(2 * np.pi * f * tt + r.uniform(0, 6.28)) * np.exp(-tt / dec) * beat
    strike = bp(r.standard_normal(n), 800, 4000) * np.exp(-tt / 0.02) * 0.3
    x = (x + strike) * np.minimum(1, tt / 0.004)
    return x / np.abs(x).max()


def crunch(dur=0.32, seed=0, weight=1.0):
    """a boot in dry snow: a dense cluster of tiny fractures under a soft thud."""
    n = int(dur * SR)
    r = np.random.default_rng(seed)
    tt = np.arange(n) / SR
    x = np.zeros(n)
    # granular crackle
    k = int(260 * weight)
    pos = (r.beta(1.6, 3.5, k) * n * 0.85).astype(int)
    for p in pos:
        L = r.integers(40, 260)
        g = r.standard_normal(L) * np.exp(-np.arange(L) / (L / 4)) * r.uniform(0.2, 1)
        x[p:p + L] += g[: max(0, min(L, n - p))]
    x = bp(x, 900, 7000) * 0.6 + bp(x, 250, 900) * 0.5
    thud = np.sin(2 * np.pi * 70 * tt) * np.exp(-tt / 0.05) * 0.5 * weight
    squeak = np.sin(2 * np.pi * (1400 + 300 * tt / dur) * tt) * np.exp(-((tt - dur * 0.45) / 0.03) ** 2) * 0.05
    y = x * np.exp(-tt / (dur * 0.5)) + thud + squeak
    return y / np.abs(y).max()


def creak(dur=1.0, seed=0):
    """old door hinge: stick-slip friction, a pitched sawtooth stutter gliding upward."""
    n = int(dur * SR)
    r = np.random.default_rng(seed)
    tt = np.arange(n) / SR
    f = 110 + 90 * np.sin(np.pi * tt / dur) + 25 * smooth_noise(n, 6, seed)
    ph = np.cumsum(f) / SR
    saw = 2 * (ph % 1) - 1
    stutter = (0.5 + 0.5 * np.sign(np.sin(2 * np.pi * (18 + 10 * smooth_noise(n, 3, seed + 1)) * tt))) * 0.7 + 0.3
    x = saw * stutter
    x = bp(x, 300, 2500) + 0.3 * bp(x, 900, 1300, 2)
    e = np.minimum(1, tt / 0.08) * np.minimum(1, (dur - tt) / 0.15)
    y = x * e * (0.6 + 0.4 * smooth_noise(n, 4, seed + 2))
    return y / np.abs(y).max()


def rumble(dur=3.0, seed=0, f=34.0):
    """sub-bass swell with a rough noise body (the 'something is wrong' beat)."""
    n = int(dur * SR)
    tt = np.arange(n) / SR
    r = np.random.default_rng(seed)
    sub = np.sin(2 * np.pi * f * tt + 2 * np.sin(2 * np.pi * 0.7 * tt)) + 0.5 * np.sin(2 * np.pi * f * 1.5 * tt)
    body = lp(r.standard_normal(n), 140, 4) * 3
    e = np.minimum(1, tt / (dur * 0.25)) ** 1.5 * np.exp(-np.maximum(0, tt - dur * 0.25) / (dur * 0.35))
    y = (sub * 0.8 + body * 0.6) * e
    return y / np.abs(y).max()


def boom(seed=0):
    """low impact for the darkest words: a pitched-down drop plus a noise burst."""
    dur = 3.2
    n = int(dur * SR)
    tt = np.arange(n) / SR
    r = np.random.default_rng(seed)
    f = 30 + 55 * np.exp(-tt / 0.12)
    sub = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-tt / 0.9)
    hit = lp(r.standard_normal(n), 1800) * np.exp(-tt / 0.08) * 0.5
    y = sub + hit
    return y / np.abs(y).max()


def riser(dur=1.5, seed=0):
    """reverse-swell of filtered noise into a hit."""
    n = int(dur * SR)
    tt = np.arange(n) / SR
    r = np.random.default_rng(seed)
    w = r.standard_normal(n)
    out = np.zeros(n)
    blk = 2400
    for i in range(0, n, blk):
        c = 300 + 3500 * (i / n) ** 2
        out[i:i + blk] = bp(w[i:i + blk + 600], c * 0.7, c * 1.4)[: len(w[i:i + blk])]
    e = (tt / dur) ** 2.2
    y = out * e
    return y / np.abs(y).max()


def whoosh(dur=0.45, seed=0):
    n = int(dur * SR)
    tt = np.arange(n) / SR
    r = np.random.default_rng(seed)
    w = r.standard_normal(n)
    out = np.zeros(n)
    blk = 1200
    for i in range(0, n, blk):
        k = i / n
        c = 400 + 2400 * np.sin(np.pi * k)
        out[i:i + blk] = bp(w[i:i + blk + 400], c * 0.6, c * 1.6)[: len(w[i:i + blk])]
    e = np.sin(np.pi * tt / dur) ** 2
    y = out * e
    return y / np.abs(y).max()


def crackle(dur, seed=0, density=14):
    """candle and hearth: sparse pops and a soft flutter."""
    n = int(dur * SR)
    r = np.random.default_rng(seed)
    x = np.zeros(n)
    k = int(dur * density)
    for p in r.integers(0, n - 2000, k):
        L = r.integers(30, 400)
        x[p:p + L] += r.standard_normal(L) * np.exp(-np.arange(L) / (L / 5)) * r.uniform(0.1, 1) ** 2
    flutter = lp(r.standard_normal(n), 120) * 0.6
    y = bp(x, 600, 6000) + flutter
    return y / np.abs(y).max()


def rustle(dur=0.8, seed=0):
    n = int(dur * SR)
    tt = np.arange(n) / SR
    r = np.random.default_rng(seed)
    x = bp(r.standard_normal(n), 1500, 7000) * (0.4 + 0.6 * np.abs(smooth_noise(n, 22, seed)))
    crk = np.zeros(n)
    for p in r.integers(0, n - 500, 25):
        crk[p:p + 200] += r.standard_normal(200) * np.exp(-np.arange(200) / 30)
    y = (x + bp(crk, 2000, 8000) * 0.8) * np.sin(np.pi * tt / dur) ** 0.7
    return y / np.abs(y).max()


def tick(seed=0):
    n = int(0.12 * SR)
    tt = np.arange(n) / SR
    y = np.sin(2 * np.pi * 1760 * tt) * np.exp(-tt / 0.015) + np.sin(2 * np.pi * 2640 * tt) * np.exp(-tt / 0.01) * 0.4
    return y / np.abs(y).max()


# ---------------------------------------------------------------- score (drone)
def drone():
    """D minor-ish drone with semitone rubs; slow filter breathing; rising tension over the film."""
    x = np.zeros(N)
    base = [(36.71, 0.9), (36.9, 0.6), (55.0, 0.5), (73.42, 0.45), (77.78, 0.22), (87.31, 0.3), (110.0, 0.18)]
    for i, (f, a) in enumerate(base):
        ph = rng.uniform(0, 6.28)
        vib = 1 + 0.002 * smooth_noise(N, 0.2, 40 + i)
        tone = np.sin(2 * np.pi * np.cumsum(f * vib) / SR + ph)
        tone += 0.35 * np.sin(2 * np.pi * np.cumsum(2 * f * vib) / SR + ph * 2)
        tone += 0.15 * np.sign(np.sin(2 * np.pi * np.cumsum(3 * f * vib) / SR)) * 0.3
        x += a * tone * (0.7 + 0.3 * smooth_noise(N, 0.11, 50 + i))
    x = lp(x, 520, 2)
    # eerie high cluster (D5 against Eb5) that enters with the claims and peaks at the speculation
    hi = np.zeros(N)
    for f, a in [(587.33, 1.0), (622.25, 0.7), (880.0, 0.35), (932.3, 0.25)]:
        hi += a * np.sin(2 * np.pi * f * T + rng.uniform(0, 6)) * (1 + 0.004 * np.sin(2 * np.pi * 5.1 * T))
    hi = lp(hi, 2500) * ramp([(0, 0), (cuts['s3'], 0), (cuts['s3'] + 3, 0.25), (cuts['s4'], 0.35), (cuts['spec'], 0.8),
                              (cuts['s5'], 0.15), (cuts['s6'], 0.25), (37.0, 0.5), (FINAL_STEP - 0.5, 0.0), (DUR, 0)])
    level = ramp([(0, 0.0), (0.6, 0.55), (cuts['s2'], 0.6), (cuts['s3'], 0.7), (cuts['s4'], 0.7), (cuts['spec'], 0.9),
                  (cuts['s5'], 0.65), (cuts['s6'], 0.8), (37.5, 1.0), (FINAL_STEP - 0.55, 0.0), (DUR, 0.0)])
    return x * level * 0.5 + hi * 0.05


def pulse():
    """a slow low heartbeat under the claims and the candlelit room."""
    x = np.zeros(N)
    t = cuts['roof']
    k = 0
    while t < cuts['spec'] - 0.2:
        for dt, a in [(0, 1.0), (0.24, 0.6)]:
            n = int(0.35 * SR)
            tt = np.arange(n) / SR
            beat = np.sin(2 * np.pi * (46 + 20 * np.exp(-tt / 0.03)) * tt) * np.exp(-tt / 0.09)
            place_mono(x, beat * a, t + dt)
        t += 1.05 - min(0.25, k * 0.025)  # quickens
        k += 1
    return x


def place_mono(bus, clip, t0, gain=1.0):
    i0 = int(t0 * SR)
    i1 = min(N, i0 + len(clip))
    if i1 > i0 >= 0:
        bus[i0:i1] += clip[: i1 - i0] * gain


# ---------------------------------------------------------------- build the bed
def build():
    bed = np.zeros((N, 2))
    # wind: outdoors everywhere, muffled through the cottage walls in scene 4
    wl = wind(N, 11)
    wr = wind(N, 12)
    W = np.stack([wl, wr], axis=1)
    W /= np.abs(W).max()
    W_in = lp(W, 300, 2)
    indoor = ramp([(0, 0), (cuts['s4'] - 0.05, 0), (cuts['s4'] + 0.05, 1), (cuts['spec'] - 0.05, 1), (cuts['spec'] + 0.02, 0), (DUR, 0)])[:, None]
    wlev = ramp([(0, 0.0), (0.25, 0.55), (cuts['s2'], 0.5), (cuts['s2'] + 0.3, 0.35), (cuts['map'], 0.3), (cuts['trail'], 0.4),
                 (cuts['s3'], 0.38), (cuts['s4'], 0.4), (cuts['spec'], 0.65), (cuts['s5'], 0.35), (cuts['hoax'], 0.5),
                 (cuts['s6'], 0.6), (37.6, 0.55), (FINAL_STEP - 0.45, 0.12), (DUR, 0.12)])[:, None]
    bed += (W * (1 - indoor) + W_in * indoor * 1.6) * wlev * db(-14)

    # score
    d = drone()
    bed += stereo(d) * db(-10)
    bed += stereo(pulse()) * db(-14)

    # distant church bells over the sleeping village (the tower is at the end of the street)
    b = bell(196.0, 7.5, 1)
    bfar = reverb(lp(b, 2200), IR_FAR, 0.65)
    place(bed, bfar, 0.15, db(-17))
    place(bed, bfar, 2.75, db(-19))
    place(bed, reverb(lp(bell(196.0, 7.5, 2), 2000), IR_FAR, 0.7), 5.35, db(-21))
    # one morning bell, nearer and brighter, as the door opens
    place(bed, reverb(lp(bell(233.1, 7, 3), 3500), IR_FAR, 0.55), cuts['s2'] + 0.05, db(-20))
    # a last, far bell in the empty street at the end
    place(bed, reverb(lp(bell(174.6, 7, 4), 1600), IR_FAR, 0.8), cuts['s6'] + 0.35, db(-23))

    # rumbles and booms on the disturbing beats
    place(bed, stereo(rumble(3.0, 1, 33)), at('disturbing') - 0.6, db(-9))
    place(bed, stereo(boom(2)), at('devil') - 0.02, db(-9))
    place(bed, stereo(rumble(2.6, 3, 31)), at('disturbing', 1) - 0.5, db(-11))
    place(bed, stereo(rumble(2.4, 4, 29)), at('enormous') - 0.4, db(-10))
    place(bed, reverb(riser(1.1, 5), IR_OUT, 0.3), at('devil', 1) - 1.1, db(-18))
    place(bed, stereo(boom(6)), at('devil', 1) - 0.02, db(-9))
    place(bed, stereo(rumble(3.0, 7, 27)), cuts['spec'] - 0.2, db(-9))
    place(bed, reverb(riser(0.9, 8), IR_OUT, 0.3), cuts['spec'] - 0.9, db(-19))
    place(bed, stereo(rumble(3.2, 9, 30)), at('mysterious') - 0.8, db(-10))

    # transitions: soft whooshes on the cuts
    for k, name in enumerate(['cutA', 'map', 'trail', 'face', 'roof', 'gate', 'wall', 'paper', 's5', 'snow', 'hoax']):
        place(bed, stereo(whoosh(0.42, 20 + k), pan=(-0.3 if k % 2 else 0.3)), cuts[name] - 0.21, db(-25))
    # map pins
    for i in range(5):
        place(bed, stereo(tick(i), pan=-0.2 + 0.1 * i), cuts['map'] + 0.12 + i * 0.2, db(-30))

    # door: latch, creak, the farmer's boots on the threshold and into the snow
    latch = bp(rng.standard_normal(int(0.06 * SR)), 1500, 6000) * np.exp(-np.arange(int(0.06 * SR)) / 300)
    place(bed, reverb(latch / np.abs(latch).max(), IR_OUT, 0.2), cuts['s2'] + 0.02, db(-20))
    place(bed, reverb(creak(0.95, 1), IR_OUT, 0.25), cuts['s2'] + 0.06, db(-15))
    for k, dt in enumerate([0.42, 0.78, 1.12]):
        place(bed, reverb(crunch(0.34, 30 + k, 1.0), IR_OUT, 0.15), cuts['s2'] + dt, db(-15 - k))

    # villagers shifting in the snow around the prints
    for k, tt in enumerate([cuts['s3'] + 0.2, cuts['s3'] + 0.75, cuts['s3'] + 1.3, cuts['face'] + 0.4, cuts['face'] + 1.2]):
        place(bed, stereo(reverb(crunch(0.3, 40 + k, 0.7), IR_OUT, 0.2)[:, 0], pan=0.4 * (-1) ** k), tt, db(-22))
    # lantern swing (tiny metal creak) near the prints
    place(bed, reverb(creak(0.5, 9), IR_OUT, 0.3) * 0.5, cuts['s3'] + 0.9, db(-30))
    # gate: chain clink
    for k in range(3):
        cl = bp(rng.standard_normal(int(0.05 * SR)), 2500, 9000) * np.exp(-np.arange(int(0.05 * SR)) / 250)
        place(bed, stereo(cl / np.abs(cl).max(), 0.2), cuts['gate'] + 0.15 + k * 0.11, db(-27 - k * 2))

    # the cottage room: hearth and candles, the old clock-like silence, paper
    room = crackle(cuts['spec'] - cuts['s4'] + 0.2, 50, 10)
    place(bed, reverb(room, IR_ROOM, 0.25), cuts['s4'], db(-27))
    place(bed, reverb(rustle(0.9, 51), IR_ROOM, 0.3), cuts['paper'] - 0.05, db(-20))
    # candle gutter on 'Devil himself': a breathy flutter
    fl = lp(rng.standard_normal(int(1.2 * SR)), 300) * np.sin(np.linspace(0, np.pi, int(1.2 * SR)))
    place(bed, stereo(fl / np.abs(fl).max()), at('devil', 1) - 0.05, db(-22))

    # the speculation shot: everything thins to wind, a low pressure, a far wooden knock
    knock = boom(12)[: int(0.4 * SR)]
    place(bed, reverb(lp(knock, 400), IR_FAR, 0.7), cuts['spec'] + 0.9, db(-22))

    # natural explanations: badger pads, mouse patter, the hoaxer's iron stamp
    for k in range(4):
        place(bed, stereo(crunch(0.18, 60 + k, 0.35), 0.2), cuts['s5'] + 0.1 + k * 0.31, db(-27))
    for k in range(6):
        place(bed, stereo(crunch(0.06, 70 + k, 0.15), -0.1), cuts['snow'] + k * 0.16 + 0.08, db(-33))
    for k in range(4):
        tt = cuts['hoax'] + (k + 0.3) * 0.62
        if tt < cuts['s6'] - 0.1:
            place(bed, reverb(crunch(0.28, 80 + k, 1.2), IR_OUT, 0.2), tt, db(-17))
            clank = bp(rng.standard_normal(int(0.08 * SR)), 900, 3500) * np.exp(-np.arange(int(0.08 * SR)) / 500)
            place(bed, stereo(clank / np.abs(clank).max()), tt, db(-28))

    # the end: near-silence... then one distant, unexplained footstep, then nothing
    step = crunch(0.42, 99, 1.4)
    step = lp(step, 2600)
    step_far = reverb(step, IR_FAR, 0.6)
    place(bed, step_far, FINAL_STEP, db(-12))
    return bed


BED_GAIN = db(-7)  # the narration sits well above everything else


def mix():
    vo, sr = sf.read(os.path.join(ROOT, 'audio', 'narration.wav'))
    assert sr == SR
    vo = vo[:N] if vo.ndim == 1 else vo[:N, 0]
    vo = np.pad(vo, (0, N - len(vo)))
    bed = build()
    # side-chain: duck the bed ~7 dB under the voice (fast attack, slow release)
    envv = np.abs(signal.hilbert(lp(vo, 4000)))
    envv = lp(envv, 8, 1)
    duck = 1 - 0.68 * np.clip(envv / (np.percentile(envv, 95) + 1e-9), 0, 1)
    bed *= duck[:, None] * BED_GAIN
    vo_st = stereo(vo * 1.0)
    out = vo_st * db(0) + bed
    # hard cut to black at CUT (a 15 ms fade only to avoid a click)
    i = int(CUT * SR)
    f = int(0.015 * SR)
    out[i:i + f] *= np.linspace(1, 0, f)[:, None]
    out[i + f:] = 0
    peak = np.abs(out).max()
    out = out / peak * db(-3)
    tmp = os.path.join(ROOT, 'audio', 'mix_premaster.wav')
    sf.write(tmp, out, SR, subtype='PCM_24')
    sf.write(os.path.join(ROOT, 'audio', 'bed.wav'), bed / np.abs(bed).max() * db(-3), SR, subtype='PCM_24')
    return tmp


def master(src):
    # two-pass loudnorm to about -14 LUFS, true peak -1.5 dBTP, linear gain (no pumping)
    p = subprocess.run(['ffmpeg', '-hide_banner', '-i', src, '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json', '-f', 'null', '-'],
                       capture_output=True, text=True)
    js = p.stderr[p.stderr.rindex('{'):p.stderr.rindex('}') + 1]
    m = json.loads(js)
    af = (f"loudnorm=I=-14:TP=-1.5:LRA=11:measured_I={m['input_i']}:measured_TP={m['input_tp']}:measured_LRA={m['input_lra']}"
          f":measured_thresh={m['input_thresh']}:offset={m['target_offset']}:linear=true,aresample=48000")
    wav = os.path.join(ROOT, 'audio', 'soundtrack.wav')
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-i', src, '-af', af, '-t', str(DUR), '-c:a', 'pcm_s24le', wav], check=True)
    os.makedirs(os.path.join(ROOT, 'public', 'audio'), exist_ok=True)
    mp3 = os.path.join(ROOT, 'public', 'audio', 'soundtrack.mp3')
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-i', wav, '-c:a', 'libmp3lame', '-b:a', '320k', mp3], check=True)
    return wav, mp3


if __name__ == '__main__':
    pre = mix()
    wav, mp3 = master(pre)
    print('wrote', wav, mp3)
    print('cuts', {k: round(v, 2) for k, v in cuts.items()}, 'final step', round(FINAL_STEP, 2), 'cut', round(CUT, 2))
