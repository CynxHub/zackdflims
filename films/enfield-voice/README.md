# The Girl Who Spoke With a Dead Man's Voice

A 40-second vertical documentary short (1080×1920, 60 fps) about the Enfield poltergeist case, London 1977–79.
Everything is generated in this folder: the 3D characters, the house and its rooms, props, textures, lighting,
camera work, the narration, the captions, and the music and sound effects. No stock footage, samples or photos.

- `out/enfield-voice.mp4` is the finished film.
- `index.html` is the player and editor: live 3D playback, voice import with automatic re-timing, and MP4 export.

## Watch it, or play it live

```bash
npm ci                    # three.js, meshoptimizer, mp4-muxer
npm run serve             # then open http://127.0.0.1:8080/
```

The page plays the film live in the browser, rendering every frame in real time and locking it to the audio clock.
It can also play the rendered MP4. The play, pause, replay, seek and fullscreen controls sit under the frame, not on it.
Fullscreen takes the frame and its control bar together. Keys: space to play or pause, ← → to seek 2 s, f for fullscreen.

## How it is made

| Step | Command | What it does |
|---|---|---|
| Narration | `npm run voice` | Kokoro-82M, a local neural TTS model, reads `data/script.json` sentence by sentence. It uses a blend of two deep male voices, with per-line pace and pauses written for the tension curve. No browser speech synthesis is used. |
| Word timing | `npm run align` | Forced alignment: NVIDIA Parakeet (sherpa-onnx) transcribes the take with token times. The words are matched to the script by dynamic programming, then snapped to the audio's own onsets. Output: `audio/narration.words.json`. |
| Characters | `npm run characters` | Each person is built from signed-distance shapes: skull, face, eyes, lips, hair, 1970s clothing. The shapes are meshed with surface nets, simplified, and skinned to a skeleton with facial morphs. Output: `assets/characters`. |
| Edit | `src/film.js` | 16 shots across 5 sets. Every cut and camera move is tied to a narration word (`tl.at('deep')`), so a new reading re-cuts the film. |
| Sound | `npm run sound` | `tools/sound.py` synthesises everything: drone score, knocks, creaks, furniture scrapes, tape hiss, motor and mains hum, bass hits, breaths and the three final knocks. It reads the edit's cue times from `audio/cues.json` (`node tools/render.mjs cues`). The voice is EQ'd and compressed, and the music ducks under it, keeping the voice 12–28 LU above the bed. |
| Render | `npm run render` | Headless Chromium renders every frame at 1080×1920 and streams it to ffmpeg. It runs on software WebGL; a GPU is much faster. |

The post pipeline: physically based lights, HDR, bokeh depth of field, bloom, ACES tone mapping, grade, vignette, grain and
chromatic aberration.

### A different voice

- **ElevenLabs:** `npm run voice:elevenlabs` generates the script with a stock premade voice (no voice cloning), aligns it,
  and re-mixes. It needs a valid ElevenLabs API key. In a Claude Code cloud session, save it as a network secret for
  `api.elevenlabs.io`; elsewhere set `ELEVENLABS_API_KEY`. The key in this session's environment was rejected by
  ElevenLabs ("Invalid API key"), so the film uses the local Kokoro voice.
- **Any recording, in the player:** *Import voice…* takes a reading of the script. With ElevenLabs' `/with-timestamps` JSON,
  or with a `narration.words.json` from `npm run align -- your.wav`, the captions use exact word times. Without either,
  the sentences are found at their pauses and the words are spread like the reference reading; in tests this came within
  0.1 s. Captions, all 16 shots, and the time-warped music and effects bed follow the new timing.
- **Export:** *Export MP4 in browser* encodes the current version, including an imported voice, with WebCodecs
  (H.264, or VP9/AV1 where the browser has no H.264 encoder) and mp4-muxer.

## What is history and what is not

Every shot is labelled on screen:

- **DRAMATIZED RECONSTRUCTION**: staged scenes based on the family's and investigators' own accounts.
- **HISTORICAL REPORT**: things on record. A police officer (WPC Carolyn Heeps) signed a statement that she saw a chair
  move. Investigators logged many hours of tape. In a 1980 interview Janet said some events were faked.
- **VISUALIZATION OF AN UNPROVEN CLAIM**: the translucent old man, with "What the voice said about itself. Not evidence."
- **ILLUSTRATIVE GRAPHIC**: the waveform is "Not the actual recording". No real recording is reproduced or imitated, and
  the film never voices "Bill".
- **DOCUMENTED SKEPTICISM**: some SPR members (Anita Gregory, John Beloff) suspected the voice was produced by the girls.

The people are period types, not likenesses. The newspaper masthead is invented and marked as a reconstruction prop.

Background reading used to check the script:

- BBC Radio 4 programme by Rosalind Morris, 1978.
- Society for Psychical Research, *Psi Encyclopedia*: "Enfield Poltergeist".
- Wikipedia: "Enfield Poltergeist" and "Anita Gregory".
- Coverage of the voice's link to Bill Wilkins, the house's former occupant (died 1963).
- Skeptical reviews of the case's faked incidents.

## Limits

- The characters are procedural, not scanned or sculpted. They hold up in the low-key light, depth of field and
  mid-shots the film uses, but read as stylised in close-up.
- Software rendering takes about 2–5 s a frame, so the full 60 fps render is a long job without a GPU.
