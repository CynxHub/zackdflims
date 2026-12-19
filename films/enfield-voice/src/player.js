// The preview player: live 3D playback locked to the audio clock, the rendered MP4, voice import with
// automatic caption and shot re-timing, and MP4 export in the browser (WebCodecs + mp4-muxer).
import { Film, W, H } from './main.js';
import { Muxer, ArrayBufferTarget } from 'mp4-muxer';

const $ = id => document.getElementById(id);
const ui = {
  stage: $('stage'), veil: $('veil'), bigPlay: $('bigPlay'), video: $('mp4'),
  play: $('play'), replay: $('replay'), seek: $('seek'), time: $('time'), fs: $('fs'),
  source: $('source'), quality: $('quality'),
  importAudio: $('importAudio'), importJson: $('importJson'), resetVoice: $('resetVoice'),
  exportBtn: $('export'), dl: $('dl'), prog: $('exportProg'), log: $('log'),
};
const log = (...a) => { ui.log.textContent = (ui.log.textContent + '\n' + a.join(' ')).trim().split('\n').slice(-8).join('\n'); };
const fmt = s => `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, '0')}`;

const audio = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'playback' });
const film = new Film({ scale: Number(ui.quality.value) });

const state = {
  mode: 'live',          // live | mp4
  playing: false,
  t: 0,                  // film time while paused
  startAt: 0,            // audio.currentTime at film time 0 while playing
  srcNode: null,
  mix: null,             // AudioBuffer that plays with the picture
  original: null,        // { words, mix } as generated
  bed: null,             // AudioBuffer: music + effects without the voice
  imported: null,        // { name, voice: AudioBuffer, json }
  exporting: false,
  dirty: true,
};

// ---------------- loading ----------------
async function fetchBuffer(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return audio.decodeAudioData(await r.arrayBuffer());
}

async function boot() {
  ui.stage.insertBefore(film.out, ui.veil);
  const words = await fetch('audio/narration.words.json').then(r => r.json());
  const mixP = fetchBuffer('audio/mix.m4a').catch(() => fetchBuffer('audio/mix.wav'));
  await film.init(words, m => { ui.veil.textContent = `Loading… ${m}`; });
  try {
    state.mix = await mixP;
  } catch (e) {
    log('No mixed soundtrack found (run npm run voice, npm run align, npm run sound). Playing silent.');
    state.mix = audio.createBuffer(2, Math.ceil(film.duration * audio.sampleRate), audio.sampleRate);
  }
  state.original = { words, mix: state.mix };
  fetchBuffer('audio/bed.m4a').catch(() => fetchBuffer('audio/bed.wav')).then(b => { state.bed = b; }).catch(() => log('audio/bed.* missing: imported voices will play without music.'));
  fetch('out/enfield-voice.mp4', { method: 'HEAD' }).then(r => {
    if (!r.ok) throw 0;
  }).catch(() => {
    ui.source.querySelector('option[value=mp4]').disabled = true;
    ui.dl.removeAttribute('href'); ui.dl.textContent = 'No rendered MP4 yet (npm run render)';
  });
  ui.seek.max = film.duration;
  ui.veil.style.display = 'none';
  ui.bigPlay.style.display = 'block';
  for (const b of [ui.play, ui.replay, ui.seek, ui.exportBtn]) b.disabled = false;
  if (!('VideoEncoder' in window)) { ui.exportBtn.disabled = true; ui.exportBtn.title = 'This browser has no WebCodecs encoder: use Chrome or Edge, or download the rendered MP4'; }
  requestAnimationFrame(loop);
}

// ---------------- transport ----------------
function now() {
  if (state.mode === 'mp4') return ui.video.currentTime;
  if (!state.playing) return state.t;
  // what the speakers are playing now, not what the audio thread has queued
  const lat = (audio.outputLatency || 0) + (audio.baseLatency || 0);
  return Math.max(0, audio.currentTime - lat - state.startAt);
}
function duration() { return state.mode === 'mp4' && ui.video.duration ? ui.video.duration : film.duration; }

