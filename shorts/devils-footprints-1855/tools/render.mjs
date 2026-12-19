// Headless renderer: serves dist/ on loopback, drives the film in Chromium (software WebGL),
// and either writes stills or pipes JPEG frames to ffmpeg, then muxes the soundtrack.
//   node tools/render.mjs stills 0.5,3.2,7 [outDir]       -> PNG stills (outDir default: stills/)
//   node tools/render.mjs video out.mp4 [fps=60] [from] [to] [--audio audio/soundtrack.wav]
//   node tools/render.mjs sheet out.jpg [fps]            -> contact sheet, one frame per shot
import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.woff2': 'font/woff2', '.m4a': 'audio/mp4', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.css': 'text/css' };
const server = http.createServer((req, res) => {
  let p;
  try { p = path.resolve(ROOT, '.' + path.posix.normalize('/' + decodeURIComponent(req.url.split('?')[0]))); } catch { res.writeHead(400); res.end(); return; }
  if (p.includes('\0') || (p !== ROOT && !p.startsWith(ROOT + path.sep))) { res.writeHead(403); res.end(); return; }
  fs.readFile(p, (e, d) => { if (e) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' }); res.end(d); });
}).listen(0, '127.0.0.1');
await new Promise((ok) => server.listening ? ok() : server.once('listening', ok));
const port = server.address().port;

const args = process.argv.slice(2);
const flag = (k, d) => { const i = args.indexOf(k); if (i < 0) return d; const v = args[i + 1]; args.splice(i, 2); return v; };
const master = path.resolve(ROOT, '..', 'audio', 'soundtrack.wav');
const audio = flag('--audio', fs.existsSync(master) ? master : path.resolve(ROOT, '..', 'public', 'audio', 'soundtrack.mp3'));
const scale = Number(flag('--scale', '1'));
const [mode, a, b, c, d] = args;

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-gpu-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1080, height: 1920 } });
page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/GPU stall|GL Driver/.test(m.text())) console.log('[page]', m.text()); });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto(`http://127.0.0.1:${port}/index.html?render=1&scale=${scale}`);
await page.waitForFunction(() => window.ready === true, null, { timeout: 180000 });
const dur = await page.evaluate(() => window.DURATION);
const grab = async (q) => Buffer.from((await page.evaluate((q) => window.frameJPEG(q), q)).split(',')[1], 'base64');

if (mode === 'stills') {
  const dir = b || 'stills';
  fs.mkdirSync(dir, { recursive: true });
  for (const t of a.split(',').map(Number)) {
    const t0 = Date.now();
    const st = await page.evaluate((t) => window.renderFrame(t), t);
    const png = Buffer.from((await page.evaluate(() => document.getElementById('out').toDataURL('image/png'))).split(',')[1], 'base64');
    fs.writeFileSync(path.join(dir, `t_${t.toFixed(2)}.png`), png);
    console.log(`still ${t.toFixed(2)}s  ${st ? st.shot : ''}  ${Date.now() - t0} ms`);
  }
} else if (mode === 'video') {
  const fps = Number(b || 60);
  const from = Number(c || 0), to = Math.min(Number(d || dur), dur);
  const n0 = Math.round(from * fps), n1 = Math.round(to * fps);
  const silent = a.replace(/\.mp4$/, '') + '.silent.mp4';
  const ff = spawn('ffmpeg', ['-y', '-v', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', '-',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '16', '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-r', String(fps), silent], { stdio: ['pipe', 'inherit', 'inherit'] });
  const T0 = Date.now();
  for (let n = n0; n < n1; n++) {
    await page.evaluate((t) => window.renderFrame(t), n / fps);
    const buf = await grab(0.96);
    if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once('drain', r));
    if ((n - n0) % 60 === 0) {
      const per = (Date.now() - T0) / (n - n0 + 1);
      console.log(`frame ${n}/${n1}  ${per.toFixed(0)} ms/frame  eta ${((n1 - n) * per / 60000).toFixed(1)} min`);
    }
  }
  ff.stdin.end();
  await new Promise((r) => ff.on('close', r));
  if (fs.existsSync(audio) && from === 0) {
    await new Promise((ok, fail) => {
      const m = spawn('ffmpeg', ['-y', '-v', 'error', '-i', silent, '-i', audio, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '256k',
        '-t', String(to), '-movflags', '+faststart', a], { stdio: 'inherit' });
      m.on('close', (code) => (code ? fail(new Error('mux failed')) : ok()));
    });
    fs.unlinkSync(silent);
    console.log('wrote', a);
  } else {
    fs.renameSync(silent, a);
    console.log('wrote', a, '(no soundtrack muxed)');
  }
} else if (mode === 'sheet') {
  const shots = await page.evaluate(() => (window.film ? null : null));
  console.log('use stills mode');
}
await browser.close();
server.close();
