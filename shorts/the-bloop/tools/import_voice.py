"""Import your own narration recording and align it to the script automatically (word-level).

    python tools/import_voice.py my_take.wav            # one file with all five lines, in order
    python tools/import_voice.py s1.wav s2.wav ...      # or one file per line

Words are found with faster-whisper (word timestamps), matched to the script words, then each word's start is
moved onto the actual sound onset in the waveform (recogniser timestamps tend to run early, and a caption must
never appear before its word is heard). A single take is split into lines in the silences between them.
Writes audio/vo/lines/<id>.wav + <id>.json; then run tools/build_timeline.py and tools/mix.py.
Needs: pip install faster-whisper soundfile scipy numpy
"""
import argparse, difflib, json, os, re
import numpy as np
import soundfile as sf
from scipy.signal import resample_poly

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
norm = lambda w: re.sub(r'[^a-z0-9]', '', w.lower())


def recognise(model, audio, sr):
    from math import gcd
    g = gcd(sr, 16000); a16 = resample_poly(audio, 16000 // g, sr // g).astype(np.float32)
    segs, _ = model.transcribe(a16, word_timestamps=True, beam_size=5, language='en', vad_filter=False)
    return [(w.word.strip(), w.start, w.end) for s in segs for w in s.words]


def spoken_tokens(script):
    """script words -> the words a speaker says (1997 -> nineteen ninety seven), with the index of the script word"""
    sp = script.get('spoken', {})
    toks = []
    for li, L in enumerate(script['lines']):
        for wi, w in enumerate(L['text'].split()):
            for s in sp.get(norm(w), w).replace('-', ' ').split():
                toks.append((norm(s), li, wi))
    return toks


def onset_refine(audio, sr, s, e):
    """Move a recogniser's word start onto the word's real onset: the steepest rise in loudness shortly after it."""
    fr = int(0.01 * sr)
    i0 = int(max(0, s - 0.03) * sr); i1 = int(min(len(audio) / sr, min(e, s + 0.4)) * sr)
    seg = audio[i0:i1]
    if len(seg) < fr * 4: return s
    n = len(seg) // fr
    le = 10 * np.log10((seg[:n * fr].reshape(n, fr) ** 2).mean(1) + 1e-10)
    rise = np.convolve(np.diff(le), [1, 1, 1], 'same')        # 30 ms rise
    k = int(np.argmax(rise))
    if rise[k] < 6: return s                                   # no clear onset: keep the recogniser's time
    return max(s, (i0 + k * fr) / sr)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('files', nargs='+')
    ap.add_argument('--model', default='small.en')
    a = ap.parse_args()
    from faster_whisper import WhisperModel
    model = WhisperModel(a.model, device='cpu', compute_type='int8')
    script = json.load(open(os.path.join(HERE, 'script.json')))
    lines = script['lines']
    toks = spoken_tokens(script)
    out = os.path.join(HERE, 'audio', 'vo', 'lines'); os.makedirs(out, exist_ok=True)

    clips = []
    for f in a.files:
        au, sr = sf.read(f, dtype='float64')
        if au.ndim > 1: au = au.mean(1)
        clips.append((au, sr))
    if len(clips) == 1:
        au, sr = clips[0]
        rec = recognise(model, au, sr)
        hyp = [norm(w) for w, _, _ in rec]
        ref = [t[0] for t in toks]
        sm = difflib.SequenceMatcher(a=ref, b=hyp, autojunk=False)
        times = {}
        for blk in sm.get_matching_blocks():
            for k in range(blk.size):
                times[blk.a + k] = rec[blk.b + k]
        # line boundaries: the quietest point between the last word of a line and the first of the next
        cuts = [0.0]
        for li in range(1, len(lines)):
            prev = max(k for k, t in enumerate(toks) if t[1] == li - 1 and k in times)
            nxt = min(k for k, t in enumerate(toks) if t[1] == li and k in times)
            e0, s1 = times[prev][2], times[nxt][1]
            i0, i1 = int(e0 * sr), int(max(s1, e0 + 0.02) * sr)
            fr = int(0.02 * sr); seg = au[i0:i1]
            q = np.argmin(np.convolve(seg ** 2, np.ones(fr), 'same')) if len(seg) > fr else 0
            cuts.append((i0 + q) / sr)
        cuts.append(len(au) / sr)
        per_line = [(au[int(cuts[li] * sr):int(cuts[li + 1] * sr)], sr, cuts[li]) for li in range(len(lines))]
    else:
        assert len(clips) == len(lines), f'expected {len(lines)} files, one per line'
        per_line, times = [], {}
        for li, (au, sr) in enumerate(clips):
            rec = recognise(model, au, sr)
            ids = [k for k, t in enumerate(toks) if t[1] == li]
            sm = difflib.SequenceMatcher(a=[toks[k][0] for k in ids], b=[norm(w) for w, _, _ in rec], autojunk=False)
            for blk in sm.get_matching_blocks():
                for k in range(blk.size):
                    times[ids[blk.a + k]] = rec[blk.b + k]
            per_line.append((au, sr, 0.0))

    for li, L in enumerate(lines):
        au, sr, off = per_line[li]
        words = []
        for wi, w in enumerate(L['text'].split()):
            ks = [k for k, t in enumerate(toks) if t[1] == li and t[2] == wi and k in times]
            if not ks:
                words.append({'w': w, 's': None, 'e': None}); continue
            s, e = times[ks[0]][1] - off, times[ks[-1]][2] - off
            words.append({'w': w, 's': s, 'e': e})
        # fill words the recogniser missed by interpolation
        known = [i for i, w in enumerate(words) if w['s'] is not None]
        for i, w in enumerate(words):
            if w['s'] is None:
                a0 = max([k for k in known if k < i], default=None); b0 = min([k for k in known if k > i], default=None)
                s = words[a0]['e'] if a0 is not None else 0.0
                e = words[b0]['s'] if b0 is not None else len(au) / sr
                w['s'], w['e'] = s, e
        for w in words:
            w['s'] = round(onset_refine(au, sr, w['s'], w['e']), 3); w['e'] = round(max(w['e'], w['s'] + 0.05), 3)
        path = os.path.join(out, L['id'] + '.wav')
        sf.write(path, au.astype(np.float32), sr, subtype='PCM_24')
        json.dump({'audio': os.path.relpath(path, HERE), 'duration': round(len(au) / sr, 3), 'lead': words[0]['s'],
                   'engine': 'imported recording, aligned with faster-whisper ' + a.model, 'words': words},
                  open(os.path.join(out, L['id'] + '.json'), 'w'), indent=1)
        print(L['id'], f'{len(au) / sr:.2f}s', ' '.join(f"{w['w']}@{w['s']:.2f}" for w in words))


if __name__ == '__main__':
    main()