async function play() {
  if (state.exporting) return;
  if (state.mode === 'mp4') { await ui.video.play(); return setPlaying(true); }
  await audio.resume();
  if (state.t >= film.duration - 0.02) state.t = 0;
  const src = audio.createBufferSource();
  src.buffer = state.mix;
  src.connect(audio.destination);
  // buffer offset state.t starts at context time `when`; now() subtracts the output latency
  const when = audio.currentTime + 0.05;
  src.start(when, state.t);
  state.startAt = when - state.t;
  state.srcNode = src;
  setPlaying(true);
}
function pause() {
  if (state.mode === 'mp4') { ui.video.pause(); return setPlaying(false); }
  state.t = Math.min(now(), film.duration);
  stopSource();
  setPlaying(false);
  state.dirty = true;
}
function stopSource() {
  if (state.srcNode) { try { state.srcNode.stop(); } catch { /* already stopped */ } state.srcNode.disconnect(); state.srcNode = null; }
}
function seek(t) {
  t = Math.max(0, Math.min(t, duration()));
  if (state.mode === 'mp4') { ui.video.currentTime = t; return; }
  const was = state.playing;
  if (was) stopSource();
  state.t = t;
  state.playing = false;
  state.dirty = true;
  if (was) play();
}
function setPlaying(p) {
  state.playing = p;
  ui.play.textContent = p ? '❚❚' : '▶';
  ui.play.setAttribute('aria-label', p ? 'Pause' : 'Play');
  ui.bigPlay.style.display = p ? 'none' : 'block';
}

function loop() {
  requestAnimationFrame(loop);
  if (state.exporting) return;
  let t = now();
  if (state.mode === 'live') {
    if (state.playing && t >= film.duration) { state.t = film.duration; stopSource(); setPlaying(false); t = film.duration; state.dirty = true; }
    if (state.playing || state.dirty) {
      film.draw(Math.min(t, film.duration - 1e-3));
      state.dirty = false;
    }
  } else if (ui.video.ended && state.playing) setPlaying(false);
  if (document.activeElement !== ui.seek) ui.seek.value = t;
  ui.time.textContent = `${fmt(t)} / ${fmt(duration())}`;
}

ui.play.onclick = () => (state.playing ? pause() : play());
ui.bigPlay.onclick = () => play();
ui.replay.onclick = () => { seek(0); if (!state.playing) play(); };
ui.seek.oninput = () => seek(Number(ui.seek.value));
ui.seek.onchange = () => ui.seek.blur();
ui.fs.onclick = () => {
  // the stage and the control bar go fullscreen together, so the controls stay outside the picture
  const el = $('stageWrap');
  if (document.fullscreenElement) document.exitFullscreen();
  else (el.requestFullscreen || el.webkitRequestFullscreen).call(el);
};
document.addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT' && e.target.type !== 'range') return;
  if (e.code === 'Space') { e.preventDefault(); state.playing ? pause() : play(); }
  if (e.key === 'f') ui.fs.click();
  if (e.key === 'ArrowLeft') seek(now() - 2);
  if (e.key === 'ArrowRight') seek(now() + 2);
});
ui.quality.onchange = () => { film.setScale(Number(ui.quality.value)); state.dirty = true; };
ui.source.onchange = () => {
  pause();
  const t = now();
  state.mode = ui.source.value;
  ui.video.style.display = state.mode === 'mp4' ? 'block' : 'none';
  film.out.style.display = state.mode === 'mp4' ? 'none' : 'block';
  if (state.mode === 'mp4') {
    if (!ui.video.src) ui.video.src = 'out/enfield-voice.mp4';
    ui.video.currentTime = t;
    if (state.imported) log('The MP4 has the original narration; switch to Live 3D to hear the imported voice.');
  } else { state.t = Math.min(t, film.duration); state.dirty = true; }
};
ui.video.onclick = () => (state.playing ? pause() : play());
ui.video.onloadedmetadata = () => { ui.seek.max = duration(); };

