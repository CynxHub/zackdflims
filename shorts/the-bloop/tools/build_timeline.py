#!/usr/bin/env python3
"""Lays out the short in time and writes web/src/timeline.js (+ audio/vo/placement.json for the mixer).

    python3 tools/build_timeline.py            # uses audio/vo/lines/<id>.json (real word timings) when present,
                                               # otherwise estimates timings (flagged PROVISIONAL) for layout work

Each audio/vo/lines/<id>.json is {"audio": "<file>", "duration": s, "words": [{"w", "s", "e"}]} with times relative
to the start of that line's audio. tools/tts_elevenlabs.py and tools/import_voice.py write them.

The layout (in seconds) is what the scenes are cut to:
  0.00            camera above the night sea, plunges at ~0.55
  START           line s1 begins
  GAPS[i]         pause after line i
  bloop           NOAA's recording plays alone (music ducked) after s4, then s5
  CUT             cut to black 0.4 s after the last word; the video ends BLACK_TAIL later
"""
import json, os, re, sys

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
START = 1.2
GAPS = {'s1': 0.40, 's2': 0.42, 's3': 0.45, 's4': 0.55}
BLOOP_SRC = (1.95, 4.75)          # excerpt of assets/noaa/bloop.wav (16x file time); the Bloop itself is ~3.1-3.5 s
BLOOP_GAP_AFTER = 0.30
CUT_AFTER = 0.40
BLACK_TAIL = 0.50


def norm(w):
    return re.sub(r"[^a-z0-9]", '', w.lower())


def estimate(text):
    """rough word timings (~2.6 words/s, pauses at punctuation) for layout before the voice exists"""
    t, out = 0.12, []
    for w in text.split():
        n = len(norm(w))
        d = 0.07 + 0.047 * n + (0.45 if n >= 4 and w[0].isdigit() else 0)
        out.append({'w': w, 's': round(t, 3), 'e': round(t + d, 3)})
        t += d + 0.03
        if w.endswith(','):
            t += 0.2
    return out, t + 0.12


ARTICLES = {'a', 'an', 'the'}
# word pairs that read as one unit and should not be split across captions
BONDS = {('more', 'than'), ('three', 'thousand'), ('thousand', 'miles'), ('made', 'it'), ('no', 'idea'), ('first', 'time'),
         ('dark', 'water'), ('pacific', 'ocean'), ('cracking', 'apart')}
PREPS = {'of', 'to', 'in', 'on', 'for', 'with', 'from', 'than', 'near', 'that', 'and', 'but', 'so', 'some', 'its', 'beneath', 'what', 'no'}


def group_captions(words):
    """Split each sentence into captions of 2-4 words by minimising a cost: short lines, no punctuation inside
    a caption, never ending on an article or preposition, and no caption longer than ~2.2 s on screen."""
    out = []
    i0 = 0
    while i0 < len(words):
        i1 = i0
        while i1 + 1 < len(words) and words[i1 + 1]['line'] == words[i0]['line']:
            i1 += 1
        seg = list(range(i0, i1 + 1))
        n = len(seg)
        best = [0.0] + [1e9] * n
        prev = [0] * (n + 1)
        for j in range(1, n + 1):
            for k in range(max(0, j - 4), j):
                g = seg[k:j]
                ws = [words[x]['w'] for x in g]
                text = ' '.join(ws)
                c = 0.0
                if any(re.search(r'[.,?!;:]$', w) for w in ws[:-1]):
                    continue                                  # punctuation only at the end of a caption
                c += max(0, len(text) - 15) ** 2 * 0.08
                c += {1: 2.5, 2: 0.3, 3: 0.0, 4: 0.9}[len(g)]
                last = norm(ws[-1])
                if j < n and last in ARTICLES:
                    c += 20
                elif j < n and last in PREPS:
                    c += 4
                if j < n and norm(words[seg[j]]['w']) in PREPS | ARTICLES:
                    c -= 0.6                                  # breaking before a function word reads naturally
                if len(g) == 1 and re.search(r'[.,?!;:]$', ws[-1]) and len(text) > 5:
                    c -= 2.0                                  # a single emphatic word before a pause is fine
                if j < n and (last, norm(words[seg[j]]['w'])) in BONDS:
                    c += 6
                span = words[g[-1]]['e'] - words[g[0]]['s']
                c += max(0, span - 2.2) * 4
                if best[k] + c < best[j]:
                    best[j], prev[j] = best[k] + c, k
        cuts, j = [], n
        while j > 0:
            cuts.append((prev[j], j)); j = prev[j]
        for k, j in reversed(cuts):
            out.append(seg[k:j])
        i0 = i1 + 1
    return out


