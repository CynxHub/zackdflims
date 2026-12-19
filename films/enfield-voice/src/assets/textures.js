// Procedural textures, painted on canvases at load: no image files.
// Each maker returns {map, normalMap?, roughnessMap?} ready for MeshStandardMaterial.
import * as THREE from 'three';
import { rng } from '../core/util.js';

const cache = new Map();
function memo(key, fn) { if (!cache.has(key)) cache.set(key, fn()); return cache.get(key); }

export function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function tex(c, { srgb = true, repeat = [1, 1], aniso = 8 } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); t.anisotropy = aniso;
  t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}
/** value noise field on a canvas-sized grid, tileable */
function noiseField(w, h, cell, seed) {
  const r = rng(seed), gw = Math.ceil(w / cell), gh = Math.ceil(h / cell);
  const G = new Float32Array(gw * gh).map(() => r());
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const fx = x / cell, fy = y / cell, ix = Math.floor(fx), iy = Math.floor(fy);
    let tx = fx - ix, ty = fy - iy; tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
    const a = G[(ix % gw) + gw * (iy % gh)], b = G[((ix + 1) % gw) + gw * (iy % gh)];
    const c = G[(ix % gw) + gw * ((iy + 1) % gh)], d = G[((ix + 1) % gw) + gw * ((iy + 1) % gh)];
    out[x + w * y] = (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty;
  }
  return out;
}
function fbmField(w, h, cells, seed) {
  const out = new Float32Array(w * h); let amp = 1, tot = 0;
  cells.forEach((c, i) => { const f = noiseField(w, h, c, seed + i * 31); for (let k = 0; k < out.length; k++) out[k] += f[k] * amp; tot += amp; amp *= 0.5; });
  for (let k = 0; k < out.length; k++) out[k] /= tot;
  return out;
}
/** a normal map from a height field (Sobel), tileable */
function normalFromHeight(H, w, h, strength = 2) {
  const c = canvas(w, h), g = c.getContext('2d'), img = g.createImageData(w, h);
  const at = (x, y) => H[((x + w) % w) + w * ((y + h) % h)];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = (at(x + 1, y) - at(x - 1, y)) * strength, dy = (at(x, y + 1) - at(x, y - 1)) * strength;
    const l = Math.hypot(dx, dy, 1), i = (x + w * y) * 4;
    img.data[i] = (-dx / l * 0.5 + 0.5) * 255; img.data[i + 1] = (dy / l * 0.5 + 0.5) * 255; img.data[i + 2] = (1 / l * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return c;
}
function grayCanvas(F, w, h, f = v => v) {
  const c = canvas(w, h), g = c.getContext('2d'), img = g.createImageData(w, h);
  for (let k = 0; k < F.length; k++) { const v = Math.max(0, Math.min(255, f(F[k]) * 255)); img.data[k * 4] = img.data[k * 4 + 1] = img.data[k * 4 + 2] = v; img.data[k * 4 + 3] = 255; }
  g.putImageData(img, 0, 0);
  return c;
}
function heightFromCanvas(c) {
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, H = new Float32Array(c.width * c.height);
  for (let k = 0; k < H.length; k++) H[k] = (d[k * 4] + d[k * 4 + 1] + d[k * 4 + 2]) / 765;
  return H;
}
const hsl = (h, s, l, a = 1) => `hsla(${h},${s}%,${l}%,${a})`;

// ---------------- exterior ----------------
export const brick = (repeat = [1, 1]) => memo('brick', () => {
  const W = 1024, H = 1024, c = canvas(W, H), g = c.getContext('2d'), r = rng(7);
  const hc = canvas(W, H), hg = hc.getContext('2d');
  g.fillStyle = '#8a8070'; g.fillRect(0, 0, W, H); hg.fillStyle = '#202020'; hg.fillRect(0, 0, W, H);
  const bw = 128, bh = 42, m = 5; // 215 x 65 mm bricks with 10 mm joints at ~0.6 px/mm
  for (let row = 0; row * bh < H; row++) {
    const off = (row % 2) * bw / 2;
    for (let x = -bw; x < W + bw; x += bw) {
      const hue = 8 + r() * 14, sat = 30 + r() * 25, lit = 26 + r() * 16;
      g.fillStyle = hsl(hue, sat, lit); g.fillRect(x + off + m / 2, row * bh + m / 2, bw - m, bh - m);
      // burnt ends, soot and fire marks
      if (r() < 0.25) { g.fillStyle = hsl(hue, sat, lit - 10, 0.5); g.fillRect(x + off + m / 2 + (r() < 0.5 ? 0 : bw * 0.6), row * bh + m / 2, bw * 0.4 - m, bh - m); }
      for (let k = 0; k < 14; k++) { g.fillStyle = hsl(hue + r() * 10, sat, lit + (r() - 0.5) * 14, 0.35); g.fillRect(x + off + m / 2 + r() * (bw - m - 6), row * bh + m / 2 + r() * (bh - m - 4), 4 + r() * 10, 2 + r() * 4); }
      hg.fillStyle = `rgb(${200 + r() * 40},${200 + r() * 40},${200 + r() * 40})`; hg.fillRect(x + off + m / 2 + 1, row * bh + m / 2 + 1, bw - m - 2, bh - m - 2);
    }
  }
  // grime streaks
  const n = fbmField(W, H, [256, 64, 16], 3);
  const img = g.getImageData(0, 0, W, H);
  for (let k = 0; k < n.length; k++) { const s = 0.75 + 0.4 * n[k]; img.data[k * 4] *= s; img.data[k * 4 + 1] *= s; img.data[k * 4 + 2] *= s; }
  g.putImageData(img, 0, 0);
  const hgt = heightFromCanvas(hc);
  const nn = fbmField(W, H, [8, 4], 11); for (let k = 0; k < hgt.length; k++) hgt[k] = hgt[k] * 0.85 + nn[k] * 0.15;
  return { map: tex(c, { repeat }), normalMap: tex(normalFromHeight(hgt, W, H, 3), { srgb: false, repeat }), roughnessMap: tex(grayCanvas(hgt, W, H, v => 0.95 - v * 0.15), { srgb: false, repeat }) };
});

export const pebbledash = () => memo('pebble', () => {
  const W = 512, H = 512, r = rng(3);
  const hgt = fbmField(W, H, [64, 16, 4, 2], 5);
  for (let k = 0; k < 9000; k++) { const x = (r() * W) | 0, y = (r() * H) | 0, s = 1 + (r() * 3) | 0; for (let dy = -s; dy <= s; dy++) for (let dx = -s; dx <= s; dx++) if (dx * dx + dy * dy <= s * s) { const i = ((x + dx + W) % W) + W * ((y + dy + H) % H); hgt[i] = Math.max(hgt[i], 0.6 + 0.4 * (1 - (dx * dx + dy * dy) / (s * s + 1))); } }
  const dirt = fbmField(W, H, [128, 32], 9);
  const c = canvas(W, H), g = c.getContext('2d'), img = g.createImageData(W, H);
  for (let k = 0; k < hgt.length; k++) { const v = 150 + hgt[k] * 70 - dirt[k] * 60; img.data[k * 4] = v; img.data[k * 4 + 1] = v * 0.96; img.data[k * 4 + 2] = v * 0.88; img.data[k * 4 + 3] = 255; }
  g.putImageData(img, 0, 0);
  return { map: tex(c), normalMap: tex(normalFromHeight(hgt, W, H, 6), { srgb: false }) };
});

export const roofTiles = () => memo('roof', () => {
  const W = 512, H = 512, c = canvas(W, H), g = c.getContext('2d'), r = rng(5), hc = canvas(W, H), hg = hc.getContext('2d');
  g.fillStyle = '#2a1a14'; g.fillRect(0, 0, W, H); hg.fillStyle = '#000'; hg.fillRect(0, 0, W, H);
  const tw = 64, th = 40;
  for (let row = 0; row * th < H + th; row++) for (let x = -tw; x < W + tw; x += tw) {
    const ox = x + (row % 2) * tw / 2, y = row * th;
    g.fillStyle = hsl(12 + r() * 10, 35 + r() * 15, 18 + r() * 10); g.fillRect(ox + 1, y, tw - 2, th + 8);
    const gr = hg.createLinearGradient(0, y, 0, y + th + 8); gr.addColorStop(0, '#333'); gr.addColorStop(1, '#eee');
    hg.fillStyle = gr; hg.fillRect(ox + 1, y, tw - 2, th + 8);
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(ox + 1, y + th + 4, tw - 2, 4);
    if (r() < 0.3) { g.fillStyle = 'rgba(60,70,40,0.25)'; g.beginPath(); g.arc(ox + r() * tw, y + th, 6 + r() * 10, 0, 7); g.fill(); } // moss
  }
  const hgt = heightFromCanvas(hc);
  return { map: tex(c), normalMap: tex(normalFromHeight(hgt, W, H, 4), { srgb: false }) };
});

export const asphalt = () => memo('asphalt', () => {
  const W = 512, H = 512;
  const hgt = fbmField(W, H, [32, 8, 2, 1], 21), wet = fbmField(W, H, [256, 96], 41);
  const c = canvas(W, H), g = c.getContext('2d'), img = g.createImageData(W, H);
  for (let k = 0; k < hgt.length; k++) { const v = 34 + hgt[k] * 40; img.data[k * 4] = v; img.data[k * 4 + 1] = v; img.data[k * 4 + 2] = v * 1.02; img.data[k * 4 + 3] = 255; }
  g.putImageData(img, 0, 0);
  return { map: tex(c), normalMap: tex(normalFromHeight(hgt, W, H, 3), { srgb: false }), roughnessMap: tex(grayCanvas(wet, W, H, v => v > 0.55 ? 0.12 : 0.75 - v * 0.3), { srgb: false }) };
});

export const paving = () => memo('paving', () => {
  const W = 512, H = 512, c = canvas(W, H), g = c.getContext('2d'), r = rng(13);
  const n = fbmField(W, H, [64, 16, 4], 17);
  const img = g.createImageData(W, H);
  for (let k = 0; k < n.length; k++) { const v = 95 + n[k] * 50; img.data[k * 4] = v; img.data[k * 4 + 1] = v * 0.98; img.data[k * 4 + 2] = v * 0.94; img.data[k * 4 + 3] = 255; }
  g.putImageData(img, 0, 0);
  g.strokeStyle = 'rgba(20,20,20,0.8)'; g.lineWidth = 3;
  for (let i = 0; i <= 2; i++) { g.beginPath(); g.moveTo(i * 256, 0); g.lineTo(i * 256, H); g.stroke(); g.beginPath(); g.moveTo(0, i * 256); g.lineTo(W, i * 256); g.stroke(); }
  for (let k = 0; k < 40; k++) { g.fillStyle = `rgba(0,0,0,${0.1 + r() * 0.15})`; g.beginPath(); g.arc(r() * W, r() * H, 2 + r() * 8, 0, 7); g.fill(); }
  return { map: tex(c), roughnessMap: tex(grayCanvas(n, W, H, v => 0.55 + v * 0.4), { srgb: false }) };
});

export const hedge = () => memo('hedge', () => {
  const W = 512, H = 512, c = canvas(W, H), g = c.getContext('2d'), r = rng(19), hc = canvas(W, H), hg = hc.getContext('2d');
  g.fillStyle = '#0c1408'; g.fillRect(0, 0, W, H); hg.fillStyle = '#000'; hg.fillRect(0, 0, W, H);
  for (let k = 0; k < 9000; k++) {
    const x = r() * W, y = r() * H, s = 3 + r() * 5, a = r() * 6.28;
    g.fillStyle = hsl(85 + r() * 30, 30 + r() * 30, 8 + r() * 16); g.save(); g.translate(x, y); g.rotate(a); g.beginPath(); g.ellipse(0, 0, s, s * 0.5, 0, 0, 7); g.fill(); g.restore();
    hg.fillStyle = `rgb(${120 + r() * 135 | 0},0,0)`; hg.save(); hg.translate(x, y); hg.rotate(a); hg.beginPath(); hg.ellipse(0, 0, s, s * 0.5, 0, 0, 7); hg.fill(); hg.restore();
  }
  const hgt = heightFromCanvas(hc);
  return { map: tex(c), normalMap: tex(normalFromHeight(hgt, W, H, 5), { srgb: false }) };
});

// ---------------- interiors ----------------
/** 1970s wallpapers: 'orange' (bold circles), 'trellis' (brown floral), 'pastel' (faded floral stripes) */
export const wallpaper = (kind) => memo('wp' + kind, () => {
  const W = 512, H = 512, c = canvas(W, H), g = c.getContext('2d'), r = rng(kind.length * 7);
  if (kind === 'orange') {
    g.fillStyle = '#c9a06a'; g.fillRect(0, 0, W, H);
    for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) {
      const cx = x * 256 + 128 + (y % 2) * 0, cy = y * 256 + 128;
      for (const [rad, col] of [[118, '#7a3a14'], [96, '#c8651e'], [72, '#e3a04a'], [48, '#8a4a1a'], [26, '#d9b47a']]) { g.fillStyle = col; g.beginPath(); g.arc(cx, cy, rad, 0, 7); g.fill(); }
      for (const [dx, dy] of [[-128, -128], [128, -128], [-128, 128], [128, 128]]) { g.fillStyle = '#5a2a10'; g.beginPath(); g.arc(cx + dx, cy + dy, 22, 0, 7); g.fill(); }
    }
  } else if (kind === 'trellis') {
    g.fillStyle = '#b39a72'; g.fillRect(0, 0, W, H);
    g.strokeStyle = '#6e5636'; g.lineWidth = 5;
    for (let i = -4; i < 8; i++) { g.beginPath(); g.moveTo(i * 128, 0); g.lineTo(i * 128 + 512, 512); g.stroke(); g.beginPath(); g.moveTo(i * 128, 512); g.lineTo(i * 128 + 512, 0); g.stroke(); }
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
      const cx = x * 128 + 64, cy = y * 128;
      for (let p = 0; p < 6; p++) { const a = p / 6 * 6.28; g.fillStyle = '#7d4a2a'; g.beginPath(); g.ellipse(cx + Math.cos(a) * 14, cy + Math.sin(a) * 14, 12, 7, a, 0, 7); g.fill(); }
      g.fillStyle = '#d9b46a'; g.beginPath(); g.arc(cx, cy, 8, 0, 7); g.fill();
      g.fillStyle = '#4e5a30'; g.beginPath(); g.ellipse(cx + 26, cy + 16, 14, 6, 0.6, 0, 7); g.fill(); g.beginPath(); g.ellipse(cx - 26, cy + 16, 14, 6, -0.6, 0, 7); g.fill();
    }
  } else { // pastel: faded pink and green floral stripes (girls' bedroom)
    g.fillStyle = '#d8c7b4'; g.fillRect(0, 0, W, H);
    for (let x = 0; x < W; x += 128) { g.fillStyle = 'rgba(190,140,130,0.35)'; g.fillRect(x + 40, 0, 48, H); g.fillStyle = 'rgba(120,140,110,0.4)'; g.fillRect(x + 36, 0, 3, H); g.fillRect(x + 89, 0, 3, H); }
    for (let y = 0; y < 8; y++) for (let x = 0; x < 4; x++) {
      const cx = x * 128 + 64, cy = y * 64 + (x % 2) * 32 + 16;
      for (let p = 0; p < 5; p++) { const a = p / 5 * 6.28; g.fillStyle = '#b06a6a'; g.beginPath(); g.arc(cx + Math.cos(a) * 7, cy + Math.sin(a) * 7, 6, 0, 7); g.fill(); }
      g.fillStyle = '#e8d29a'; g.beginPath(); g.arc(cx, cy, 4, 0, 7); g.fill();
    }
  }
  // age: yellowing, stains, slight paper texture
  const n = fbmField(W, H, [256, 64, 8], 77 + kind.length);
  const img = g.getImageData(0, 0, W, H);
  for (let k = 0; k < n.length; k++) { const s = 0.78 + 0.3 * n[k]; img.data[k * 4] *= s; img.data[k * 4 + 1] *= s * 0.98; img.data[k * 4 + 2] *= s * 0.92; }
  g.putImageData(img, 0, 0);
  void r;
  const hgt = fbmField(W, H, [4, 2], 3);
  return { map: tex(c), normalMap: tex(normalFromHeight(hgt, W, H, 1.2), { srgb: false }) };
});