// ---------------- voice import: captions, shots and the music bed follow the new reading ----------------
const clean = w => w.toLowerCase().replace(/[^a-z0-9']/g, '');

/** align a sequence of timed words to the script's words (edit distance on the word text) */
function alignWords(template, timed) {
  const a = template.map(w => clean(w.w)), b = timed.map(w => clean(w.w));
  const n = a.length, m = b.length, D = Array.from({ length: n + 1 }, () => new Float32Array(m + 1)), P = Array.from({ length: n + 1 }, () => new Uint8Array(m + 1));
  for (let i = 1; i <= n; i++) { D[i][0] = i; P[i][0] = 1; }
  for (let j = 1; j <= m; j++) { D[0][j] = j; P[0][j] = 2; }
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) {
    const sub = D[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1), del = D[i - 1][j] + 1, ins = D[i][j - 1] + 1;
    if (sub <= del && sub <= ins) { D[i][j] = sub; P[i][j] = 0; } else if (del <= ins) { D[i][j] = del; P[i][j] = 1; } else { D[i][j] = ins; P[i][j] = 2; }
  }
  const match = new Array(n).fill(-1);
  for (let i = n, j = m; i > 0 || j > 0;) {
    const p = P[i][j];
    if (p === 0) { if (a[i - 1] === b[j - 1] || a[i - 1].length > 2) match[i - 1] = j - 1; i--; j--; } else if (p === 1) i--; else j--;
  }
  return match;
}

/** script words with new times; words with no match are placed between their matched neighbours */
function retimeTemplate(template, timesFor, duration, source) {
  const out = template.words.map((w, i) => ({ ...w, s: NaN, e: NaN, ...timesFor(i) }));
  const known = out.map((w, i) => (Number.isFinite(w.s) ? i : -1)).filter(i => i >= 0);
  if (!known.length) throw new Error('no words could be matched to the script');
  for (let i = 0; i < out.length; i++) {
    if (Number.isFinite(out[i].s)) continue;
    const p = known.filter(k => k < i).pop(), q = known.find(k => k > i);
    const ts = p === undefined ? Math.max(0, out[q].s - 0.3 * (q - i)) : q === undefined ? out[p].e + 0.25 * (i - p - 1) : out[p].e + (out[q].s - out[p].e) * (i - p) / (q - p + 1);
    out[i].s = ts; out[i].e = ts + 0.2;
  }
  for (let i = 1; i < out.length; i++) out[i].s = Math.max(out[i].s, out[i - 1].s + 0.02);
  for (let i = 0; i < out.length; i++) out[i].e = Math.max(out[i].s + 0.05, Math.min(out[i].e, i + 1 < out.length ? out[i + 1].s : Infinity));
  const sentences = template.sentences.map(se => {
    const ws = out.filter(w => w.sid === se.id);
    return { id: se.id, s: ws[0].s, e: ws[ws.length - 1].e };
  });
  return { duration, source, words: out, sentences };
}

/** ElevenLabs /with-timestamps JSON (character alignment) or a words JSON in this project's format */
function wordsFromJson(json) {
  if (Array.isArray(json.words) && json.words.length && 's' in json.words[0]) return json.words.map(w => ({ w: w.w, s: w.s, e: w.e }));
  if (Array.isArray(json.words) && json.words.length && 'start' in json.words[0]) return json.words.map(w => ({ w: w.word ?? w.text, s: w.start, e: w.end }));
  const al = json.alignment || json.normalized_alignment;
  if (al && al.characters) {
    const words = []; let cur = null;
    al.characters.forEach((ch, i) => {
      if (/\s/.test(ch)) { if (cur) words.push(cur); cur = null; return; }
      if (!cur) cur = { w: '', s: al.character_start_times_seconds[i], e: 0 };
      cur.w += ch; cur.e = al.character_end_times_seconds[i];
    });
    if (cur) words.push(cur);
    return words;
  }
  throw new Error('unrecognised timestamps JSON (expected ElevenLabs alignment or {words:[{w,s,e}]})');
}

/** no timestamps: find the sentences as the longest pauses, then spread each sentence's words like the reference reading */
function wordsFromAudio(buf, template) {
  const x = mono(buf), sr = buf.sampleRate, hop = Math.round(sr * 0.01);
  const frames = Math.floor(x.length / hop), env = new Float32Array(frames);
  for (let f = 0; f < frames; f++) { let s = 0; for (let i = f * hop; i < (f + 1) * hop; i++) s += x[i] * x[i]; env[f] = 10 * Math.log10(s / hop + 1e-12); }
  const sorted = Float32Array.from(env).sort();
  const floor = sorted[Math.floor(frames * 0.1)], peak = sorted[Math.floor(frames * 0.98)];
  const S = template.sentences, r0 = S[0].s, r1 = S.at(-1).e;
  // for one threshold: speech runs, then each expected sentence boundary takes the strongest pause near it (in order)
  const attempt = rel => {
    const thr = Math.max(floor + 10, peak - rel), on = [];
    let start = -1;
    for (let f = 0; f <= frames; f++) {
      if (f < frames && env[f] > thr) { if (start < 0) start = f; } else if (start >= 0) { if (f - start >= 6) on.push([start / 100, f / 100]); start = -1; }
    }
    if (on.length < 2) return null;
    const gaps = on.slice(1).map((o, i) => [on[i][1], o[0]]);
    const a0 = on[0][0], a1 = on.at(-1)[1], k = (a1 - a0) / (r1 - r0);
    const bounds = [a0];
    let prev = a0, found = 0;
    for (let j = 0; j < S.length - 1; j++) {
      const expect = a0 + ((S[j].e + S[j + 1].s) / 2 - r0) * k;
      let best = null;
      for (const g of gaps) {
        const c = (g[0] + g[1]) / 2;
        if (c <= prev + 0.5 || Math.abs(c - expect) > 2.5) continue;
        const sc = g[1] - g[0] - 0.12 * Math.abs(c - expect);
        if (!best || sc > best[0]) best = [sc, g];
      }
      const g = best ? best[1] : [expect, expect];
      if (best) found++;
      bounds.push(g[0], g[1]); prev = (g[0] + g[1]) / 2;
    }
    bounds.push(a1);
    // how well the sentence lengths match the reference reading's proportions
    const fit = S.reduce((acc, se, j) => acc + Math.log(Math.max(0.05, bounds[2 * j + 1] - bounds[2 * j]) / ((se.e - se.s) * k)) ** 2, 0);
    return { fit, bounds, found };
  };
  let best = null;
  for (let rel = 22; rel <= 40; rel += 2) { const r = attempt(rel); if (r && (!best || r.fit < best.fit)) best = r; }
  if (!best) throw new Error('no speech found in the audio');
  const { bounds } = best;
  const times = new Map();
  template.sentences.forEach((se, k) => {
    const a = bounds[2 * k], b = bounds[2 * k + 1], ref = se.e - se.s;
    template.words.forEach((w, i) => { if (w.sid === se.id) times.set(i, { s: a + (w.s - se.s) / ref * (b - a), e: a + (w.e - se.s) / ref * (b - a) }); });
  });
  return { times, method: `${best.found + 1} of ${S.length} sentences separated at their pauses, words spread like the reference reading` };
}

function mono(buf) {
  const out = new Float32Array(buf.length);
  for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < d.length; i++) out[i] += d[i] / buf.numberOfChannels; }
  return out;
}

