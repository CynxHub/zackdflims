// Headless rendering with the preinstalled Chromium (software WebGL works; a GPU is faster).
//   node tools/render.mjs stills 1.5,6.8,14 [out_dir]          -> PNG stills of the film at those times
//   node tools/render.mjs video [out.mp4] [fps] [from] [to]    -> silent video, frames streamed raw to ffmpeg
//   node tools/render.mjs page 'dev.html?char=janet' out.png   -> screenshot of any page that sets window.devReady
//   node tools/render.mjs cues [audio/cues.json]               -> the edit's event times, for tools/sound.py
// Env: SCALE=0.75 renders the 3D at 75% of 1080x1920 (captions stay full resolution).
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { startServer } from './serve.mjs';

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(path.join(process.env.NODE_PATH || '/usr/local/lib/node_modules_global', 'playwright'))); }
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const W = 1080, H = 1920;
const [mode, a, b, c, d] = process.argv.slice(2);

let ff = null, pending = null;
const server = await startServer({
  onPost: async (url, body) => {
    if (url.startsWith('/__frame') && ff) {
      if (!ff.stdin.write(body)) await new Promise(r => ff.stdin.once('drain', r));
    } else if (url.startsWith('/__still') && pending) {
      await new Promise((ok, fail) => {
        const p = spawn('ffmpeg', ['-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-i', '-', pending], { stdio: ['pipe', 'inherit', 'inherit'] });
        p.on('close', code => code ? fail(new Error('ffmpeg ' + code)) : ok());
        p.stdin.end(body);
      });
    }
  },
});
const port = server.address().port;
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-gpu', '--disable-gpu-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1180, height: 2000 }, deviceScaleFactor: 1 });
page.on('console', m => { if (['error', 'warning'].includes(m.type())) console.log('[page]', m.text()); });
page.on('pageerror', e => console.log('[pageerror]', e.message));

const scale = process.env.SCALE || '1';
if (mode === 'page') {
  await page.goto(`http://127.0.0.1:${port}/${a}`);
  await page.waitForFunction(() => window.devReady === true, null, { timeout: 600000 });
  const el = await page.$('canvas#out') || await page.$('canvas');
  await el.screenshot({ path: b || 'page.png' });
  console.log('wrote', b || 'page.png');
} else {
  await page.goto(`http://127.0.0.1:${port}/index.html?render=1&scale=${scale}`);
  await page.waitForFunction(() => window.film && window.film.ready === true, null, { timeout: 900000 });
  const dur = await page.evaluate(() => window.film.duration);
  if (mode === 'cues') {
    const cues = await page.evaluate(() => window.film.cues());
    const out = a || path.join(ROOT, 'audio/cues.json');
    fs.writeFileSync(out, JSON.stringify(cues, null, 1));
    console.log('wrote', out);
  } else if (mode === 'stills') {
    const dir = b || path.join(ROOT, 'out/stills');
    fs.mkdirSync(dir, { recursive: true });
    for (const t of a.split(',').map(Number)) {
      const T0 = Date.now();
      pending = path.join(dir, `t_${t.toFixed(2).padStart(5, '0')}.png`);
      await page.evaluate(t => window.film.capture(t, '/__still'), t);
      console.log('still', t, `${Date.now() - T0} ms`, pending);
    }
  } else if (mode === 'video') {
    const out = a || path.join(ROOT, 'out/silent.mp4');
    const fps = Number(b || 60);
    const from = Number(c || 0), to = Math.min(Number(d || dur), dur);
    ff = spawn('ffmpeg', ['-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-framerate', String(fps), '-i', '-',
      '-c:v', 'libx264', '-preset', 'slow', '-crf', '16', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out], { stdio: ['pipe', 'inherit', 'inherit'] });
    const n0 = Math.round(from * fps), n1 = Math.round(to * fps);
    const T0 = Date.now();
    for (let n = n0; n < n1; n++) {
      await page.evaluate(t => window.film.capture(t, '/__frame'), n / fps);
      if ((n - n0) % 30 === 0) {
        const per = (Date.now() - T0) / (n - n0 + 1);
        console.log(`frame ${n}/${n1}  ${per.toFixed(0)} ms/frame  eta ${((n1 - n) * per / 60000).toFixed(1)} min`);
      }
    }
    ff.stdin.end();
    await new Promise(r => ff.on('close', r));
    console.log('wrote', out);
  }
}
await browser.close();
server.close();
