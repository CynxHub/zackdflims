#!/usr/bin/env python3
"""Word-level forced alignment of the narration against data/script.json.

    ../../kit/.venv/bin/python tools/align.py [audio/narration.raw.wav]

How: NVIDIA Parakeet (through sherpa-onnx, on this machine) transcribes the take with token timestamps; the
heard words are matched to the script words with a dynamic-programming alignment that understands numbers
("1977" = "nineteen seventy-seven", "11-year-old" = "eleven-year-old"). Word starts are then snapped to the
audio's own speech onsets where a word follows a pause, and word ends are cut where the speech energy stops,
so captions land on the syllable rather than on the model's 80 ms grid.

Writes audio/narration.words.json:
  {"duration", "source", "words": [{"w", "s", "e", "sid", "key"}], "sentences": [{"id", "s", "e"}]}
"""
import difflib
import json
import os
import re
import subprocess
import sys

import numpy as np

HERE = os.path.dirname(os.path.dirname(os.path.realpath(__file__)))
KIT = os.path.realpath(os.path.join(HERE, '..', '..', 'kit'))
sys.path.insert(0, KIT)
import words as W  # noqa: E402  (kit/words.py: Parakeet loader + recogniser)

SR = W.SR
ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split()
TENS = 'zero ten twenty thirty forty fifty sixty seventy eighty ninety'.split()