/**
 * Time-warp the bed so its effects and music changes land where the new reading puts the words:
 * a piecewise-linear map (original time -> new time) through every word start, applied by overlap-add
 * of 43 ms grains, which keeps pitch.
 */
function warpBed(bed, mapPts, outLen) {
  const sr = bed.sampleRate, N = Math.round(outLen * sr), G = 2048, hop = 512;
  const win = new Float32Array(G).map((_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / G));
  const inv = t => { // new time -> original time
    let k = 0; while (k < mapPts.length - 2 && mapPts[k + 1][1] < t) k++;
    const [o0, n0] = mapPts[k], [o1, n1] = mapPts[k + 1];
    return n1 === n0 ? o0 : o0 + (t - n0) * (o1 - o0) / (n1 - n0);
  };
  const out = audio.createBuffer(bed.numberOfChannels, N, sr), norm = new Float32Array(N);
  for (let c = 0; c < bed.numberOfChannels; c++) {
    const src = bed.getChannelData(c), dst = out.getChannelData(c);
    for (let o = -G / 2; o < N; o += hop) {
      const center = Math.round(inv((o + G / 2) / sr) * sr), i0 = center - G / 2;
      for (let g = 0; g < G; g++) {
        const j = o + g, i = i0 + g;
        if (j < 0 || j >= N) continue;
        if (i >= 0 && i < src.length) dst[j] += src[i] * win[g];
        if (c === 0) norm[j] += win[g];
      }
    }
    for (let j = 0; j < N; j++) dst[j] /= Math.max(norm[j], 1e-3);
  }
  return out;
}