export const carpet = (kind) => memo('carpet' + kind, () => {
  const W = 512, H = 512, c = canvas(W, H), g = c.getContext('2d'), r = rng(kind === 'swirl' ? 3 : 9);
  if (kind === 'swirl') { // patterned living-room carpet: paisley-ish swirls in rust, brown, gold
    g.fillStyle = '#5a2614'; g.fillRect(0, 0, W, H);
    for (let k = 0; k < 26; k++) {
      const x = r() * W, y = r() * H, s = 30 + r() * 40, a = r() * 6.28;
      for (const [dx, dy] of [[0, 0], [W, 0], [-W, 0], [0, H], [0, -H]]) {
        g.save(); g.translate(x + dx, y + dy); g.rotate(a);
        g.fillStyle = ['#8a3a18', '#c07a2a', '#3a1a0c', '#a65020'][k % 4];
        g.beginPath(); g.ellipse(0, 0, s, s * 0.55, 0, 0, 7); g.fill();
        g.fillStyle = '#2a1208'; g.beginPath(); g.ellipse(s * 0.3, 0, s * 0.35, s * 0.2, 0, 0, 7); g.fill();
        g.strokeStyle = '#d9a04a'; g.lineWidth = 3; g.beginPath(); g.arc(-s * 0.2, 0, s * 0.3, 0.5, 5); g.stroke();
        g.restore();
      }
    }
  } else { // plain bedroom carpet, faded green
    g.fillStyle = '#4a5034'; g.fillRect(0, 0, W, H);
  }
  const n = fbmField(W, H, [2, 1], 5), m = fbmField(W, H, [128, 32], 8);
  const img = g.getImageData(0, 0, W, H);
  for (let k = 0; k < n.length; k++) { const s = (0.7 + 0.5 * n[k]) * (0.85 + 0.3 * m[k]); img.data[k * 4] *= s; img.data[k * 4 + 1] *= s; img.data[k * 4 + 2] *= s; }
  g.putImageData(img, 0, 0);
  return { map: tex(c), normalMap: tex(normalFromHeight(n, W, H, 2), { srgb: false }) };
});

