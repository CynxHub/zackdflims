#!/usr/bin/env python3
"""Assemble the narration and time everything to it.

1. Trim each chosen line take, deepen it slightly (pitch -1.8 semitones, formants kept, so the voice
   gets lower without sounding processed), level the lines to one loudness.
2. Lay the lines on the 40 s timeline with breathing room between them (the edit's silences).
3. Forced alignment: wav2vec2 (CTC) aligns every word of the known script to the actual audio, so each
   caption word has the real start/end time of that word in the narration.
4. Writes audio/narration.wav and src/timing.json (words, lines, scene anchors) for the animation.

    python tools/assemble_vo.py
"""
import json, os, re, subprocess
import numpy as np, soundfile as sf, torch, torchaudio
import torchaudio.functional as AF

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VO = os.path.join(ROOT, 'audio', 'vo')
SR = 48000
SCRIPT = json.load(open(os.path.join(ROOT, 'script.json')))
# seconds of silence before each line (the first is the opening breath of the film)
GAPS = [0.35, 0.55, 0.6, 0.35, 0.7, 0.65, 0.55]
PITCH = 0.9                       # -1.8 semitones
DURATION = 40.0
HIGHLIGHT = {'disturbing', 'devil', 'footprints', 'rooftops', 'locked', 'enormous', 'walls', 'himself', 'asleep',
             'animals', 'hoaxes', 'nobody', 'mysterious'}
NUMBERS = {'1855': ['eighteen', 'fifty', 'five']}

def run(*a):
    subprocess.run(a, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

def process_line(i):
    take = SCRIPT['lines'][i].get('take')
    src = os.path.join(VO, f'line_{i:02d}_take{take}.wav' if take is not None else f'line_{i:02d}.wav')
    out = os.path.join(VO, f'proc_{i:02d}.wav')
    run('ffmpeg', '-y', '-i', src, '-af',
        f'aresample={SR},rubberband=pitch={PITCH}:formant=preserved:pitchq=quality:transients=smooth,'
        'highpass=f=60,loudnorm=I=-18:TP=-2:LRA=7', '-ar', str(SR), '-ac', '1', out)
    y, sr = sf.read(out)
    # trim silence (-45 dBFS), keep 60 ms padding
    env = np.convolve(np.abs(y), np.ones(480) / 480, mode='same')
    idx = np.where(env > 10 ** (-45 / 20))[0]
    a, b = max(0, idx[0] - int(0.06 * sr)), min(len(y), idx[-1] + int(0.12 * sr))
    y = y[a:b]
    fade = int(0.02 * sr)
    y[:fade] *= np.linspace(0, 1, fade); y[-fade:] *= np.linspace(1, 0, fade)
    return y

def tokens_of(text):
    return [w for w in re.findall(r"[a-z']+", text.lower().replace('-', ' '))]

bundle_model = None
def align(y, text):
    """CTC forced alignment of the spoken tokens; returns [(token, start, end)] in seconds."""
    global bundle_model
    from transformers import Wav2Vec2ForCTC, Wav2Vec2Processor
    if bundle_model is None:
        name = 'facebook/wav2vec2-large-960h-lv60-self'
        bundle_model = (Wav2Vec2Processor.from_pretrained(name), Wav2Vec2ForCTC.from_pretrained(name).eval())
    proc, model = bundle_model
    y16 = torchaudio.functional.resample(torch.tensor(y, dtype=torch.float32), SR, 16000)
    inp = proc(y16.numpy(), sampling_rate=16000, return_tensors='pt')
    with torch.no_grad():
        logits = model(inp.input_values).logits
    logp = torch.log_softmax(logits, dim=-1)
    vocab = proc.tokenizer.get_vocab()
    words = tokens_of(text)
    chars = '|'.join(w.upper() for w in words)
    ids = [vocab[c] for c in chars]
    aligned, scores = AF.forced_align(logp, torch.tensor([ids], dtype=torch.int32), blank=vocab['<pad>'])
    aligned = aligned[0].tolist(); scores = scores[0].exp().tolist()
    frame = y16.shape[0] / logits.shape[1] / 16000  # seconds per frame (~20 ms)
    # collapse frames to token spans
    spans = []  # (char_index, start_frame, end_frame)
    ci = -1; prev = None
    for f, tok in enumerate(aligned):
        if tok == vocab['<pad>']:
            prev = None; continue
        if tok != prev:
            ci += 1; spans.append([ci, f, f])
        else:
            spans[-1][2] = f
        prev = tok
    assert ci == len(ids) - 1, f'alignment produced {ci + 1} chars for {len(ids)}'
    out = []; k = 0
    for w in words:
        start_c = k; end_c = k + len(w) - 1
        s = spans[start_c][1] * frame; e = (spans[end_c][2] + 1) * frame
        conf = float(np.mean([scores[spans[c][1]] for c in range(start_c, end_c + 1)]))
        out.append((w, s, e, conf))
        k = end_c + 2  # skip the '|' separator
    return out

def main():
    lines = SCRIPT['lines']
    audio = np.zeros(int(DURATION * SR))
    t = 0.0
    words_out, lines_out = [], []
    for i, line in enumerate(lines):
        y = process_line(i)
        t += GAPS[i]
        start = t
        n0 = int(start * SR)
        audio[n0:n0 + len(y)] += y
        toks = align(y, line['tts'])
        # map display words (verbatim narration) onto spoken tokens
        disp = line['text'].split()
        ti = 0
        for dw in disp:
            key = re.sub(r"[^a-z0-9']", '', dw.lower())
            spoken = NUMBERS.get(key, tokens_of(dw))
            grp = toks[ti:ti + len(spoken)]
            assert [g[0] for g in grp] == spoken, (dw, spoken, grp)
            ti += len(spoken)
            words_out.append({
                'w': dw, 's': round(start + grp[0][1], 3), 'e': round(start + grp[-1][2], 3),
                'line': i, 'hi': key in HIGHLIGHT, 'conf': round(min(g[3] for g in grp), 3),
            })
        t = start + len(y) / SR
        lines_out.append({'i': i, 'scene': line['scene'], 's': round(start, 3), 'e': round(t, 3), 'text': line['text']})
        print(f'line {i}: {start:6.2f} - {t:6.2f}s')
    end_speech = t
    peak = np.max(np.abs(audio))
    if peak > 0.98: audio *= 0.98 / peak
    out = os.path.join(ROOT, 'audio', 'narration.wav')
    sf.write(out, audio.astype(np.float32), SR, subtype='PCM_24')
    timing = {'duration': DURATION, 'fps': 60, 'speechEnd': round(end_speech, 3), 'lines': lines_out, 'words': words_out}
    json.dump(timing, open(os.path.join(ROOT, 'src', 'timing.json'), 'w'), indent=1)
    print('speech ends at', round(end_speech, 2), 's;', len(words_out), 'words aligned; lowest confidence',
          min(w['conf'] for w in words_out))

if __name__ == '__main__':
    main()
