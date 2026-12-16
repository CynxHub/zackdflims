"""Narration with Kokoro-82M (open-source neural TTS, Apache-2.0), with word timings from the model itself.

The timestamped ONNX export reports how many frames the model spends on every phoneme token, so each word's
start and end come from the synthesis, not from an estimate. Writes audio/vo/lines/<id>.wav + <id>.json
({"audio", "duration", "lead", "words": [{"w", "s", "e"}]}) for tools/build_timeline.py.

    python tools/tts_kokoro.py --model kokoro-timed.onnx --voices voices-v1.0.bin

Models: huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX-timestamped (onnx/model.onnx) and the kokoro-onnx
voices file (github.com/thewh1teagle/kokoro-onnx releases, model-files-v1.0/voices-v1.0.bin).
Needs: pip install kokoro-onnx soundfile numpy
"""
import argparse, json, os, re
import numpy as np
import soundfile as sf
import onnxruntime as ort
from kokoro_onnx.tokenizer import Tokenizer

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SR = 24000

# Voice: a blend of two of Kokoro's stock American male voices (no real person's voice is cloned).
VOICE = {'am_michael': 0.55, 'am_fenrir': 0.45}
# Delivery per line: pace (Kokoro speed) slows as the suspense builds
PACE = {'s1': 1.16, 's2': 1.2, 's3': 1.15, 's4': 1.2, 's5': 1.08}


def words_of(text):
    return text.split()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--model', required=True)
    ap.add_argument('--voices', required=True)
    ap.add_argument('--only', default=None)
    a = ap.parse_args()
    script = json.load(open(os.path.join(HERE, 'script.json')))
    spoken = script.get('spoken', {})
    sess = ort.InferenceSession(a.model, providers=['CPUExecutionProvider'])
    voices = np.load(a.voices)
    voice = sum(voices[k].astype(np.float64) * w for k, w in VOICE.items()).astype(np.float32)
    tok = Tokenizer()
    out_dir = os.path.join(HERE, 'audio', 'vo', 'lines')
    os.makedirs(out_dir, exist_ok=True)

    for L in script['lines']:
        if a.only and L['id'] != a.only:
            continue
        disp = words_of(L['text'])
        # phonemize word by word inside the full sentence context is not available from espeak, so phonemize
        # each display word (with its punctuation) and join: keeps an exact word -> token mapping
        groups, says = [], []
        for w in disp:
            core = re.sub(r'[^\w\'-]', '', w)
            say = spoken.get(core, core)
            punct = w[len(w.rstrip('.,!?;:')):]
            says.append(say + punct)
            groups.append((w, tok.phonemize(say + punct, lang='en-us').strip()))
        # prefer the whole sentence phonemized at once (espeak reduces function words in context); use it when its
        # words can be matched back to the display words one for one
        full = tok.phonemize(' '.join(says), lang='en-us').strip().split(' ')
        counts = [len(g[1].split(' ')) for g in groups]
        if len(full) == sum(counts):
            k = 0; ctx = []
            for (w, _), c in zip(groups, counts):
                ctx.append((w, ' '.join(full[k:k + c]))); k += c
            groups = ctx
            print(L['id'], 'context phonemes')
        else:
            print(L['id'], 'per-word phonemes', len(full), sum(counts))
        phon = ' '.join(g[1] for g in groups)
        tokens = tok.tokenize(phon)
        # map tokens back to words: tokenize each group, plus one token for each joining space
        spans, k = [], 0
        for gi, (w, ph) in enumerate(groups):
            n = len(tok.tokenize(ph))
            spans.append((k, k + n))
            k += n + (1 if gi < len(groups) - 1 else 0)
        assert k == len(tokens), (k, len(tokens))
        style = voice[min(len(tokens), voice.shape[0] - 1)]
        wav, dur = sess.run(None, {
            'input_ids': np.array([[0, *tokens, 0]], dtype=np.int64),
            'style': style.reshape(1, 256).astype(np.float32),
            'speed': np.array([PACE.get(L['id'], 0.92)], dtype=np.float32),
        })
        wav = wav.ravel().astype(np.float32); dur = dur.ravel().astype(np.float64)
        # the decoder spends max(1, round(d)) frames of 600 samples on each token (checked: the frame counts add up
        # to the waveform length exactly); edges in seconds, the leading pad token first
        frames = np.maximum(1, np.round(dur))
        assert int(frames.sum()) * 600 == len(wav), (frames.sum() * 600, len(wav))
        edges = np.concatenate([[0], np.cumsum(frames)]) * 600 / SR
        words = []
        for (w, ph), (t0, t1) in zip(groups, spans):
            s, e = edges[1 + t0], edges[1 + t1]
            # trim trailing punctuation pause from the word's end: the phoneme for "," or "." is part of its span
            if re.search(r'[.,!?;:]$', w):
                e = edges[1 + t1 - 1]
            words.append({'w': w, 's': round(float(s), 3), 'e': round(float(e), 3), 'ph': ph})
        # pad a little silence at both ends
        pad0 = int(0.12 * SR)
        wav = np.concatenate([np.zeros(pad0, np.float32), wav, np.zeros(int(0.25 * SR), np.float32)])
        for x in words:
            x['s'] = round(x['s'] + pad0 / SR, 3); x['e'] = round(x['e'] + pad0 / SR, 3)
        # the duration predictor gives a word's trailing silence to its last phoneme: end each word where its
        # sound actually stops (starts are kept as the model placed them; checked against the waveform)
        fr = int(0.01 * SR)
        env = np.sqrt(np.convolve(wav.astype(np.float64) ** 2, np.ones(fr) / fr, 'same'))
        thr = env.max() * 0.012
        for x in words:
            i0, i1 = int(x['s'] * SR), int(x['e'] * SR)
            loud = np.nonzero(env[i0:i1] > thr)[0]
            if len(loud):
                x['e'] = round(min(x['e'], (i0 + loud[-1]) / SR + 0.03), 3)
            else:   # a swallowed final syllable: its sound sits just before the model's slot
                x['e'] = round(min(x['e'], x['s'] + 0.15), 3)
        # gentle fade at the edges
        f = int(0.01 * SR); wav[:f] *= np.linspace(0, 1, f); wav[-f:] *= np.linspace(1, 0, f)
        wpath = os.path.join(out_dir, L['id'] + '.wav')
        sf.write(wpath, wav, SR, subtype='PCM_24')
        meta = {'audio': os.path.relpath(wpath, HERE), 'duration': round(len(wav) / SR, 3), 'lead': words[0]['s'],
                'engine': 'Kokoro-82M v1.0 (timestamped ONNX), voice blend ' + ', '.join(f'{k} {v}' for k, v in VOICE.items()),
                'speed': PACE.get(L['id']), 'words': words}
        json.dump(meta, open(os.path.join(out_dir, L['id'] + '.json'), 'w'), indent=1)
        print(L['id'], f"{meta['duration']:.2f}s", ' '.join(f"{x['w']}@{x['s']:.2f}" for x in words))


if __name__ == '__main__':
    main()
