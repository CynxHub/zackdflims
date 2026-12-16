"""Sound design and final mix, generated in code (numpy/scipy) plus the real NOAA recordings.

    python3 tools/mix.py        ->  audio/mix.wav (48 kHz stereo) and web/media/mix.mp3 (loudness -14 LUFS, -1.5 dBTP)

Layers: night-surface wash and plunge; deep underwater ambience; distant rumbles; a procedural dark score (drone,
string-like pad, sub pulse, riser), ducked under the narration; designed hits on the reveals; whooshes on cuts;
NOAA recordings: the Bloop (sped up 16x, played alone with the music pulled down first), a blue whale call (10x)
and an iceberg breaking up (3x). Everything stops dead at the cut to black.
"""
import json, os, subprocess
import numpy as np
import soundfile as sf
from scipy.signal import butter, sosfilt, resample_poly

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SR = 48000
R = np.random.default_rng(1997)


def db(x): return 10 ** (x / 20)
def lp(x, f, o=4): return sosfilt(butter(o, f, 'low', fs=SR, output='sos'), x, axis=0)
def hp(x, f, o=4): return sosfilt(butter(o, f, 'high', fs=SR, output='sos'), x, axis=0)
def bp(x, f0, f1, o=2): return sosfilt(butter(o, [f0, f1], 'band', fs=SR, output='sos'), x, axis=0)


def noise(n, color='white'):
    w = R.standard_normal(n)
    if color == 'brown':
        b = np.cumsum(w); b -= lp(b, 0.5, 1) if n > SR else b.mean(); return b / (np.abs(b).max() + 1e-9)
    if color == 'pink':
        f = np.fft.rfft(w); k = np.arange(len(f)); k[0] = 1; f /= np.sqrt(k); p = np.fft.irfft(f, n); return p / np.abs(p).max()
    return w / np.abs(w).max()


def env_adsr(n, a, r, curve=1.0):
    t = np.arange(n) / SR; T = n / SR
    e = np.minimum(1, t / max(a, 1e-4)) * np.minimum(1, (T - t) / max(r, 1e-4))
    return np.clip(e, 0, 1) ** curve


def ramp(t, pts):
    """piecewise-linear automation: pts = [(time, value), ...]"""
    tt, vv = zip(*pts); return np.interp(t, tt, vv)


