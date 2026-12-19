#!/usr/bin/env python3
"""Narration for "The Night the Devil Left Footprints".

Uses Chatterbox (Resemble AI, MIT licence), an open-source neural speech model that runs locally.
No real person's voice is cloned: the narrator is *designed* from the model's own built-in voice,
pitched down (deeper F0, slightly larger vocal tract) and then used as the model's voice prompt,
so every line is re-synthesised cleanly by the model in that deeper timbre.

Each line is generated several times with different seeds; every take is transcribed with Whisper
and the take with the fewest word errors (then the calmest pitch) wins.

    python tools/tts.py            # writes audio/vo/line_XX.wav + audio/vo/takes.json
"""
import json, os, re, subprocess, sys, time
import numpy as np
import torch, torchaudio as ta

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'audio', 'vo')
os.makedirs(OUT, exist_ok=True)
SCRIPT = json.load(open(os.path.join(ROOT, 'script.json')))

from chatterbox.tts import ChatterboxTTS

def sh(*a):
    subprocess.run(a, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

def norm_words(s):
    s = s.lower().replace('-', ' ')
    return re.findall(r"[a-z']+", s)

def wer(ref, hyp):
    r, h = norm_words(ref), norm_words(hyp)
    d = np.zeros((len(r) + 1, len(h) + 1), dtype=int)
    d[:, 0] = range(len(r) + 1); d[0, :] = range(len(h) + 1)
    for i in range(1, len(r) + 1):
        for j in range(1, len(h) + 1):
            d[i, j] = min(d[i-1, j] + 1, d[i, j-1] + 1, d[i-1, j-1] + (r[i-1] != h[j-1]))
    return d[-1, -1] / max(1, len(r))

def main():
    t0 = time.time()
    model = ChatterboxTTS.from_pretrained(device='cpu')
    sr = model.sr
    ref = os.path.join(OUT, 'narrator_reference.wav')
    if not os.path.exists(ref):
        # 1) a calm passage in the model's built-in voice (public-domain text: Dickens, A Christmas Carol, 1843)
        torch.manual_seed(11)
        w = model.generate("The fog came pouring in at every chink and keyhole, and was so dense without, that "
                           "the houses opposite were mere phantoms. It was cold, bleak, biting weather.",
                           exaggeration=0.35, cfg_weight=0.3, temperature=0.7)
        raw = os.path.join(OUT, '_ref_raw.wav'); ta.save(raw, w, sr)
        # 2) voice design: -1 semitone with formants (a larger speaker), then -2 more with formants kept
        sh('ffmpeg', '-y', '-i', raw, '-af',
           'rubberband=pitch=0.9439:formant=shifted:transients=smooth,'
           'rubberband=pitch=0.8909:formant=preserved:transients=smooth', '-ar', str(sr), ref)
        print('reference voice designed', flush=True)

    from transformers import pipeline
    asr = pipeline('automatic-speech-recognition', model='openai/whisper-small.en', device='cpu')

    import librosa
    takes = {}
    for li, line in enumerate(SCRIPT['lines']):
        best = None
        for k, seed in enumerate(line.get('seeds', [101, 202, 303])):
            torch.manual_seed(seed)
            w = model.generate(line['tts'], audio_prompt_path=ref,
                               exaggeration=line.get('exaggeration', 0.45),
                               cfg_weight=line.get('cfg', 0.3), temperature=line.get('temperature', 0.7))
            path = os.path.join(OUT, f'line_{li:02d}_take{k}.wav')
            ta.save(path, w, sr)
            y16 = librosa.resample(w.squeeze(0).numpy(), orig_sr=sr, target_sr=16000)
            hyp = asr({'raw': y16, 'sampling_rate': 16000})['text']
            e = wer(line['tts'], hyp)
            f0, vf, _ = librosa.pyin(y16, fmin=50, fmax=300, sr=16000, frame_length=1024)
            f0v = f0[vf]
            med = float(np.median(f0v)) if len(f0v) else 0
            jump = float(np.mean(np.abs(np.diff(12 * np.log2(f0v)))) if len(f0v) > 2 else 9)
            dur = w.shape[-1] / sr
            score = e * 10 + jump * 0.5 + abs(med - 100) / 40
            print(f'line {li} take {k}: wer {e:.2f} f0 {med:.0f}Hz jump {jump:.2f} dur {dur:.2f}s  "{hyp.strip()}"', flush=True)
            if best is None or score < best['score']:
                best = dict(path=path, score=score, wer=e, f0=med, dur=dur, hyp=hyp.strip(), take=k)
        final = os.path.join(OUT, f'line_{li:02d}.wav')
        sh('ffmpeg', '-y', '-i', best['path'], final)
        takes[li] = best
        print(f'line {li}: chose take {best["take"]}', flush=True)
    json.dump(takes, open(os.path.join(OUT, 'takes.json'), 'w'), indent=1)
    print('done in', round(time.time() - t0), 's')

if __name__ == '__main__':
    main()