/** imported voice + warped bed, the bed ducked under the voice, the voice levelled like the generated narration */
function remix(voice, bed, words, origWords, newDuration) {
  const sr = audio.sampleRate, N = Math.round(newDuration * sr);
  const out = audio.createBuffer(2, N, sr);
  const v = mono(voice);
  // level: RMS while speaking -> -19 dBFS
  let s = 0, c = 0; for (const x of v) if (Math.abs(x) > 0.0056) { s += x * x; c++; }
  const gain = c ? 0.112 / Math.sqrt(s / c) : 1;
  // duck envelope (6 Hz follower)
  const a = Math.exp(-2 * Math.PI * 6 / sr), duck = new Float32Array(N); let e = 0;
  for (let i = 0; i < N; i++) { const x = i < v.length ? v[i] * gain : 0; e = a * e + (1 - a) * x * x; const lvl = 10 * Math.log10(e + 1e-12); duck[i] = 1 - 0.45 * Math.min(1, Math.max(0, (lvl + 40) / 15)); }
  let warped = null;
  if (bed) {
    const pts = [[0, 0]];
    origWords.words.forEach((w, i) => { const nw = words.words[i]; if (nw && w.s > pts.at(-1)[0] + 0.01 && nw.s > pts.at(-1)[1] + 0.01) pts.push([w.s, nw.s]); });
    const oEnd = origWords.sentences.at(-1).e, nEnd = words.sentences.at(-1).e;
    pts.push([oEnd, nEnd], [oEnd + 60, nEnd + 60]);
    warped = warpBed(bed, pts, newDuration);
  }
  for (let ch = 0; ch < 2; ch++) {
    const d = out.getChannelData(ch), vc = voice.getChannelData(Math.min(ch, voice.numberOfChannels - 1)), bc = warped ? warped.getChannelData(Math.min(ch, warped.numberOfChannels - 1)) : null;
    for (let i = 0; i < N; i++) {
      const x = (i < vc.length ? vc[i] * gain : 0) + (bc ? bc[i] * duck[i] : 0);
      d[i] = Math.max(-0.89, Math.min(0.89, x));
    }
  }
  return out;
}

async function applyImport() {
  const imp = state.imported;
  const tpl = state.original.words;
  let words, how;
  if (imp.json) {
    const timed = wordsFromJson(imp.json);
    const match = alignWords(tpl.words, timed);
    const hits = match.filter(m => m >= 0).length;
    words = retimeTemplate(tpl, i => (match[i] >= 0 ? { s: timed[match[i]].s, e: timed[match[i]].e } : {}), imp.voice.duration, `${imp.name} + timestamps`);
    how = `word timestamps from JSON (${hits}/${tpl.words.length} words matched to the script)`;
  } else {
    const { times, method } = wordsFromAudio(imp.voice, tpl);
    words = retimeTemplate(tpl, i => times.get(i) || {}, imp.voice.duration, `${imp.name} (auto)`);
    how = method;
  }
  pause();
  film.retime(words);
  state.mix = remix(imp.voice, state.bed, words, tpl, film.duration);
  ui.seek.max = film.duration;
  state.t = 0; state.dirty = true;
  ui.resetVoice.disabled = false;
  if (state.mode === 'mp4') { ui.source.value = 'live'; ui.source.onchange(); }
  log(`Imported ${imp.name}: ${how}. Captions and all ${film.shots.list.length} shots re-timed; film is now ${film.duration.toFixed(2)} s.`);
}