def main():
    script = json.load(open(os.path.join(HERE, 'script.json')))
    hl = {norm(w): 'y' for w in script['highlight']['yellow']}
    hl.update({norm(w): 'r' for w in script['highlight']['red']})
    lines_dir = os.path.join(HERE, 'audio', 'vo', 'lines')
    provisional = False
    t = START
    LINES, WORDS, placement = [], [], []
    bloop = None
    for li, L in enumerate(script['lines']):
        f = os.path.join(lines_dir, L['id'] + '.json')
        if os.path.exists(f):
            d = json.load(open(f))
            words, dur, audio = d['words'], d['duration'], d['audio']
            lead = d.get('lead', words[0]['s'])     # silence before the first word in the clip
        else:
            words, dur = estimate(L['text'])
            audio, lead, provisional = None, words[0]['s'], True
        if L['id'] == 's5':
            # the Bloop plays alone before the last line
            bs = t
            be = bs + (BLOOP_SRC[1] - BLOOP_SRC[0])
            bloop = {'s': round(bs, 3), 'e': round(be, 3), 'src': BLOOP_SRC, 'peak': round(bs + (3.15 - BLOOP_SRC[0]), 3)}
            t = be + BLOOP_GAP_AFTER
        clip0 = t - lead                             # where the clip starts so its first word lands on t
        for w in words:
            WORDS.append({'w': w['w'], 's': round(clip0 + w['s'], 3), 'e': round(clip0 + w['e'], 3), 'line': li,
                          'hl': hl.get(norm(w['w']), '')})
        last_e = clip0 + words[-1]['e']
        LINES.append({'id': L['id'], 's': round(clip0 + words[0]['s'], 3), 'e': round(last_e, 3), 'text': L['text']})
        placement.append({'id': L['id'], 'audio': audio, 'at': round(clip0, 3), 'duration': dur})
        t = last_e + GAPS.get(L['id'], 0)
    cut = LINES[-1]['e'] + CUT_AFTER
    duration = cut + BLACK_TAIL
    caps = [{'s': WORDS[g[0]]['s'], 'e': WORDS[g[-1]]['e'], 'w': g} for g in group_captions(WORDS)]
    out = os.path.join(HERE, 'web', 'src', 'timeline.js')
    with open(out, 'w') as fh:
        fh.write('// Generated by tools/build_timeline.py from script.json and the narration\'s word timings. Do not edit by hand.\n')
        fh.write(f'export const PROVISIONAL = {json.dumps(provisional)};\n')
        fh.write(f'export const DURATION = {duration:.3f};\n')
        fh.write(f'export const CUT = {cut:.3f};\n')
        fh.write(f'export const BLOOP = {json.dumps(bloop)};\n')
        fh.write('export const LINES = ' + json.dumps(LINES, indent=1) + ';\n')
        fh.write('export const WORDS = ' + json.dumps(WORDS) + ';\n')
        fh.write('export const CAPTIONS = ' + json.dumps(caps) + ';\n')
    os.makedirs(os.path.join(HERE, 'audio', 'vo'), exist_ok=True)
    json.dump({'lines': placement, 'bloop': bloop, 'cut': round(cut, 3), 'duration': round(duration, 3), 'provisional': provisional},
              open(os.path.join(HERE, 'audio', 'vo', 'placement.json'), 'w'), indent=1)
    print(f"{'PROVISIONAL (estimated) ' if provisional else ''}timeline: {duration:.2f} s, cut at {cut:.2f}, bloop {bloop['s']:.2f}-{bloop['e']:.2f}")
    for L in LINES:
        print(f"  {L['id']} {L['s']:6.2f} - {L['e']:6.2f}  {L['text'][:60]}")
    for c in caps:
        print(f"  {c['s']:6.2f}  {' '.join(WORDS[i]['w'] for i in c['w'])}")


if __name__ == '__main__':
    main()
