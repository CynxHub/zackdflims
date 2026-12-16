// The player around the frame: play / pause / replay / scrub / fullscreen, live 3D or the rendered MP4.
// In live mode the audio element is the clock, so picture, captions and sound stay locked together.
export function startPlayer({ renderAt, ready, TL, shots, qs }) {
  const $ = (id) => document.getElementById(id);
  const stage = $('stage'), frame = $('frame'), viewer = $('viewer'), app = $('app');
  const playBtn = $('play'), scrub = $('scrub'), timeEl = $('time'), status = $('status'), big = $('bigplay');
  const video = $('mp4'), canvas = $('gl'), ov = $('ov');
  const D = TL.DURATION;
  const audio = new Audio();
  audio.preload = 'auto';
  audio.src = 'media/mix.mp3';
  let audioOK = true;
  audio.addEventListener('error', () => { audioOK = false; setStatus('No soundtrack found at web/media/mix.mp3: playing silently.', true); }, { once: true });
  video.src = 'media/the-terrifying-sound.mp4';
  let mode = 'live';
  let resume = null; try { resume = localStorage.getItem('bloop-t'); localStorage.removeItem('bloop-t'); } catch (e) {}
  let playing = false, clock0 = 0, t0 = 0, cur = parseFloat(qs.get('t') || resume || '0');
  let scrubbing = false;

  function setStatus(s, warn) { status.textContent = s; status.className = warn ? 'warn' : ''; }
  if (TL.PROVISIONAL) setStatus('Timing is provisional (estimated): the narration has not been generated yet.', true);

  // fit the 1080x1920 stage into the viewer
  function fit() {
    const r = viewer.getBoundingClientRect();
    const s = Math.min((r.height - 32) / 1920, (r.width - 32) / 1080);
    stage.style.transform = `scale(${s})`;
    frame.style.width = 1080 * s + 'px'; frame.style.height = 1920 * s + 'px';
  }
  addEventListener('resize', fit); fit();
  new ResizeObserver(fit).observe(viewer);

  const fmt = (t) => `${t.toFixed(2)} / ${D.toFixed(2)}`;
  function now() {
    if (mode === 'mp4') return video.currentTime;
    if (!playing) return cur;
    if (audioOK && !audio.paused) return audio.currentTime;
    return t0 + (performance.now() - clock0) / 1000;
  }
  function setPlaying(p) {
    playing = p;
    playBtn.querySelector('span').textContent = p ? 'Pause' : 'Play';
    playBtn.querySelector('svg').innerHTML = p ? '<path d="M6 4h4v16H6zM14 4h4v16h-4z"/>' : '<path d="M6 4l15 8-15 8z"/>';
    big.style.display = p ? 'none' : '';
  }
  function play() {
    if (cur >= D - 0.02) cur = 0;
    if (mode === 'mp4') { video.currentTime = cur; video.play(); setPlaying(true); return; }
    t0 = cur; clock0 = performance.now();
    if (audioOK) { audio.currentTime = cur; audio.play().catch(() => { audioOK = false; }); }
    setPlaying(true);
  }
  function pause() {
    cur = now();
    if (mode === 'mp4') video.pause(); else audio.pause();
    setPlaying(false);
  }
  function seek(t) {
    cur = Math.max(0, Math.min(D, t));
    if (mode === 'mp4') video.currentTime = cur;
    else { t0 = cur; clock0 = performance.now(); if (audioOK) audio.currentTime = cur; }
    if (!playing) draw(cur);
  }
  function draw(t) {
    if (mode === 'live') {
      const i = renderAt(Math.min(t, D - 1e-3));
      $('shotname').textContent = shots[i]?.name || '';
    }
    timeEl.textContent = fmt(t);
    if (!scrubbing) scrub.value = Math.round(t / D * 1000);
  }
  function loop() {
    if (playing) {
      const t = now();
      if (t >= D) { cur = D; pause(); draw(D); }
      else draw(t);
    }
    requestAnimationFrame(loop);
  }

  playBtn.onclick = () => (playing ? pause() : play());
  big.onclick = () => play();
  frame.onclick = () => (playing ? pause() : play());
  $('replay').onclick = () => { seek(0); play(); };
  $('fs').onclick = () => (document.fullscreenElement ? document.exitFullscreen() : app.requestFullscreen?.());
  scrub.oninput = () => { scrubbing = true; seek(scrub.value / 1000 * D); scrubbing = false; };
  document.querySelectorAll('#mode button').forEach(b => b.onclick = () => {
    const was = playing; if (playing) pause();
    mode = b.dataset.v;
    document.querySelectorAll('#mode button').forEach(x => x.setAttribute('aria-pressed', x === b));
    video.style.display = mode === 'mp4' ? 'block' : 'none';
    canvas.style.display = ov.style.display = mode === 'mp4' ? 'none' : '';
    if (mode === 'mp4') video.currentTime = cur; else draw(cur);
    if (was) play();
  });
  video.addEventListener('error', () => {
    const b = document.querySelector('#mode button[data-v="mp4"]'); b.disabled = true; b.title = 'No rendered MP4 in web/media yet';
    $('download').style.display = 'none';
  });
  document.querySelectorAll('#quality button').forEach(b => b.onclick = () => {
    try { localStorage.setItem('bloop-q', b.dataset.v); localStorage.setItem('bloop-t', now().toFixed(2)); } catch (e) {}
    const u = new URL(location.href);
    if (u.searchParams.has('q')) { u.searchParams.set('q', b.dataset.v); location.href = u.href; } else location.reload();
  });
  const q = String(window.QUALITY ?? (qs.get('q') || '1'));
  document.querySelectorAll('#quality button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === q));
  addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' && e.code !== 'Space') return;
    if (e.code === 'Space') { e.preventDefault(); playing ? pause() : play(); }
    else if (e.key === 'r' || e.key === 'R') { seek(0); play(); }
    else if (e.key === 'f' || e.key === 'F') $('fs').click();
    else if (e.key === 'ArrowRight') seek(now() + 1);
    else if (e.key === 'ArrowLeft') seek(now() - 1);
  });

  ready.then(() => { draw(cur); setPlaying(false); requestAnimationFrame(loop); if (qs.has('autoplay')) play(); });
}
