#!/usr/bin/env python3
"""Narration from ElevenLabs instead of the local Kokoro voice, then the same alignment and mix.

    python3 tools/voice_elevenlabs.py [--voice NAME_OR_ID] [--model eleven_multilingual_v2]

The API key is never read or stored here: in a Claude Code cloud session the network proxy adds it to requests to
api.elevenlabs.io (save it as a network secret on the environment). Elsewhere, set ELEVENLABS_API_KEY.
It uses one of ElevenLabs' stock premade voices (no cloning of anyone's voice).

Each sentence is generated separately with its neighbours as context (so the delivery flows), and the script's
pauses are put between them. Writes audio/narration.raw.wav + narration.sentences.json, then runs
tools/align.py (forced word alignment), `node tools/render.mjs cues` and tools/sound.py, so captions, shots and
the mix all follow the new reading.
"""
import argparse
import base64
import json
import os
import subprocess
import sys
import tempfile
import urllib.request

import numpy as np

HERE = os.path.dirname(os.path.dirname(os.path.realpath(__file__)))
PY = os.path.realpath(os.path.join(HERE, '..', '..', 'kit', '.venv', 'bin', 'python'))
API = 'https://api.elevenlabs.io/v1'
SR = 24000
# deep, measured stock voices, in order of preference
PREFERRED = ['Daniel', 'George', 'Brian', 'Bill', 'Adam']


def call(path, body=None):
    headers = {'Content-Type': 'application/json', 'Accept': 'application/json'}
    if os.environ.get('ELEVENLABS_API_KEY'):
        headers['xi-api-key'] = os.environ['ELEVENLABS_API_KEY']
    req = urllib.request.Request(API + path, data=json.dumps(body).encode() if body else None, headers=headers, method='POST' if body else 'GET')
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        detail = e.read().decode(errors='replace')[:300]
        sys.exit(f'ElevenLabs {path}: HTTP {e.code} {detail}\n'
                 'A 401 means the key is missing or invalid: save a valid key for api.elevenlabs.io (or set ELEVENLABS_API_KEY).')


def pick_voice(arg):
    voices = call('/voices').get('voices', [])
    if arg:
        for v in voices:
            if arg in (v['voice_id'], v['name']) or v['name'].lower().startswith(arg.lower()):
                return v['voice_id'], v['name']
        return arg, arg
    premade = [v for v in voices if v.get('category') == 'premade']
    for name in PREFERRED:
        for v in premade:
            if v['name'].split()[0].lower() == name.lower():
                return v['voice_id'], v['name']
    if not premade:
        sys.exit('no premade voices available on this account; pass --voice')
    return premade[0]['voice_id'], premade[0]['name']


def decode(mp3_bytes):
    with tempfile.NamedTemporaryFile(suffix='.mp3') as f:
        f.write(mp3_bytes)
        f.flush()
        raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', f.name, '-ac', '1', '-ar', str(SR), '-f', 's16le', '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.int16).astype(np.float32) / 32768


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--voice', default=None, help='voice name or id (default: a deep premade voice)')
    ap.add_argument('--model', default='eleven_multilingual_v2')
    ap.add_argument('--no-mix', action='store_true', help='only write the narration and word timings')
    args = ap.parse_args()
    script = json.load(open(os.path.join(HERE, 'data/script.json')))
    sents = script['sentences']
    voice_id, name = pick_voice(args.voice)
    print(f'voice: {name} ({voice_id}), model {args.model}')

    out, spans, t = [np.zeros(int(0.3 * SR), np.float32)], [], 0.3
    for i, s in enumerate(sents):
        body = {
            'text': s.get('say', s['text']), 'model_id': args.model,
            # steady but not flat; a little style for the documentary weight
            'voice_settings': {'stability': 0.42, 'similarity_boost': 0.8, 'style': 0.3, 'use_speaker_boost': True,
                               'speed': max(0.85, min(1.1, s.get('speed', 1.0)))},
            'previous_text': ' '.join(x.get('say', x['text']) for x in sents[:i])[-400:] or None,
            'next_text': sents[i + 1].get('say', sents[i + 1]['text']) if i + 1 < len(sents) else None,
        }
        r = call(f'/text-to-speech/{voice_id}/with-timestamps?output_format=mp3_44100_128', body)
        a = decode(base64.b64decode(r['audio_base64']))
        # trim the take's own leading/trailing silence so the script's pauses are what you hear
        idx = np.nonzero(np.abs(a) > 0.01)[0]
        a = a[max(0, idx[0] - int(0.04 * SR)): idx[-1] + int(0.12 * SR)] if len(idx) else a
        spans.append({'id': s['id'], 'start': round(t, 3), 'end': round(t + len(a) / SR, 3)})
        out.append(a)
        t += len(a) / SR
        gap = np.zeros(int(s.get('pause', 0.5) * SR), np.float32)
        out.append(gap)
        t += len(gap) / SR
        print(f"  {s['id']}: {len(a) / SR:.2f} s")
    audio = np.concatenate(out)
    audio = audio / max(1e-6, np.abs(audio).max()) * 0.89
    import soundfile as sf
    sf.write(os.path.join(HERE, 'audio/narration.raw.wav'), audio, SR, subtype='PCM_16')
    json.dump({'voice': f'ElevenLabs {name}', 'sentences': spans}, open(os.path.join(HERE, 'audio/narration.sentences.json'), 'w'), indent=1)
    print(f'wrote audio/narration.raw.wav ({len(audio) / SR:.2f} s)')

    subprocess.run([PY, os.path.join(HERE, 'tools/align.py')], check=True)
    if not args.no_mix:
        env = dict(os.environ, SCALE='0.5', NODE_PATH=os.environ.get('NODE_PATH', '/usr/local/lib/node_modules_global'))
        subprocess.run(['node', os.path.join(HERE, 'tools/render.mjs'), 'cues'], check=True, env=env)
        subprocess.run([PY, os.path.join(HERE, 'tools/sound.py')], check=True)


if __name__ == '__main__':
    main()
