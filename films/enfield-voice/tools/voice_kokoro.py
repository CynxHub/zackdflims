#!/usr/bin/env python3
"""Narration with the local neural voice Kokoro (no API key): one take per sentence, joined with the pauses
from data/script.json, so the pacing is designed rather than left to the model.

    ../../kit/.venv/bin/python tools/voice_kokoro.py [voice] [base_speed]

voice can be a blend such as "am_michael:0.7,bm_george:0.3". Writes audio/narration.raw.wav (mono 24 kHz)
and audio/narration.sentences.json (where each sentence starts and ends). Run tools/align.py next.
"""
import json
import os
import shutil
import sys
import tempfile

import numpy as np
import soundfile as sf

HERE = os.path.dirname(os.path.dirname(os.path.realpath(__file__)))
KIT = os.path.realpath(os.path.join(HERE, '..', '..', 'kit'))

from kokoro_onnx import EspeakConfig, Kokoro  # noqa: E402
import espeakng_loader  # noqa: E402

data = espeakng_loader.get_data_path()
if len(data) > 100:  # espeak-ng fails on long data paths
    short = os.path.join(tempfile.gettempdir(), 'kokoro-espeak-ng-data')
    if not os.path.exists(os.path.join(short, 'phontab')):
        shutil.rmtree(short, ignore_errors=True)
        shutil.copytree(data, short)
    data = short

voice_arg = sys.argv[1] if len(sys.argv) > 1 else 'am_michael'
base = float(sys.argv[2]) if len(sys.argv) > 2 else 1.0
out_name = sys.argv[3] if len(sys.argv) > 3 else 'narration'
k = Kokoro(os.path.join(KIT, 'models/kokoro-v1.0.onnx'), os.path.join(KIT, 'models/voices-v1.0.bin'),
           espeak_config=EspeakConfig(lib_path=espeakng_loader.get_library_path(), data_path=data))


def voice_style(arg):
    if ':' not in arg:
        return arg
    parts = [p.split(':') for p in arg.split(',')]
    total = sum(float(w) for _, w in parts)
    return sum(k.get_voice_style(v) * (float(w) / total) for v, w in parts)


style = voice_style(voice_arg)
script = json.load(open(os.path.join(HERE, 'data/script.json')))
LEAD = 0.30  # silence before the first word
sr = 24000
chunks = [np.zeros(int(LEAD * sr), np.float32)]
t = LEAD
meta = []
for s in script['sentences']:
    samples, sr = k.create(s.get('say', s['text']), voice=style, speed=s.get('speed', 1.0) * base, lang='en-us')
    samples = samples.astype(np.float32)
    a = np.abs(samples)
    idx = np.where(a > 0.008)[0]
    samples = samples[max(0, idx[0] - int(0.015 * sr)): idx[-1] + int(0.06 * sr)]
    # 6 ms fades so cut points never click
    f = int(0.006 * sr)
    samples[:f] *= np.linspace(0, 1, f)
    samples[-f:] *= np.linspace(1, 0, f)
    dur = len(samples) / sr
    meta.append({'id': s['id'], 'start': round(t, 3), 'end': round(t + dur, 3)})
    chunks.append(samples)
    pause = s.get('pause', 0.3)
    chunks.append(np.zeros(int(pause * sr), np.float32))
    t += dur + pause
vo = np.concatenate(chunks)
os.makedirs(os.path.join(HERE, 'audio'), exist_ok=True)
sf.write(os.path.join(HERE, f'audio/{out_name}.raw.wav'), vo, sr, subtype='PCM_16')
json.dump({'voice': voice_arg, 'engine': 'kokoro-v1.0', 'sr': sr, 'sentences': meta},
          open(os.path.join(HERE, f'audio/{out_name}.sentences.json'), 'w'), indent=1)
print(f'{voice_arg}: {len(vo) / sr:.2f} s')
for m in meta:
    print(f"  {m['id']}  {m['start']:6.2f} -> {m['end']:6.2f}  ({m['end'] - m['start']:.2f} s)")
