// Debug helper: render one frame with a JS snippet applied first.
//   node tools/probe.mjs <t> <out.png> [--scale s] [--js "code using film"]
import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => {
  const p = path.resolve(ROOT, '.' + path.posix.normalize('/' + decodeURIComponent(req.url.split('?')[0])));
  if (!p.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
  fs.readFile(p, (e, d) => { if (e) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' }); res.end(d); });
}).listen(0, '127.0.0.1');
await new Promise((ok) => server.once('listening', ok));
const args = process.argv.slice(2);
const flag = (k, d) => { const i = args.indexOf(k); if (i < 0) return d; const v = args[i + 1]; args.splice(i, 2); return v; };
const scale = flag('--scale', '0.5'); const js = flag('--js', '');
const [ts, out] = args;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1080, height: 1920 } });
page.on('console', (m) => console.log('[page]', m.text()));
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto(`http://127.0.0.1:${server.address().port}/index.html?render=1&scale=${scale}`);
await page.waitForFunction(() => window.ready === true, null, { timeout: 180000 });
const list = ts.split(',');
for (const t of list) {
  const r = await page.evaluate(([t, js]) => { window.renderFrame(t); let v = null; if (js) v = (new Function('film', 't', js))(window.film, t); window.renderFrame(t); return v; }, [Number(t), js]);
  if (r != null) console.log('js ->', JSON.stringify(r));
  const png = Buffer.from((await page.evaluate(() => document.getElementById('out').toDataURL('image/png'))).split(',')[1], 'base64');
  const o = list.length > 1 ? out.replace(/\.png$/, `_${t}.png`) : out;
  fs.writeFileSync(o, png);
}
await browser.close(); server.close();