ui.importAudio.onchange = async () => {
  const f = ui.importAudio.files[0]; if (!f) return;
  try {
    const voice = await audio.decodeAudioData(await f.arrayBuffer());
    state.imported = { name: f.name, voice, json: state.imported?.pendingJson || null };
    await applyImport();
  } catch (e) { log('Import failed:', e.message); }
  ui.importAudio.value = '';
};
ui.importJson.onchange = async () => {
  const f = ui.importJson.files[0]; if (!f) return;
  try {
    const json = JSON.parse(await f.text());
    if (json.audio_base64 && !state.imported) {
      // ElevenLabs /with-timestamps returns the audio inside the JSON
      const bin = Uint8Array.from(atob(json.audio_base64), ch => ch.charCodeAt(0));
      state.imported = { name: f.name, voice: await audio.decodeAudioData(bin.buffer), json };
      await applyImport();
    } else if (state.imported) { state.imported.json = json; await applyImport(); }
    else { state.imported = { pendingJson: json }; log('Timestamps loaded: now import the matching audio file.'); }
  } catch (e) { log('Timestamps failed:', e.message); }
  ui.importJson.value = '';
};
ui.resetVoice.onclick = () => {
  pause();
  state.imported = null;
  film.retime(state.original.words);
  state.mix = state.original.mix;
  ui.seek.max = film.duration; state.t = 0; state.dirty = true;
  ui.resetVoice.disabled = true;
  log('Back to the generated narration.');
};

// ---------------- MP4 export in the browser ----------------
async function pickConfig(list, Ctor) {
  for (const cfg of list) { try { if ((await Ctor.isConfigSupported(cfg)).supported) return cfg; } catch { /* try the next */ } }
  return null;
}

