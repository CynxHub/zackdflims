#!/usr/bin/env node
// Frame-exact renderer: loads web/index.html?render=1 in headless Chromium, calls renderAt(t) for every frame,
// captures the 1080x1920 stage (3D + captions + labels) and encodes it with ffmpeg.
//
//   node tools/render.cjs stills 0.3,2,6.5 [outdir]          PNG stills (default out/stills)
//   node tools/render.cjs video [fps] [workers] [from] [to]    silent video -> out/silent.mp4 (default 60 fps, 3 workers)
//
// Without a GPU, WebGL runs on SwiftShader (CPU). Workers render contiguous chunks in parallel, then the chunks
// are joined losslessly.
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path'), { spawn, execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const WEB = path.join(ROOT, 'web');
const OUT = path.join(ROOT, 'out');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.woff2': 'font/woff2', '.jpg': 'image/jpeg',
  '.png': 'image/png', '.m4a': 'audio/mp4', '.mp4': 'video/mp4', '.wav': 'audio/wav' };

function serve() {
  const srv = http.createServer((req, res) => {
    let p;
    try { p = path.resolve(WEB, '.' + path.posix.normalize('/' + decodeURIComponent(req.url.split('?')[0]))); } catch { res.writeHead(400); return res.end(); }
    if (p.includes('\0') || !(p === WEB || p.startsWith(WEB + path.sep))) { res.writeHead(403); return res.end(); }
    fs.readFile(p, (e, d) => {
      if (e) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' }); res.end(d);
    });
  }).listen(0, '127.0.0.1');
  return new Promise(ok => srv.once('listening', () => ok(srv)));
}

const GL_ARGS = process.env.GL === 'gpu' ? ['--enable-gpu', '--ignore-gpu-blocklist']
  : ['--use-gl=angle', '--use-angle=vulkan', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

async function openPage(port) {
  const browser = await chromium.launch({ args: GL_ARGS });
  const page = await browser.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') console.log('[page]', m.text()); });
  let failed = null;
  page.on('pageerror', e => { console.log('[pageerror]', e.message); failed = failed || e; });
  await page.goto(`http://127.0.0.1:${port}/index.html?render=1`);
  for (let i = 0; i < 600 && !(await page.evaluate(() => !!(window.renderAt && window.ready)).catch(() => false)); i++) {
    if (failed) { await browser.close(); throw new Error('page failed to load: ' + failed.message); }
    await new Promise(r => setTimeout(r, 200));
  }
  await page.evaluate(() => window.ready);
  return { browser, page };
}
const grab = (page) => page.screenshot({ clip: { x: 0, y: 0, width: 1080, height: 1920 }, type: 'png' });

async function stills(port, times, dir) {
  fs.mkdirSync(dir, { recursive: true });
  const { browser, page } = await openPage(port);
  for (const t of times) {
    const t0 = Date.now();
    const shot = await page.evaluate(t => { const i = window.renderAt(t); return window.SHOTS[i].name; }, t);
    const f = path.join(dir, `t_${t.toFixed(2)}.png`);
    fs.writeFileSync(f, await grab(page));
    console.log(`still ${t.toFixed(2)} (${shot}) ${Date.now() - t0} ms -> ${f}`);
  }
  await browser.close();
  // contact sheet of the stills, 270x480 each
  const files = times.map(t => path.join(dir, `t_${t.toFixed(2)}.png`));
  const inputs = files.flatMap(f => ['-i', f]);
  const filt = files.map((_, i) => `[${i}:v]scale=270:480[s${i}]`).join(';') + ';' + files.map((_, i) => `[s${i}]`).join('') + `hstack=inputs=${files.length}`;
  if (files.length > 1) execFileSync('ffmpeg', ['-y', '-v', 'error', ...inputs, '-filter_complex', filt, path.join(dir, 'sheet.png')]);
  else fs.copyFileSync(files[0], path.join(dir, 'sheet.png'));
}

async function chunk(port, fps, n0, n1, file, tag) {
  const { browser, page } = await openPage(port);
  const ff = spawn('ffmpeg', ['-y', '-v', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'png', '-i', '-',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '14', '-pix_fmt', 'yuv420p', '-g', String(fps), '-bf', '2', file], { stdio: ['pipe', 'inherit', 'inherit'] });
  const T0 = Date.now();
  for (let n = n0; n < n1; n++) {
    await page.evaluate(t => window.renderAt(t), n / fps);
    const buf = await grab(page);
    if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r));
    if ((n - n0) % 60 === 0) console.log(`[${tag}] frame ${n}/${n1} ${((Date.now() - T0) / (n - n0 + 1)).toFixed(0)} ms/frame`);
  }
  ff.stdin.end();
  await new Promise(r => ff.on('close', r));
  await browser.close();
}

async function video(port, fps, workers, from, to) {
  const probe = await openPage(port);
  const dur = await probe.page.evaluate(() => window.DURATION);
  await probe.browser.close();
  const n0 = Math.round((from || 0) * fps), n1 = Math.round(Math.min(to || dur, dur) * fps);
  const dir = path.join(OUT, 'chunks'); fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  const per = Math.ceil((n1 - n0) / workers);
  const jobs = [];
  for (let w = 0; w < workers; w++) {
    const a = n0 + w * per, b = Math.min(n1, a + per);
    if (a >= b) continue;
    jobs.push(chunk(port, fps, a, b, path.join(dir, `c${w}.mp4`), `w${w}`));
  }
  const T0 = Date.now();
  await Promise.all(jobs);
  const list = path.join(dir, 'list.txt');
  fs.writeFileSync(list, jobs.map((_, i) => `file 'c${i}.mp4'`).join('\n'));
  const out = path.join(OUT, 'silent.mp4');
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', out]);
  console.log(`rendered ${n1 - n0} frames in ${((Date.now() - T0) / 1000).toFixed(0)} s -> ${path.relative(ROOT, out)}`);
}

(async () => {
  const [mode, a, b, c, d] = process.argv.slice(2);
  const srv = await serve();
  const port = srv.address().port;
  try {
    if (mode === 'stills') await stills(port, a.split(',').map(Number), b || path.join(OUT, 'stills'));
    else if (mode === 'video') await video(port, Number(a || 60), Number(b || 3), Number(c || 0), d ? Number(d) : null);
    else console.log('usage: render.cjs stills <t,t,...> [dir] | video [fps] [workers] [from] [to]');
  } finally { srv.close(); }
})();
