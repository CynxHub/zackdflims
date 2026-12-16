"""Narration with ElevenLabs, with character-level timestamps from the API turned into word timings.

    ELEVENLABS_API_KEY=... python3 tools/tts_elevenlabs.py [--voice VOICE_ID] [--model eleven_multilingual_v2]

(Inside a Claude Code cloud session the proxy adds the key to requests for api.elevenlabs.io; any placeholder works.)
Writes audio/vo/lines/<id>.mp3 + <id>.json ({"audio", "duration", "lead", "words": [{"w", "s", "e"}]}),
then run tools/build_timeline.py and tools/mix.py. Each line is sent with the neighbouring lines as
previous_text / next_text so the delivery flows as one read. The default voice is one of ElevenLabs' stock
(premade) deep male narration voices: no real person's voice is cloned.
"""
import argparse, base64, json, os, subprocess, sys, urllib.request

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
API = 'https://api.elevenlabs.io/v1'
DEFAULT_VOICE = 'nPczCjzI2devNBz1zQrb'      # "Brian": premade, deep, narration
SETTINGS = {'stability': 0.38, 'similarity_boost': 0.8, 'style': 0.4, 'use_speaker_boost': True, 'speed': 1.08}


def call(path, body, key):
    req = urllib.request.Request(API + path, data=json.dumps(body).encode(), method='POST',
                                 headers={'xi-api-key': key, 'Content-Type': 'application/json', 'Accept': 'application/json'})
    with urllib.request.urlopen(req, timeout=120) as r:
        return json.load(r)


def words_from_alignment(text, al):
    """Group the API's per-character times into the script's whitespace-separated words."""
    chars, st, en = al['characters'], al['character_start_times_seconds'], al['character_end_times_seconds']
    joined = ''.join(chars)
    words, pos = [], 0
    for w in text.split():
        i = joined.find(w, pos)
        if i < 0:
            raise SystemExit(f'could not find "{w}" in the alignment')
        j = i + len(w)
        core = [k for k in range(i, j) if chars[k].isalnum()] or list(range(i, j))
        words.append({'w': w, 's': round(st[core[0]], 3), 'e': round(en[core[-1]], 3)})
        pos = j
    return words


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--voice', default=DEFAULT_VOICE)
    ap.add_argument('--model', default='eleven_multilingual_v2')
    a = ap.parse_args()
    key = os.environ.get('ELEVENLABS_API_KEY') or 'sk_' + '0' * 48
    script = json.load(open(os.path.join(HERE, 'script.json')))
    lines = script['lines']
    out = os.path.join(HERE, 'audio', 'vo', 'lines'); os.makedirs(out, exist_ok=True)
    for i, L in enumerate(lines):
        body = {'text': L['text'], 'model_id': a.model, 'voice_settings': SETTINGS,
                'previous_text': ' '.join(x['text'] for x in lines[:i]) or None,
                'next_text': lines[i + 1]['text'] if i + 1 < len(lines) else None}
        try:
            r = call(f'/text-to-speech/{a.voice}/with-timestamps?output_format=mp3_44100_192', body, key)
        except urllib.error.HTTPError as e:
            sys.exit(f'ElevenLabs refused the request ({e.code}): {e.read().decode()[:300]}')
        mp3 = os.path.join(out, L['id'] + '.mp3')
        open(mp3, 'wb').write(base64.b64decode(r['audio_base64']))
        dur = float(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', mp3],
                                   capture_output=True, text=True).stdout)
        words = words_from_alignment(L['text'], r['alignment'])
        json.dump({'audio': os.path.relpath(mp3, HERE), 'duration': round(dur, 3), 'lead': words[0]['s'],
                   'engine': f'ElevenLabs {a.model}, voice {a.voice}', 'words': words},
                  open(os.path.join(out, L['id'] + '.json'), 'w'), indent=1)
        print(L['id'], f'{dur:.2f}s', ' '.join(f"{w['w']}@{w['s']:.2f}" for w in words))


if __name__ == '__main__':
    main()
