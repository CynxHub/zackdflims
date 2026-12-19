// Player: playback locked to the soundtrack's clock, scrubbing, fullscreen, quality, and an
// in-browser MP4 export (WebCodecs + mp4-muxer) that renders every frame offline at 1080x1920.
import { Film, W, H } from './film.js';
import { SHOTS } from './shots/index.js';

const qs = new URLSearchParams(location.search);
const out = document.getElementById('out');
const AUDIO_URL = './audio/soundtrack.mp3';

async function fonts() {
  const list = ['800 40px Montserrat', '600 20px Inter', '700 20px Inter', '500 20px Newsreader', '500 20px "JetBrains Mono"'];
  await Promise.all(list.map((f) => document.fonts.load(f).catch(() => null)));
}

// ---------- headless / still modes (used by tools/render.mjs) ----------
if (qs.has('render') || qs.has('t')) {
  document.body.style.cssText = 'margin:0;background:#000;display:block;padding:0';
  document.getElementById('panel').style.display = 'none';
  const wrap = document.getElementById('stageWrap');
  wrap.style.cssText = 'width:1080px;height:1920px;position:relative';
  document.getElementById('loading').remove();
  await fonts();
  const film = new Film(out, { scale: Number(qs.get('scale') || 1) });
  window.film = film;
  window.DURATION = film.duration;
  window.renderFrame = (t) => { film.renderFrame(t); return film.lastState; };
  window.frameJPEG = (q = 0.95) => out.toDataURL('image/jpeg', q);
  if (qs.has('t')) film.renderFrame(Number(qs.get('t')));
  window.ready = true;
} else {
  player();
}

async function player() {
  // asked early: inside a Claude artifact, saving a file goes through the page's downloads capability
  const dlCap = Promise.resolve().then(() => (window.claude?.use ? window.claude.use('downloads') : null)).catch(() => null);
  const $ = (id) => document.getElementById(id);
  const playB = $('play'), replayB = $('replay'), seek = $('seek'), timeL = $('time'), shotL = $('shotName');
  await fonts();
  const film = new Film(out, { scale: Number($('quality').value) });
  window.film = film;
  await film.prepare((p, name) => { $('loadBar').style.width = (p * 100).toFixed(0) + '%'; $('loadText').textContent = p < 1 ? `Building ${name}…` : 'Ready'; });
  $('loading').remove();

  const vid = $('vid');
  let mode = 'live';
  fetch('./film.mp4', { method: 'HEAD' }).then((r) => { if (r.ok) $('srcMp4').disabled = false; }).catch(() => {});
  const audio = new Audio(AUDIO_URL);
  audio.preload = 'auto';
  let playing = false, clock0 = 0, t = 0, audioOK = true;
  audio.addEventListener('error', () => { audioOK = false; $('status').textContent = 'Soundtrack not found: playing silently.'; });
  audio.addEventListener('ended', () => { playing = false; t = film.duration; playB.textContent = 'Play'; });

  const now = () => {
    if (!playing) return t;
    if (mode === 'mp4') return vid.currentTime;
    if (audioOK && !audio.paused) return audio.currentTime;
    return (performance.now() - clock0) / 1000;
  };
  const play = async () => {
    if (t >= film.duration - 0.05) t = 0;
    playing = true; playB.textContent = 'Pause';
    clock0 = performance.now() - t * 1000;
    if (mode === 'mp4') { vid.currentTime = t; try { await vid.play(); } catch { pause(); } return; }
    if (audioOK) { audio.currentTime = t; try { await audio.play(); } catch { audioOK = false; } }
  };
  const pause = () => { t = now(); playing = false; audio.pause(); vid.pause(); playB.textContent = 'Play'; };
  vid.addEventListener('ended', () => { playing = false; t = film.duration; playB.textContent = 'Play'; });
  playB.onclick = () => (playing ? pause() : play());
  replayB.onclick = () => { pause(); t = 0; play(); };
  seek.oninput = () => { const wasPlaying = playing; pause(); t = Number(seek.value); if (wasPlaying) play(); };
  $('fs').onclick = () => { const el = $('stageWrap'); if (document.fullscreenElement) document.exitFullscreen(); else el.requestFullscreen?.(); };
  $('mute').onclick = () => { audio.muted = vid.muted = !audio.muted; $('mute').textContent = audio.muted ? 'Sound off' : 'Sound on'; };
  $('quality').onchange = () => { film.setScale(Number($('quality').value)); };
  $('source').onchange = () => {
    pause(); mode = $('source').value;
    const mp4 = mode === 'mp4';
    if (mp4 && !vid.src) { vid.src = './film.mp4'; vid.muted = audio.muted; }
    vid.hidden = !mp4; out.hidden = mp4; $('quality').disabled = mp4;
  };
  window.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
    if (e.code === 'Space') { e.preventDefault(); playing ? pause() : play(); }
    if (e.key === 'f') $('fs').onclick();
    if (e.key === 'm') $('mute').onclick();
    if (e.key === 'ArrowRight') { t = Math.min(film.duration, now() + 1); if (playing) play(); }
    if (e.key === 'ArrowLeft') { t = Math.max(0, now() - 1); if (playing) play(); }
  });
  playB.disabled = replayB.disabled = false;

  let exporting = false;
  const loop = () => {
    if (!exporting) {
      const tt = Math.min(now(), film.duration);
      if (playing && tt >= film.duration) pause();
      if (mode === 'live') film.renderFrame(tt);
      else if (!playing && !vid.seeking && vid.readyState > 0 && Math.abs(vid.currentTime - tt) > 0.02) vid.currentTime = tt;
      seek.value = tt;
      timeL.textContent = `${tt.toFixed(2)} / ${film.duration.toFixed(2)}`;
      shotL.textContent = mode === 'live' ? (film.lastState ? SHOTS[film.lastState.i].name : '—') : (SHOTS.findLast((s) => s.start <= tt)?.name ?? '—');
    }
    requestAnimationFrame(loop);
  };
  loop();

  // ---------- MP4 export ----------
  $('export').onclick = async () => {
    if (exporting) return;
    if (!('VideoEncoder' in window)) { $('status').textContent = 'This browser has no WebCodecs: use tools/render.mjs instead.'; return; }
    pause(); exporting = true;
    $('export').disabled = true;
    const fps = Number($('fps').value);
    const prevScale = film.scale;
    try {
      film.setScale(1);
      const blob = await exportMP4(film, fps, (p, msg) => ($('status').textContent = msg || `Rendering ${(p * 100).toFixed(0)}%`));
      const name = 'the-night-the-devil-left-footprints.mp4', size = `${(blob.size / 1e6).toFixed(1)} MB`;
      // Inside a Claude artifact the frame blocks ordinary downloads; its downloads capability saves instead.
      const dl = await Promise.race([dlCap, new Promise((r) => setTimeout(() => r(null), 2000))]);
      $('dl').textContent = '';
      if (dl) {
        const b = document.createElement('button'); b.textContent = `Save MP4 (${size})`;
        b.onclick = async () => { try { await dl.save({ filename: name, data: blob }); } catch (e) { $('status').textContent = 'Save cancelled or refused.'; } };
        $('dl').append(b);
      } else {
        const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.textContent = 'Download MP4';
        $('dl').append(a, ` (${size})`);
      }
      $('status').textContent = 'Done.';
    } catch (e) {
      console.error(e); $('status').textContent = 'Export failed: ' + e.message;
    } finally {
      film.setScale(prevScale); exporting = false; $('export').disabled = false;
    }
  };
}