def say_number(n):
    if n < 20:
        return ONES[n]
    if n < 100:
        return TENS[n // 10] + ('' if n % 10 == 0 else ONES[n % 10])
    if 1100 <= n <= 1999 and n % 100:
        return say_number(n // 100) + say_number(n % 100)  # years: nineteen seventy-seven
    if n < 1000:
        return ONES[n // 100] + 'hundred' + ('' if n % 100 == 0 else say_number(n % 100))
    return say_number(n // 1000) + 'thousand' + ('' if n % 1000 == 0 else say_number(n % 1000))


def canon(word):
    w = word.lower().replace('’', "'")
    w = re.sub(r'\d+', lambda m: say_number(int(m.group())), w)
    return re.sub(r'[^a-z]', '', w)


def align_tokens(script_words, heard):
    """Needleman-Wunsch over canonical forms. heard = [[word, t], ...]. Returns start time (or None) per script word."""
    a = [canon(w) for w in script_words]
    b = [canon(h[0]) for h in heard]
    n, m = len(a), len(b)

    def sim(x, y):
        if x == y:
            return 3.0
        r = difflib.SequenceMatcher(a=x, b=y).ratio()
        return 1.5 if r >= 0.75 else (0.5 if r >= 0.55 else -1.0)

    G = -0.6
    S = np.zeros((n + 1, m + 1))
    P = np.zeros((n + 1, m + 1), np.int8)
    S[1:, 0] = G * np.arange(1, n + 1)
    S[0, 1:] = G * np.arange(1, m + 1)
    P[1:, 0] = 1
    P[0, 1:] = 2
    for i in range(1, n + 1):
        for j in range(1, m + 1):
            d = S[i - 1, j - 1] + sim(a[i - 1], b[j - 1])
            u = S[i - 1, j] + G
            l = S[i, j - 1] + G
            if d >= u and d >= l:
                S[i, j], P[i, j] = d, 0
            elif u >= l:
                S[i, j], P[i, j] = u, 1
            else:
                S[i, j], P[i, j] = l, 2
    start = [None] * n
    i, j = n, m
    while i > 0 and j > 0:
        if P[i, j] == 0:
            if sim(a[i - 1], b[j - 1]) > 0:
                start[i - 1] = heard[j - 1][1]
            i, j = i - 1, j - 1
        elif P[i, j] == 1:
            i -= 1
        else:
            j -= 1
    # a script word the recogniser split into two ("eleven-year-old" -> "eleven", "year-old") keeps the first time;
    # words it missed are spread between their neighbours
    for i in range(n):
        if start[i] is None:
            lo = next((k for k in range(i - 1, -1, -1) if start[k] is not None), None)
            hi = next((k for k in range(i + 1, n) if start[k] is not None), None)
            if lo is not None and hi is not None:
                start[i] = start[lo] + (start[hi] - start[lo]) * (i - lo) / (hi - lo)
            elif lo is not None:
                start[i] = start[lo] + 0.3 * (i - lo)
            else:
                start[i] = 0.0
    return start


def rms_track(a, hop=0.005, win=0.02):
    h, w = int(hop * SR), int(win * SR)
    pad = np.pad(a, (w // 2, w // 2))
    frames = np.lib.stride_tricks.sliding_window_view(pad, w)[::h]
    return np.sqrt((frames ** 2).mean(axis=1) + 1e-12), hop


def refine(words, a):
    """snap starts to speech onsets after pauses; cut ends where the energy stops"""
    r, hop = rms_track(a)
    db = 20 * np.log10(r / (r.max() + 1e-9))
    speech = db > -38
    T = lambda t: int(np.clip(t / hop, 0, len(r) - 1))  # noqa: E731
    raw = [w['s'] for w in words]
    prev = -1.0
    for i, w in enumerate(words):
        # onset: the silence->speech transition nearest the model's estimate, kept between the neighbours
        lo_t = max(raw[i] - 0.14, prev + 0.07)
        hi_t = min(raw[i] + 0.10, (raw[i + 1] - 0.05) if i + 1 < len(words) else 1e9)
        best = None
        for k in range(max(T(lo_t), 1), T(hi_t) + 1):
            if speech[k] and not speech[k - 1] and not speech[max(0, k - 12):k].any():  # >= 60 ms of silence before
                if best is None or abs(k * hop - raw[i]) < abs(best * hop - raw[i]):
                    best = k
        if best is not None:
            w['s'] = round(best * hop, 3)
        w['s'] = round(max(w['s'], prev + 0.07), 3)
        prev = w['s']
    for i, w in enumerate(words):
        nxt = words[i + 1]['s'] if i + 1 < len(words) else len(a) / SR
        k0, k1 = T(w['s'] + 0.06), T(nxt)
        e = nxt
        seg = speech[k0:k1]
        if len(seg) and not seg[-1]:
            idx = np.where(seg)[0]
            e = (k0 + (idx[-1] if len(idx) else 0)) * hop + 0.04
        w['e'] = round(max(w['s'] + 0.08, min(e, nxt)), 3)
    return words


def main():
    path = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, 'audio/narration.raw.wav')
    script = json.load(open(os.path.join(HERE, 'data/script.json')))
    keys = {canon(k) for k in script['keywords']}
    a = W.load(path)
    dur = len(a) / SR
    sent_file = os.path.splitext(path)[0].replace('.raw', '') + '.sentences.json'
    known = json.load(open(sent_file))['sentences'] if os.path.exists(sent_file) else None

    words = []
    if known and len(known) == len(script['sentences']):
        # one recognition per sentence: robust, and the sentence borders are exact
        for s, k in zip(script['sentences'], known):
            s0 = max(0.0, k['start'] - 0.15)
            seg = a[int(s0 * SR): int((k['end'] + 0.15) * SR)]
            heard = [[h[0], h[1] + s0] for h in W.recognise(seg)]
            sw = s['text'].split()
            for w, t in zip(sw, align_tokens(sw, heard)):
                words.append({'w': w, 's': round(max(t, k['start']), 3), 'sid': s['id']})
    else:
        heard = W.recognise(a)
        sw, sid = [], []
        for s in script['sentences']:
            for w in s['text'].split():
                sw.append(w)
                sid.append(s['id'])
        for w, t, i in zip(sw, align_tokens(sw, heard), sid):
            words.append({'w': w, 's': round(t, 3), 'sid': i})
    words = refine(words, a)
    for w in words:
        w['key'] = canon(w['w']) in keys
    # caption groups: the script's ' / ' breaks, carried on the last word of each group
    i = 0
    for s in script['sentences']:
        groups = s.get('captions', s['text']).split(' / ')
        for g in groups:
            i += len(g.split())
            words[i - 1]['brk'] = True
    sentences = []
    for s in script['sentences']:
        ws = [w for w in words if w['sid'] == s['id']]
        sentences.append({'id': s['id'], 's': ws[0]['s'], 'e': ws[-1]['e']})
    out = {'duration': round(dur, 3), 'source': os.path.basename(path), 'words': words, 'sentences': sentences}
    dst = os.path.join(HERE, 'audio/narration.words.json')
    json.dump(out, open(dst, 'w'), indent=1)
    for s in sentences:
        print(f"{s['id']} {s['s']:6.2f}-{s['e']:6.2f}  " + ' '.join(f"{w['w']}@{w['s']:.2f}" for w in words if w['sid'] == s['id']))
    print(f'wrote {dst} ({len(words)} words, {dur:.2f} s)')


if __name__ == '__main__':
    main()