def load(path, sr_to=SR):
    a, sr = sf.read(path, dtype='float64')
    if a.ndim > 1: a = a.mean(1)
    if sr != sr_to:
        from math import gcd
        g = gcd(sr, sr_to); a = resample_poly(a, sr_to // g, sr // g)
    return a


class Bus:
    def __init__(self, n): self.x = np.zeros((n, 2))
    def add(self, sig, at, gain=1.0, pan=0.0):
        sig = np.asarray(sig, dtype=np.float64)
        if sig.ndim == 1:
            l, r = np.cos((pan + 1) * np.pi / 4), np.sin((pan + 1) * np.pi / 4)
            sig = np.stack([sig * l * 1.414, sig * r * 1.414], 1)
        i = int(round(at * SR))
        if i < 0: sig = sig[-i:]; i = 0
        j = min(len(self.x), i + len(sig))
        if j > i: self.x[i:j] += sig[:j - i] * gain


def main():
    pl = json.load(open(os.path.join(HERE, 'audio', 'vo', 'placement.json')))
    T = pl['duration']; CUT = pl['cut']; B = pl['bloop']
    N = int(T * SR) + SR
    t = np.arange(N) / SR

    # absolute word times
    W = []
    for li, L in enumerate(pl['lines']):
        d = json.load(open(os.path.join(HERE, 'audio', 'vo', 'lines', L['id'] + '.json')))
        for w in d['words']:
            W.append({'w': w['w'], 'line': li, 's': L['at'] + w['s'], 'e': L['at'] + w['e']})
    nm = lambda s: ''.join(c for c in s.lower() if c.isalnum())
    word = lambda li, x: next(w for w in W if w['line'] == li and nm(w['w']) == nm(x))
    line_s = [next(w for w in W if w['line'] == li)['s'] for li in range(5)]
    # the same cut points as web/src/shots.js
    cuts = {'hydro': line_s[1] - 0.35, 'globe': word(1, 'more')['s'] - 0.12, 'whale': line_s[2] - 0.3,
            'unknown': word(2, 'imagine')['s'] - 0.15, 'ice': line_s[3] - 0.3, 'icewide': word(3, 'massive')['s'] - 0.1,
            'abyss': B['s'] - 0.25}
    PLUNGE, SOUND = 0.56, 1.05
    HIT = cuts['hydro'] + (word(1, 'powerful')['s'] + 0.05 - cuts['hydro'])
    CRACK = word(3, 'cracking')['s'] - 0.05
    print('cuts', {k: round(v, 2) for k, v in cuts.items()}, 'hit', round(HIT, 2), 'crack', round(CRACK, 2), 'cut', CUT)

    vo, mus, amb, sfx, rec = Bus(N), Bus(N), Bus(N), Bus(N), Bus(N)

    # ---------------- narration
    for L in pl['lines']:
        a = load(os.path.join(HERE, L['audio']))
        a = hp(a, 75, 2)
        # gentle compression (RMS, 4:1 over -22 dBFS, smoothed)
        e = np.sqrt(lp(a ** 2, 12, 1).clip(1e-12))
        g = np.minimum(1, (np.maximum(e, 1e-6) / db(-22)) ** (-0.75))
        a *= lp(g, 30, 1)
        # presence lift
        a += bp(a, 2500, 5000, 1) * 0.25
        a /= np.abs(a).max()
        vo.add(a, L['at'], db(-3))
    vox = vo.x[:, 0]
    vo_env = lp(np.abs(vox), 4, 1)
    duck = 1 - 0.55 * np.clip(vo_env / (vo_env.max() * 0.25), 0, 1)     # up to ~ -7 dB under the voice

    # ---------------- above the surface (0 .. PLUNGE): night swell wash, wind
    n0 = int((PLUNGE + 0.3) * SR)
    wash = bp(noise(n0, 'pink'), 150, 2500) * (0.6 + 0.4 * np.sin(2 * np.pi * 0.35 * np.arange(n0) / SR))
    wash *= env_adsr(n0, 0.05, 0.3)
    amb.add(np.stack([wash, np.roll(wash, 700)], 1), 0, db(-24))
    # the plunge: splash, then everything goes muffled; bubbles crackle past
    n = int(1.2 * SR)
    sp = bp(noise(n), 400, 7000) * np.exp(-np.arange(n) / SR * 7) * env_adsr(n, 0.01, 0.2)
    sfx.add(sp, PLUNGE - 0.03, db(-18))
    sfx.add(lp(noise(n, 'brown'), 200) * np.exp(-np.arange(n) / SR * 3), PLUNGE, db(-12))
    for k in range(140):
        f0 = R.uniform(400, 2600); d = R.uniform(0.015, 0.06); m = int(d * SR); tt = np.arange(m) / SR
        bub = np.sin(2 * np.pi * f0 * tt * (1 + tt * R.uniform(5, 18))) * np.exp(-tt / (d * 0.3))
        at = PLUNGE + R.exponential(0.45)
        sfx.add(bub, at, db(-26 - R.uniform(0, 12)) * np.exp(-(at - PLUNGE) * 0.8), R.uniform(-0.8, 0.8))

    # ---------------- underwater bed: from the plunge to the cut
    bed = lp(noise(N, 'brown'), 260, 2) + 0.25 * bp(noise(N, 'pink'), 60, 180)
    bed = bed / np.abs(bed).max()
    bed *= 0.75 + 0.25 * np.sin(2 * np.pi * 0.07 * t + 1.0)
    bedL, bedR = bed, np.roll(bed, 1900)
    gbed = ramp(t, [(0, 0), (PLUNGE - 0.05, 0), (PLUNGE + 0.2, 1), (B['s'] - 0.6, 1), (B['s'] - 0.1, 0.5), (B['e'] + 0.4, 0.5), (B['e'] + 1.5, 1.0), (T, 1.0)])
    amb.add(np.stack([bedL * gbed, bedR * gbed], 1), 0, db(-21))
    # distant rumbles
    for at in [3.2, 9.8, 16.5, 21.0, 31.0, 34.5]:
        n = int(4.0 * SR); r = lp(noise(n, 'brown'), 90, 2); r /= np.abs(r).max()
        amb.add(r * np.sin(np.linspace(0, np.pi, n)) ** 2, at, db(-19), R.uniform(-0.5, 0.5))

    # ---------------- score
    def tone(freqs, dur, amps=None, vib=0.0, vibf=5.0, detune=0.0, harm=12, bright=1.0):
        n = int(dur * SR); tt = np.arange(n) / SR; out = np.zeros(n)
        for fi, f in enumerate(freqs):
            a0 = 1 if amps is None else amps[fi]
            for d in ([-detune, detune] if detune else [0]):
                ph = 2 * np.pi * f * (1 + d) * tt + vib * np.sin(2 * np.pi * vibf * tt + fi) / vibf
                for h in range(1, harm + 1):
                    if f * h > 6000: break
                    out += a0 * np.sin(h * ph + h * 0.7) / h ** (1.6 / bright)
        return out / (np.abs(out).max() + 1e-9)

    # drone: D1 + A1 + D2, low-passed, breathing filter
    dr = tone([36.71, 55.0, 73.42], T + 1, amps=[1, 0.6, 0.45], detune=0.003, harm=24)
    dr = lp(dr, 240, 2)
    gdr = ramp(t, [(0, 0), (0.8, 0.0), (2.5, 0.9), (cuts['abyss'] - 0.8, 1.0), (B['s'] - 0.3, 0.05), (B['e'] + 0.3, 0.05), (B['e'] + 1.6, 0.8), (CUT, 1.0), (T, 1.0)])
    mus.add(np.stack([dr * gdr, np.roll(dr, 400) * gdr], 1)[:N], 0, db(-18))
    # pad: strings-like cluster D3 F3 A3, the b2 (Eb4) creeping in for the creature, lifting for the ice
    def pad(freqs, at, dur, gain, a=1.5, r=1.5, pan=0.0):
        p = tone(freqs, dur, vib=0.8, vibf=4.6, detune=0.002, harm=10, bright=0.8)
        p = lp(p, 1800, 2) * env_adsr(len(p), a, r, 1.5)
        mus.add(np.stack([p, np.roll(p, 900)], 1), at, gain)
    pad([146.83, 174.61, 220.0], 4.0, cuts['whale'] - 4.0 + 1.0, db(-24))
    pad([146.83, 174.61, 220.0, 311.13], cuts['whale'] - 0.4, cuts['ice'] - cuts['whale'] + 0.8, db(-22))
    pad([110.0, 164.81, 233.08], cuts['unknown'], cuts['ice'] - cuts['unknown'] + 0.4, db(-25))
    pad([146.83, 220.0, 293.66, 349.23], cuts['ice'] - 0.2, B['s'] - 0.6 - cuts['ice'], db(-23), a=2.0, r=0.6)
    # after the Bloop: one thin, high, unstable note and a low swell, until the cut
    n = int((CUT - B['e']) * SR)
    hi = tone([880.0, 880.0 * 1.0595], CUT - B['e'], amps=[1, 0.25], vib=3.0, vibf=0.4, harm=2)
    hi *= np.linspace(0, 1, n) ** 2 * (0.7 + 0.3 * np.sin(2 * np.pi * 5.5 * np.arange(n) / SR))
    mus.add(np.stack([hi, np.roll(hi, 2400)], 1), B['e'] + 0.2, db(-36))
    sw = tone([36.71, 38.89], CUT - B['e'], harm=6)
    sw = lp(sw, 120) * np.linspace(0, 1, n) ** 2.2
    mus.add(sw, B['e'] + 0.2, db(-14))
    # sub pulse (a slow heartbeat) through the explanation, accelerating into the ice
    tp, bpm = line_s[1] - 0.2, 66.0
    while tp < B['s'] - 1.0:
        n = int(0.5 * SR); tt = np.arange(n) / SR
        th = np.sin(2 * np.pi * (52 * tt - 30 * tt ** 2)) * np.exp(-tt * 9)
        th2 = np.sin(2 * np.pi * (52 * tt - 30 * tt ** 2)) * np.exp(-tt * 12)
        g = db(-17) * min(1, (tp - line_s[1] + 1.5) / 6)
        mus.add(th, tp, g); mus.add(th2, tp + 0.26, g * 0.55)
        bpm = 66 + 22 * np.clip((tp - cuts['ice']) / (CRACK - cuts['ice']), 0, 1)
        tp += 60 / bpm
    # riser into the crack
    n = int((CRACK - (CRACK - 2.6)) * SR); tt = np.arange(n) / SR
    rs = bp(noise(n), 300, 5000) * (tt / tt[-1]) ** 2.5
    rs += 0.6 * np.sin(2 * np.pi * (80 * tt + 120 * tt ** 2)) * (tt / tt[-1]) ** 3
    mus.add(lp(rs, 3000), CRACK - 2.6, db(-24))

    # ---------------- designed hits on the reveals
    def boom(at, gain, f0=62, f1=28, dur=2.4, grit=0.15):
        n = int(dur * SR); tt = np.arange(n) / SR
        f = f1 + (f0 - f1) * np.exp(-tt * 5)
        s = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-tt * 1.6)
        s = np.tanh(s * 2.2) / np.tanh(2.2)
        s += grit * lp(noise(n), 400) * np.exp(-tt * 6)
        sfx.add(s * env_adsr(n, 0.004, 0.3), at, gain)
    # the mysterious sound in scene 1: a slow, rising low groan that rolls past
    n = int(3.2 * SR); tt = np.arange(n) / SR
    groan = np.sin(2 * np.pi * np.cumsum(22 + 26 * (tt / 3.2) ** 0.7 + 3 * np.sin(tt * 7)) / SR)
    groan = lp(np.tanh(groan * 1.8), 220) * np.sin(np.pi * np.clip(tt / 3.2, 0, 1)) ** 1.5
    sfx.add(groan, SOUND - 0.9, db(-18))
    boom(SOUND, db(-19), 55, 30, 2.0, 0.1)
    boom(HIT, db(-17), 70, 32, 2.2)
    # the hydrophone line strums: a low metallic ring
    n = int(2.5 * SR); tt = np.arange(n) / SR
    ring = sum(np.sin(2 * np.pi * f * tt) * np.exp(-tt * d) / (k + 1) for k, (f, d) in enumerate([(97, 1.6), (233, 2.2), (418, 3.0), (731, 4.0)]))
    sfx.add(ring / np.abs(ring).max(), HIT + 0.05, db(-27), 0.3)
    boom(word(2, 'enormous')['s'] - 0.05, db(-21), 48, 26, 2.6, 0.05)
    boom(CRACK + 0.02, db(-15), 66, 24, 3.2, 0.25)

    # ---------------- whooshes on the cuts (muffled, underwater)
    def whoosh(at, dur, gain, up=True):
        n = int(dur * SR); tt = np.arange(n) / SR; k = tt / dur
        x = noise(n, 'pink')
        lo = bp(x, 120, 700) * np.sin(np.pi * k) ** 2
        hi = bp(x, 700, 2600) * np.sin(np.pi * k) ** 4
        s = lo + 0.5 * hi
        sfx.add(np.stack([s * (1 - 0.6 * k), s * (0.4 + 0.6 * k)], 1), at - dur * 0.6, gain)
    whoosh(cuts['hydro'], 0.9, db(-24))
    whoosh(cuts['globe'], 0.8, db(-20))
    whoosh(cuts['whale'], 0.8, db(-20))
    whoosh(cuts['unknown'], 1.2, db(-24))
    whoosh(cuts['ice'], 0.55, db(-18))
    whoosh(cuts['icewide'], 0.7, db(-24))

    # ---------------- ice: creaks before the break
    for k in range(26):
        at = R.uniform(cuts['ice'] + 0.3, CRACK)
        m = int(R.uniform(0.05, 0.25) * SR); tt = np.arange(m) / SR
        f = R.uniform(140, 700)
        c = np.sin(2 * np.pi * f * tt * (1 + R.uniform(-0.3, 0.3) * tt)) * (R.random(m) < 0.25) * np.exp(-tt * 12)
        sfx.add(bp(c, 100, 2000), at, db(-30 + 6 * (at - cuts['ice']) / (CRACK - cuts['ice'])), R.uniform(-0.6, 0.6))

    # ---------------- NOAA recordings
    noaa = os.path.join(HERE, 'assets', 'noaa')
    # blue whale call (10x) under the whale shot: low, distant
    bw = load(os.path.join(noaa, 'nepblue24s10x.wav'))
    seg = bw[int(4.7 * SR):int(7.6 * SR)]; seg = hp(seg, 40, 2); seg *= env_adsr(len(seg), 0.3, 0.8)
    rec.add(seg / np.abs(seg).max(), cuts['whale'] + 0.15, db(-21), -0.2)
    # iceberg breaking up (3x): align its first big crack to the visual crack
    cv = load(os.path.join(noaa, 'A53JD33Calving_3x.wav'))
    a0 = int(263.4 * SR); win = cv[a0:a0 + int(6 * SR)]
    e = lp(np.abs(win), 30, 1); onset = int(np.argmax(e > e.max() * 0.45))
    lead = int(0.08 * SR)
    seg = win[max(0, onset - lead):]; seg = seg[:int((cuts['abyss'] - CRACK + 0.3) * SR)]
    seg = hp(seg, 30, 2) * env_adsr(len(seg), 0.005, 0.25)
    rec.add(seg / np.abs(seg).max(), CRACK - lead / SR, db(-15))
    # THE BLOOP (16x), alone: music and bed already pulled down
    bl = load(os.path.join(noaa, 'bloop.wav'))
    seg = bl[int(B['src'][0] * SR):int(B['src'][1] * SR)]
    seg = hp(seg, 25, 2) * env_adsr(len(seg), 0.15, 0.35)
    seg /= np.abs(seg).max()
    rec.add(np.stack([seg, seg], 1), B['s'], db(-4))

    # ---------------- mix
    music = mus.x * duck[:, None] * db(-2)
    ambient = amb.x * (1 - 0.3 * (duck[:, None] < 0.9))
    # pull everything but the Bloop down around it ("let it be heard")
    around = ramp(t, [(0, 1), (B['s'] - 0.8, 1), (B['s'] - 0.15, 0.12), (B['e'] - 0.1, 0.12), (B['e'] + 0.8, 1), (T, 1)])[:, None]
    mix = vo.x + (music * around) + ambient * np.maximum(around, 0.35) + sfx.x * np.maximum(around, 0.2) + rec.x
    # the cut to black: everything stops dead (a 12 ms fade only to avoid a click)
    ci = int(CUT * SR); f = int(0.012 * SR)
    mix[ci:ci + f] *= np.linspace(1, 0, f)[:, None]; mix[ci + f:] = 0
    mix = mix[:int(T * SR)]
    # soft safety limiter
    pk = np.abs(mix).max(); mix = np.tanh(mix / pk * 1.2) / np.tanh(1.2) * 0.89
    out_wav = os.path.join(HERE, 'audio', 'mix_pre.wav')
    sf.write(out_wav, mix.astype(np.float32), SR, subtype='FLOAT')

    # loudness: two-pass EBU R128 normalisation to -14 LUFS, -1.5 dBTP (YouTube's reference)
    meas = subprocess.run(['ffmpeg', '-hide_banner', '-nostats', '-i', out_wav, '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json', '-f', 'null', '-'],
                          capture_output=True, text=True).stderr
    j = json.loads(meas[meas.rindex('{'):meas.rindex('}') + 1])
    af = (f"loudnorm=I=-14:TP=-1.5:LRA=11:measured_I={j['input_i']}:measured_TP={j['input_tp']}:measured_LRA={j['input_lra']}:"
          f"measured_thresh={j['input_thresh']}:offset={j['target_offset']}:linear=true,aresample=48000")
    final = os.path.join(HERE, 'audio', 'mix.wav')
    subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', '-i', out_wav, '-af', af, '-ar', '48000', '-c:a', 'pcm_s24le', final], check=True)
    # the cut must stay silent after loudnorm too
    a, sr = sf.read(final); a[int(CUT * SR):] = 0; sf.write(final, a, SR, subtype='PCM_24')
    os.makedirs(os.path.join(HERE, 'web', 'media'), exist_ok=True)
    subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', '-i', final, '-c:a', 'libmp3lame', '-b:a', '256k', os.path.join(HERE, 'web', 'media', 'mix.mp3')], check=True)
    print('input loudness', j['input_i'], 'LUFS; wrote audio/mix.wav and web/media/mix.mp3')


if __name__ == '__main__':
    main()