async function exportMP4(film, fps, progress) {
  const { Muxer, ArrayBufferTarget } = await import('mp4-muxer');
  // audio: decode the soundtrack, re-encode to AAC (or Opus where AAC encoding is unavailable)
  let audioBuf = null, aCodec = null;
  try {
    const ab = await (await fetch(AUDIO_URL)).arrayBuffer();
    audioBuf = await new AudioContext({ sampleRate: 48000 }).decodeAudioData(ab);
    for (const c of ['mp4a.40.2', 'opus']) {
      const s = await AudioEncoder.isConfigSupported({ codec: c, sampleRate: 48000, numberOfChannels: 2, bitrate: 192000 });
      if (s.supported) { aCodec = c; break; }
    }
  } catch { audioBuf = null; }
  let vCodec = null;
  for (const c of ['avc1.640033', 'avc1.64002A', 'avc1.4D0033']) {
    const s = await VideoEncoder.isConfigSupported({ codec: c, width: W, height: H, bitrate: 16e6, framerate: fps });
    if (s.supported) { vCodec = c; break; }
  }
  if (!vCodec) throw new Error('H.264 encoding is not supported by this browser');
  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target, fastStart: 'in-memory',
    video: { codec: 'avc', width: W, height: H, frameRate: fps },
    audio: audioBuf && aCodec ? { codec: aCodec === 'opus' ? 'opus' : 'aac', sampleRate: 48000, numberOfChannels: 2 } : undefined,
  });
  const venc = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: (e) => { throw e; } });
  venc.configure({ codec: vCodec, width: W, height: H, bitrate: 16e6, framerate: fps, avc: { format: 'avc' } });
  const n = Math.round(film.duration * fps);
  for (let i = 0; i < n; i++) {
    film.renderFrame(i / fps);
    const frame = new VideoFrame(film.out, { timestamp: Math.round(i * 1e6 / fps), duration: Math.round(1e6 / fps) });
    venc.encode(frame, { keyFrame: i % (fps * 2) === 0 });
    frame.close();
    if (venc.encodeQueueSize > 8) await new Promise((r) => setTimeout(r, 0));
    if (i % 10 === 0) { progress(i / n); await new Promise((r) => setTimeout(r, 0)); }
  }
  await venc.flush();
  if (audioBuf && aCodec) {
    progress(1, 'Encoding audio…');
    const aenc = new AudioEncoder({ output: (chunk, meta) => muxer.addAudioChunk(chunk, meta), error: (e) => { throw e; } });
    aenc.configure({ codec: aCodec, sampleRate: 48000, numberOfChannels: 2, bitrate: 192000 });
    const L = audioBuf.getChannelData(0), R = audioBuf.numberOfChannels > 1 ? audioBuf.getChannelData(1) : L;
    const total = Math.min(L.length, Math.round(film.duration * 48000));
    const block = 4800;
    for (let s = 0; s < total; s += block) {
      const len = Math.min(block, total - s);
      const data = new Float32Array(len * 2);
      data.set(L.subarray(s, s + len), 0); data.set(R.subarray(s, s + len), len);
      aenc.encode(new AudioData({ format: 'f32-planar', sampleRate: 48000, numberOfFrames: len, numberOfChannels: 2, timestamp: Math.round(s / 48000 * 1e6), data }));
    }
    await aenc.flush();
  }
  muxer.finalize();
  return new Blob([target.buffer], { type: 'video/mp4' });
}
