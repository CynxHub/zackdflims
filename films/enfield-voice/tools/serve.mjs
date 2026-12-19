// Static server for the player (and the headless renderer). Loopback only; serves files inside this folder.
//   node tools/serve.mjs [port]   -> open http://127.0.0.1:8080/
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json',
  '.woff2': 'font/woff2', '.m4a': 'audio/mp4', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.mp4': 'video/mp4', '.png': 'image/png',
  '.bin': 'application/octet-stream', '.css': 'text/css', '.svg': 'image/svg+xml',
};

/** onPost(url, body) handles POSTs (the renderer streams frames this way) */
export function startServer({ port = 0, onPost } = {}) {
  const server = http.createServer((req, res) => {
    if (req.method === 'POST' && onPost) {
      const chunks = [];
      req.on('data', c => chunks.push(c));
      req.on('end', async () => {
        try { await onPost(req.url, Buffer.concat(chunks)); res.writeHead(200); res.end('ok'); }
        catch (e) { res.writeHead(500); res.end(String(e)); }
      });
      return;
    }
    let p;
    try { p = path.resolve(ROOT, '.' + path.posix.normalize('/' + decodeURIComponent(req.url.split('?')[0]))); } catch { res.writeHead(400); res.end(); return; }
    if (p.includes('\0') || (p !== ROOT && !p.startsWith(ROOT + path.sep))) { res.writeHead(403); res.end(); return; }
    if (p === ROOT || fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, 'index.html');
    fs.readFile(p, (e, d) => {
      if (e) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream', 'cache-control': 'no-cache' });
      res.end(d);
    });
  }).listen(port, '127.0.0.1');
  return new Promise((ok, fail) => { server.once('listening', () => ok(server)); server.once('error', fail); });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const s = await startServer({ port: Number(process.argv[2] || 8080) });
  console.log(`serving ${ROOT} at http://127.0.0.1:${s.address().port}/`);
}