/** wood: 'boards' (floorboards), 'teak' (furniture veneer), 'dark' (stained) */
export const wood = (kind = 'teak') => memo('wood' + kind, () => {
  const W = 512, H = 512, c = canvas(W, H), g = c.getContext('2d'), img = g.createImageData(W, H);
  const n = fbmField(W, H, [128, 32, 8], kind.length * 5), m = fbmField(W, H, [16, 4], 99);
  const base = kind === 'dark' ? [58, 34, 20] : kind === 'boards' ? [110, 78, 50] : [128, 76, 40];
  const boardH = kind === 'boards' ? 64 : 1e9;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const k = x + W * y, board = Math.floor(y / boardH);
    const grain = Math.sin((y + n[k] * 90 + board * 37) * 0.35 + m[k] * 3) * 0.5 + 0.5;
    let s = 0.86 + 0.12 * grain + (n[k] - 0.5) * 0.22 + (board % 3) * 0.04;
    if (kind === 'boards' && y % boardH < 2) s *= 0.35;
    if (kind === 'boards' && (x + board * 173) % 400 < 2) s *= 0.4;
    img.data[k * 4] = base[0] * s; img.data[k * 4 + 1] = base[1] * s; img.data[k * 4 + 2] = base[2] * s; img.data[k * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return { map: tex(c), roughnessMap: tex(grayCanvas(n, W, H, v => kind === 'teak' ? 0.35 + v * 0.25 : 0.55 + v * 0.3), { srgb: false }) };
});

export const fabric = (kind) => memo('fab' + kind, () => {
  const W = 256, H = 256, c = canvas(W, H), g = c.getContext('2d'), r = rng(kind.length * 3);
  const cols = { candlewick: '#d9ccb4', velour: '#5a3a26', curtain: '#9a5a2a', floral: '#7a4a5a', bedspread2: '#b98a8a', tweedchair: '#6a5a40' };
  g.fillStyle = cols[kind] || '#888'; g.fillRect(0, 0, W, H);
  const hgt = new Float32Array(W * H);
  if (kind === 'candlewick' || kind === 'bedspread2') { // tufted rows
    for (let y = 8; y < H; y += 16) for (let x = 8 + ((y / 16) % 2) * 8; x < W; x += 16) { g.fillStyle = 'rgba(255,250,240,0.35)'; g.beginPath(); g.arc(x, y, 4.5, 0, 7); g.fill(); for (let dy = -5; dy <= 5; dy++) for (let dx = -5; dx <= 5; dx++) { const d = Math.hypot(dx, dy); if (d < 5) hgt[((x + dx + W) % W) + W * ((y + dy + H) % H)] = 1 - d / 5; } }
  } else if (kind === 'curtain' || kind === 'floral') { // bold 70s flowers
    for (let k = 0; k < 6; k++) {
      const x = (k % 3) * 85 + 40, y = Math.floor(k / 3) * 128 + 60 + (k % 2) * 30;
      for (let p = 0; p < 8; p++) { const a = p / 8 * 6.28; g.fillStyle = kind === 'curtain' ? '#d98a2a' : '#c9a0a0'; g.beginPath(); g.ellipse(x + Math.cos(a) * 20, y + Math.sin(a) * 20, 16, 8, a, 0, 7); g.fill(); }
      g.fillStyle = kind === 'curtain' ? '#5a2a10' : '#4a3040'; g.beginPath(); g.arc(x, y, 11, 0, 7); g.fill();
    }
  }
  const n = fbmField(W, H, [2, 1], 7 + kind.length);
  for (let k = 0; k < hgt.length; k++) hgt[k] = hgt[k] * 0.7 + n[k] * 0.3;
  const img = g.getImageData(0, 0, W, H);
  for (let k = 0; k < n.length; k++) { const s = 0.85 + 0.25 * n[k]; img.data[k * 4] *= s; img.data[k * 4 + 1] *= s; img.data[k * 4 + 2] *= s; }
  g.putImageData(img, 0, 0);
  void r;
  return { map: tex(c), normalMap: tex(normalFromHeight(hgt, W, H, 3), { srgb: false }) };
});

export const lace = () => memo('lace', () => {
  const W = 256, H = 256, c = canvas(W, H), g = c.getContext('2d');
  g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(0, 0, W, H);
  g.globalCompositeOperation = 'destination-out';
  for (let y = 0; y < H; y += 8) for (let x = 0; x < W; x += 8) { g.fillStyle = 'rgba(0,0,0,0.7)'; g.fillRect(x + 1, y + 1, 6, 6); }
  g.globalCompositeOperation = 'source-over';
  g.strokeStyle = 'rgba(255,255,255,0.8)'; g.lineWidth = 3;
  for (let k = 0; k < 4; k++) { const x = (k % 2) * 128 + 64, y = Math.floor(k / 2) * 128 + 64; for (let p = 0; p < 6; p++) { g.beginPath(); g.ellipse(x, y, 40, 14, p / 6 * Math.PI, 0, 7); g.stroke(); } }
  return { map: tex(c) };
});

export const leather = () => memo('leather', () => {
  const W = 256, H = 256;
  const hgt = fbmField(W, H, [6, 3, 1], 23);
  const c = canvas(W, H), g = c.getContext('2d'), img = g.createImageData(W, H);
  for (let k = 0; k < hgt.length; k++) { const v = 20 + hgt[k] * 18; img.data[k * 4] = v * 1.1; img.data[k * 4 + 1] = v * 0.85; img.data[k * 4 + 2] = v * 0.7; img.data[k * 4 + 3] = 255; }
  g.putImageData(img, 0, 0);
  return { map: tex(c), normalMap: tex(normalFromHeight(hgt, W, H, 4), { srgb: false }) };
});

export const brushed = () => memo('brushed', () => {
  const W = 256, H = 256, c = canvas(W, H), g = c.getContext('2d'), r = rng(31);
  g.fillStyle = '#9a9a9a'; g.fillRect(0, 0, W, H);
  for (let k = 0; k < 900; k++) { const v = 120 + r() * 90; g.strokeStyle = `rgba(${v},${v},${v},0.25)`; g.beginPath(); const y = r() * H; g.moveTo(0, y); g.lineTo(W, y + (r() - 0.5) * 2); g.stroke(); }
  return { map: tex(c), roughnessMap: tex(c, { srgb: false }) };
});

// ---------------- paper props ----------------
function paperBase(g, W, H, tint = [236, 228, 208]) {
  g.fillStyle = `rgb(${tint.join(',')})`; g.fillRect(0, 0, W, H);
  const n = fbmField(W, H, [64, 16, 4], W + H);
  const img = g.getImageData(0, 0, W, H);
  for (let k = 0; k < n.length; k++) { const s = 0.86 + 0.16 * n[k]; img.data[k * 4] *= s; img.data[k * 4 + 1] *= s; img.data[k * 4 + 2] *= s * 0.97; }
  g.putImageData(img, 0, 0);
}
/** an unbranded period newspaper page; the masthead is deliberately generic */
export const newspaper = () => memo('news', () => {
  const W = 768, H = 1024, c = canvas(W, H), g = c.getContext('2d'), r = rng(41);
  paperBase(g, W, H, [222, 214, 192]);
  g.fillStyle = '#151515';
  g.font = '700 70px Serif, serif'; g.textAlign = 'center'; g.fillText('THE EVENING NEWS-SHEET', W / 2, 92);
  g.fillRect(30, 110, W - 60, 4); g.fillRect(30, 120, W - 60, 1.5);
  g.font = '500 20px Serif, serif'; g.fillText('LONDON   ·   SEPTEMBER 1977   ·   RECONSTRUCTION PROP', W / 2, 145);
  g.font = '800 110px Cap, sans-serif'; g.fillText('POLTERGEIST?', W / 2, 270);
  g.font = '700 40px Serif, serif'; g.fillText('Family tell of furniture that moves', W / 2, 330);
  // photo block
  g.fillStyle = '#2b2b2b'; g.fillRect(40, 360, 420, 300);
  const gr = g.createRadialGradient(250, 500, 10, 250, 510, 220); gr.addColorStop(0, '#8a8a8a'); gr.addColorStop(1, '#202020'); g.fillStyle = gr; g.fillRect(48, 368, 404, 284);
  g.fillStyle = '#151515'; g.fillRect(170, 520, 160, 110); g.fillRect(190, 450, 20, 80); g.fillRect(290, 450, 20, 80); // a chair, dimly
  // columns of text
  g.fillStyle = 'rgba(20,20,20,0.75)';
  const lines = (x, y0, w, n) => { for (let i = 0; i < n; i++) { const lw = i % 9 === 8 ? w * (0.3 + r() * 0.4) : w * (0.9 + r() * 0.1); g.fillRect(x, y0 + i * 13, lw, 6); } };
  lines(480, 370, 250, 22); lines(40, 690, 330, 24); lines(400, 690, 330, 24);
  g.font = '700 26px Serif, serif'; g.textAlign = 'left'; g.fillStyle = '#151515'; g.fillText('Police called to house', 480, 360 - 8);
  return { map: tex(c, { repeat: [1, 1] }) };
});

/** a black-and-white print: kind 'room' | 'hall' | 'window' (generic, not real case photographs) */
export const photo = (kind) => memo('photo' + kind, () => {
  const W = 512, H = 384, c = canvas(W, H), g = c.getContext('2d'), r = rng(kind.length * 13);
  g.fillStyle = '#f2efe8'; g.fillRect(0, 0, W, H);
  const x0 = 18, y0 = 18, w = W - 36, h = H - 36;
  const gr = g.createLinearGradient(0, y0, 0, y0 + h); gr.addColorStop(0, '#3a3a3a'); gr.addColorStop(1, '#151515');
  g.fillStyle = gr; g.fillRect(x0, y0, w, h);
  if (kind === 'room') {
    g.fillStyle = '#5a5a5a'; g.fillRect(x0, y0 + h * 0.65, w, h * 0.35);
    g.fillStyle = '#1a1a1a'; g.fillRect(x0 + w * 0.55, y0 + h * 0.35, w * 0.25, h * 0.4); // a chest of drawers
    g.fillStyle = '#222'; g.fillRect(x0 + w * 0.15, y0 + h * 0.55, w * 0.18, h * 0.2);
    const fl = g.createRadialGradient(x0 + w * 0.3, y0 + h * 0.3, 5, x0 + w * 0.3, y0 + h * 0.3, 160); fl.addColorStop(0, 'rgba(255,255,255,0.55)'); fl.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = fl; g.fillRect(x0, y0, w, h);
  } else if (kind === 'hall') {
    g.fillStyle = '#6a6a6a'; g.beginPath(); g.moveTo(x0 + w * 0.35, y0); g.lineTo(x0 + w * 0.65, y0); g.lineTo(x0 + w, y0 + h); g.lineTo(x0, y0 + h); g.fill();
    g.fillStyle = '#222'; g.fillRect(x0 + w * 0.42, y0 + h * 0.15, w * 0.16, h * 0.45);
  } else {
    g.fillStyle = '#888'; g.fillRect(x0 + w * 0.3, y0 + h * 0.2, w * 0.4, h * 0.5);
    g.fillStyle = '#2a2a2a'; g.fillRect(x0 + w * 0.495, y0 + h * 0.2, 4, h * 0.5); g.fillRect(x0 + w * 0.3, y0 + h * 0.45, w * 0.4, 4);
  }
  const n = fbmField(W, H, [2, 1], 3);
  const img = g.getImageData(0, 0, W, H);
  for (let k = 0; k < n.length; k++) { const px = k % W, py = (k / W) | 0; if (px < x0 || py < y0 || px > x0 + w || py > y0 + h) continue; const s = 0.8 + 0.4 * n[k]; for (let ch = 0; ch < 3; ch++) img.data[k * 4 + ch] = Math.min(255, img.data[k * 4 + ch] * s); }
  g.putImageData(img, 0, 0);
  void r;
  return { map: tex(c) };
});

/** a tape box spine/lid label, handwritten-style with marker font fallback */
export const tapeLabel = (text, seed = 1) => memo('tape' + text, () => {
  const W = 256, H = 256, c = canvas(W, H), g = c.getContext('2d'), r = rng(seed);
  g.fillStyle = ['#c9b48a', '#d8d0bc', '#b8a070'][seed % 3]; g.fillRect(0, 0, W, H);
  g.fillStyle = '#efe9da'; g.fillRect(28, 60, W - 56, 110);
  g.fillStyle = '#1d2a5a'; g.font = 'italic 600 30px Serif, serif'; g.textAlign = 'center';
  g.save(); g.translate(W / 2, 108); g.rotate((r() - 0.5) * 0.08); g.fillText(text, 0, 0); g.restore();
  g.font = '500 18px Mono, monospace'; g.fillStyle = '#333'; g.fillText('5" · 3¾ ips', W / 2, 150);
  g.fillStyle = '#7a1a1a'; g.fillRect(0, 210, W, 14);
  return { map: tex(c) };
});

/** VU meter face */
export const vuFace = () => memo('vu', () => {
  const W = 256, H = 160, c = canvas(W, H), g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, '#f6e7b8'); gr.addColorStop(1, '#e4c98a');
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  g.strokeStyle = '#222'; g.lineWidth = 2; g.beginPath(); g.arc(W / 2, H * 1.15, H * 0.95, -Math.PI * 0.78, -Math.PI * 0.22); g.stroke();
  g.strokeStyle = '#b01010'; g.lineWidth = 5; g.beginPath(); g.arc(W / 2, H * 1.15, H * 0.95, -Math.PI * 0.36, -Math.PI * 0.22); g.stroke();
  g.fillStyle = '#222'; g.font = '700 18px Ui, sans-serif'; g.textAlign = 'center';
  for (let i = 0; i <= 6; i++) { const a = -Math.PI * 0.78 + i / 6 * Math.PI * 0.56; const x = W / 2 + Math.cos(a) * H * 1.06, y = H * 1.15 + Math.sin(a) * H * 1.06; g.fillText(['-20', '-10', '-7', '-5', '-3', '0', '+3'][i], x, y); }
  g.font = '700 28px Ui, sans-serif'; g.fillText('VU', W / 2, H * 0.78);
  return { map: tex(c, { repeat: [1, 1] }) };
});

export const glowSprite = () => memo('glow', () => {
  const S = 128, c = canvas(S, S), g = c.getContext('2d');
  const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.2, 'rgba(255,255,255,0.45)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.1)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, S, S);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
});