ui.exportBtn.onclick = async () => {
  if (state.exporting) return;
  pause();
  const fps = 60, limit = Number(new URLSearchParams(location.search).get('exportSeconds')) || film.duration;
  const total = Math.round(Math.min(limit, film.duration) * fps);
  // H.264 first (plays everywhere); VP9 or AV1 in MP4 where the browser has no H.264 encoder
  const base = { width: W, height: H, bitrate: 14e6, framerate: fps };
  const vcfg = await pickConfig([
    ...['avc1.64002A', 'avc1.4D002A', 'avc1.42002A', 'avc1.640033'].map(codec => ({ ...base, codec, avc: { format: 'avc' } })),
    { ...base, codec: 'vp09.00.41.08' }, { ...base, codec: 'av01.0.09M.08' },
  ], window.VideoEncoder);
  if (!vcfg) return log('This browser cannot encode video at 1080×1920.');
  const vmux = vcfg.codec.startsWith('avc') ? 'avc' : vcfg.codec.startsWith('vp09') ? 'vp9' : 'av1';
  const mix = state.mix, sr = mix.sampleRate;
  const acfg = await pickConfig([{ codec: 'mp4a.40.2', sampleRate: sr, numberOfChannels: 2, bitrate: 192000 }, { codec: 'opus', sampleRate: 48000, numberOfChannels: 2, bitrate: 160000 }], window.AudioEncoder || { isConfigSupported: async () => ({ supported: false }) });
  const muxer = new Muxer({
    target: new ArrayBufferTarget(), fastStart: 'in-memory', firstTimestampBehavior: 'offset',
    video: { codec: vmux, width: W, height: H, frameRate: fps },
    ...(acfg ? { audio: { codec: acfg.codec === 'opus' ? 'opus' : 'aac', sampleRate: acfg.sampleRate, numberOfChannels: 2 } } : {}),
  });
  let failed = null;
  const venc = new VideoEncoder({ output: (c, m) => muxer.addVideoChunk(c, m), error: e => { failed = e; } });
  venc.configure(vcfg);
  state.exporting = true;
  for (const b of [ui.play, ui.replay, ui.seek, ui.exportBtn, ui.importAudio, ui.resetVoice]) b.disabled = true;
  ui.prog.hidden = false;
  const oldScale = Number(ui.quality.value);
  film.setScale(1);
  log(`Exporting ${total} frames (${vcfg.codec}${acfg ? ', ' + acfg.codec : ', no audio encoder'})…`);
  const t0 = performance.now();
  try {
    if (acfg) {
      const aenc = new AudioEncoder({ output: (c, m) => muxer.addAudioChunk(c, m), error: e => { failed = e; } });
      aenc.configure(acfg);
      // resample to 48 kHz for Opus if needed
      let buf = mix;
      if (acfg.sampleRate !== sr) {
        const off = new OfflineAudioContext(2, Math.ceil(mix.duration * acfg.sampleRate), acfg.sampleRate);
        const s = off.createBufferSource(); s.buffer = mix; s.connect(off.destination); s.start();
        buf = await off.startRendering();
      }
      const L = buf.getChannelData(0), R = buf.getChannelData(Math.min(1, buf.numberOfChannels - 1)), block = 4096;
      const aEnd = Math.min(buf.length, Math.round(total / fps * buf.sampleRate));
      for (let i = 0; i < aEnd; i += block) {
        const n = Math.min(block, aEnd - i), data = new Float32Array(n * 2);
        data.set(L.subarray(i, i + n), 0); data.set(R.subarray(i, i + n), n);
        const ad = new AudioData({ format: 'f32-planar', sampleRate: buf.sampleRate, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round(i / buf.sampleRate * 1e6), data });
        aenc.encode(ad); ad.close();
      }
      await aenc.flush(); aenc.close();
    }
    for (let i = 0; i < total; i++) {
      if (failed) throw failed;
      film.draw(i / fps);
      const frame = new VideoFrame(film.out, { timestamp: Math.round(i * 1e6 / fps), duration: Math.round(1e6 / fps) });
      venc.encode(frame, { keyFrame: i % (fps * 2) === 0 });
      frame.close();
      while (venc.encodeQueueSize > 6) await new Promise(r => setTimeout(r, 2));
      if (i % 10 === 0) {
        ui.prog.value = i / total;
        const el = (performance.now() - t0) / 1000;
        ui.time.textContent = `frame ${i}/${total} · ${Math.round(el / (i + 1) * (total - i - 1))} s left`;
        await new Promise(r => setTimeout(r, 0));
      }
    }
    await venc.flush(); venc.close();
    muxer.finalize();
    const url = URL.createObjectURL(new Blob([muxer.target.buffer], { type: 'video/mp4' }));
    ui.dl.href = url; ui.dl.download = 'enfield-voice.mp4'; ui.dl.textContent = 'Download exported MP4';
    ui.dl.click();
    log(`Export done in ${Math.round((performance.now() - t0) / 1000)} s (${(muxer.target.buffer.byteLength / 1e6).toFixed(1)} MB).`);
  } catch (e) {
    log('Export failed:', e.message || e);
  } finally {
    film.setScale(oldScale);
    state.exporting = false; state.dirty = true;
    ui.prog.hidden = true;
    for (const b of [ui.play, ui.replay, ui.seek, ui.exportBtn, ui.importAudio]) b.disabled = false;
    ui.resetVoice.disabled = !state.imported;
  }
};

window.player = { film, state, ui };  // for the console
boot().catch(e => { ui.veil.textContent = 'Could not start: ' + e.message; console.error(e); });
