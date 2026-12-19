// Procedural textures, generated at load: no image files are used anywhere in the film.
import * as THREE from 'three';
import { fbm, vnoise, hash2, clamp, lerp, rng } from './util.js';

const cache = new Map();
function cached(key, make) {
  if (!cache.has(key)) cache.set(key, make());
  return cache.get(key);
}

function dataTex(size, data, { srgb = false, repeat = true } = {}) {
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

// height array (Float32, size*size, tileable) -> tangent-space normal map
function heightToNormal(h, size, strength = 2) {
  const d = new Uint8Array(size * size * 4);
  const at = (x, y) => h[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
    const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
    const l = Math.hypot(dx, dy, 1);
    const i = (y * size + x) * 4;
    d[i] = (-dx / l * 0.5 + 0.5) * 255;
    d[i + 1] = (dy / l * 0.5 + 0.5) * 255;
    d[i + 2] = (1 / l * 0.5 + 0.5) * 255;
    d[i + 3] = 255;
  }
  return dataTex(size, d);
}

function fill(size, fn) {
  const d = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const c = fn(x / size, y / size, x, y);
    const i = (y * size + x) * 4;
    d[i] = clamp(c[0]) * 255; d[i + 1] = clamp(c[1]) * 255; d[i + 2] = clamp(c[2]) * 255; d[i + 3] = (c[3] ?? 1) * 255;
  }
  return d;
}

// tileable cellular noise: returns [F1, F2, cellId]
function cellular(u, v, n, jitter = 0.85, stretch = 1) {
  const x = u * n, y = v * n;
  const xi = Math.floor(x), yi = Math.floor(y);
  let f1 = 9, f2 = 9, id = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const cx = xi + i, cy = yi + j;
    const wx = ((cx % n) + n) % n, wy = ((cy % n) + n) % n;
    const px = cx + 0.5 + (hash2(wx, wy) - 0.5) * jitter;
    const py = cy + 0.5 + (hash2(wx + 31, wy + 17) - 0.5) * jitter;
    const d = Math.hypot((x - px) / stretch, y - py);
    if (d < f1) { f2 = f1; f1 = d; id = hash2(wx * 3 + 1, wy * 7 + 2); } else if (d < f2) f2 = d;
  }
  return [f1, f2, id];
}

// RGBA noise for shaders: r = fbm, g = fine fbm, b = cellular edges, a = value noise
export const noiseTexture = () => cached('noise', () => {
  const S = 256;
  const d = fill(S, (u, v) => [fbm(u * 4, v * 4, 5, 4), fbm(u * 16, v * 16, 4, 16), 1 - cellular(u, v, 8)[0], vnoise(u * 32, v * 32, 32)]);
  return dataTex(S, d);
});

export const snowTextures = () => cached('snow', () => {
  const S = 512;
  const h = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S, v = y / S;
    // soft wind ripples + powder grain
    const rip = Math.sin((u * 6 + fbm(u * 3, v * 3, 3, 3) * 2.2) * Math.PI * 2) * 0.35;
    h[y * S + x] = fbm(u * 4, v * 4, 5, 4) * 0.9 + rip * 0.08 + vnoise(u * 180, v * 180, 180) * 0.1;
  }
  const normal = heightToNormal(h, S, 2.5);
  const d = fill(S, (u, v, x, y) => {
    const g = h[y * S + x];
    const b = 0.9 + g * 0.08;
    return [b * 0.95, b * 0.97, b, 1];
  });
  return { map: dataTex(S, d, { srgb: true }), normal };
});

// whitewashed cob / lime plaster
export const plasterTextures = (tint = [0.86, 0.83, 0.76], seed = 1) => cached('plaster' + seed + tint.join(), () => {
  const S = 512, R = rng(seed);
  const ox = R() * 50, oy = R() * 50;
  const h = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S, v = y / S;
    h[y * S + x] = fbm(u * 5 + ox, v * 5 + oy, 5, 0) * 1.4 + fbm(u * 40, v * 40, 3, 0) * 0.25;
  }
  const normal = heightToNormal(h, S, 3);
  const d = fill(S, (u, v, x, y) => {
    const stain = fbm(u * 3 + ox, v * 6 + oy, 4, 0);
    const damp = clamp((v - 0.72) * 3.0) * (0.6 + 0.4 * fbm(u * 9, v * 2, 3, 0)); // rising damp near the ground (v=1 bottom)
    const streak = Math.max(0, fbm(u * 30 + ox, v * 1.5, 3, 0) - 0.6) * 1.2;   // rain streaks
    let k = 0.92 + (h[y * S + x] - 0.6) * 0.12 - stain * 0.12 - streak * 0.3 - damp * 0.35;
    const c = [tint[0] * k, tint[1] * k, tint[2] * k];
    c[0] -= damp * 0.04; c[2] -= damp * 0.02; // greenish-brown damp
    return c;
  });
  return { map: dataTex(S, d, { srgb: true }), normal };
});

// random rubble stone wall (Devon red sandstone mixed with grey limestone)
export const stoneTextures = (seed = 2, red = 0.5) => cached('stone' + seed + red, () => {
  const S = 512, N = 9;
  const h = new Float32Array(S * S);
  const col = new Float32Array(S * S * 3);
  const palette = [[0.44, 0.30, 0.25], [0.48, 0.35, 0.28], [0.40, 0.38, 0.35], [0.46, 0.44, 0.40], [0.38, 0.31, 0.27], [0.50, 0.47, 0.42]];
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S, v = y / S;
    const [f1, f2, id] = cellular(u, v * 1.6 % 1, N, 0.9, 1.6);
    const edge = f2 - f1;
    const mortar = clamp(1 - edge / 0.12);
    const dome = clamp(edge * 4) ** 0.6;
    const grain = fbm(u * 24, v * 24, 4, 24);
    h[y * S + x] = dome * 0.9 + grain * 0.3 - mortar * 0.6;
    let pi = Math.floor(id * palette.length);
    if (id < red * 0.6) pi = Math.floor(id / (red * 0.6) * 2); // bias to red stones
    const pc = palette[pi];
    const lich = Math.max(0, fbm(u * 10 + 9, v * 10, 4, 10) - 0.58) * 2;
    const k = 0.82 + grain * 0.36;
    const m = 0.36 + grain * 0.12; // lime mortar
    const i = (y * S + x) * 3;
    col[i] = lerp(pc[0] * k + lich * 0.08, m, mortar);
    col[i + 1] = lerp(pc[1] * k + lich * 0.1, m * 0.98, mortar);
    col[i + 2] = lerp(pc[2] * k + lich * 0.04, m * 0.95, mortar);
  }
  const normal = heightToNormal(h, S, 5);
  const d = fill(S, (u, v, x, y) => { const i = (y * S + x) * 3; return [col[i], col[i + 1], col[i + 2]]; });
  return { map: dataTex(S, d, { srgb: true }), normal };
});

// weathered vertical planks (doors, gates, shutters)
export const woodTextures = (seed = 3, base = [0.30, 0.20, 0.13]) => cached('wood' + seed + base.join(), () => {
  const S = 512, planks = 6;
  const h = new Float32Array(S * S);
  const d = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S, v = y / S;
    const p = Math.floor(u * planks), pu = u * planks - p;
    const off = hash2(p, seed) * 10;
    const grain = Math.sin((pu * 22 + fbm(pu * 2 + off, v * 3, 4, 0) * 6) * Math.PI) * 0.5 + 0.5;
    const knots = Math.max(0, 1 - Math.hypot((pu - 0.5) * 3, ((v + off) % 1 - 0.5) * 6) * 1.5);
    const gap = clamp(1 - Math.min(pu, 1 - pu) / 0.03);
    const tone = 0.75 + hash2(p, seed + 5) * 0.35;
    const k = tone * (0.75 + grain * 0.25) * (1 - knots * 0.4) * (1 - gap * 0.85) * (0.85 + fbm(u * 8, v * 8, 3, 8) * 0.3);
    h[y * S + x] = grain * 0.3 - gap * 1.2 - knots * 0.2;
    const i = (y * S + x) * 4;
    d[i] = clamp(base[0] * k * 1.1) * 255; d[i + 1] = clamp(base[1] * k * 1.05) * 255; d[i + 2] = clamp(base[2] * k) * 255; d[i + 3] = 255;
  }
  return { map: dataTex(S, d, { srgb: true }), normal: heightToNormal(h, S, 3) };
});

// straw thatch, strands running down the roof (v)
export const thatchTextures = () => cached('thatch', () => {
  const S = 512;
  const h = new Float32Array(S * S);
  const d = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S, v = y / S;
    const s = vnoise(u * 220, v * 6, 0) * 0.6 + vnoise(u * 90, v * 3 + 7, 0) * 0.4;
    const course = Math.pow(((v * 9) % 1), 3);
    const k = 0.45 + s * 0.6 - course * 0.25;
    h[y * S + x] = s - course;
    const i = (y * S + x) * 4;
    d[i] = clamp(0.42 * k) * 255; d[i + 1] = clamp(0.33 * k) * 255; d[i + 2] = clamp(0.2 * k) * 255; d[i + 3] = 255;
  }
  return { map: dataTex(S, d, { srgb: true }), normal: heightToNormal(h, S, 3) };
});

// small-paned casement window: map (frames dark, panes glass) + emissive mask
export const windowTextures = (cols = 3, rows = 4, glow = [1.0, 0.62, 0.28]) => cached('win' + cols + rows + glow.join(), () => {
  const S = 256;
  const d = new Uint8Array(S * S * 4), e = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S, v = y / S;
    const fu = (u * cols) % 1, fv = (v * rows) % 1;
    const bar = Math.min(fu, 1 - fu, fv, 1 - fv) < 0.05 || u < 0.04 || u > 0.96 || v < 0.04 || v > 0.96;
    const i = (y * S + x) * 4;
    const n = fbm(u * 6, v * 6, 3, 0);
    // a curtain covers part of some windows: warm light shows through unevenly
    const curtain = 0.55 + 0.45 * Math.sin(u * 40 + n * 5) * 0.5 + 0.25;
    if (bar) { d[i] = 26; d[i + 1] = 22; d[i + 2] = 20; e[i] = e[i + 1] = e[i + 2] = 0; }
    else {
      d[i] = 30; d[i + 1] = 36; d[i + 2] = 44;
      const g = (0.55 + n * 0.6) * curtain * (1 - 0.35 * Math.abs(v - 0.55));
      e[i] = clamp(glow[0] * g) * 255; e[i + 1] = clamp(glow[1] * g) * 255; e[i + 2] = clamp(glow[2] * g) * 255;
    }
    d[i + 3] = e[i + 3] = 255;
  }
  return { map: dataTex(S, d, { srgb: true, repeat: false }), emissive: dataTex(S, e, { srgb: true, repeat: false }) };
});

// wool / tweed weave, grey-scale so a material colour can tint it
export const clothTextures = (kind = 'wool') => cached('cloth' + kind, () => {
  const S = 256;
  const h = new Float32Array(S * S);
  const d = new Uint8Array(S * S * 4);
  const f = kind === 'knit' ? 24 : 64;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S, v = y / S;
    let w;
    if (kind === 'knit') {
      const cu = (u * f) % 1, cv = (v * f * 0.7) % 1;
      w = Math.abs(Math.sin((cu + (Math.floor(u * f) % 2 ? cv : -cv) * 0.5) * Math.PI)) * 0.7 + 0.3;
    } else {
      const a = Math.sin(u * f * Math.PI * 2) * Math.sin(v * f * Math.PI * 2);
      w = 0.5 + 0.5 * a;
    }
    const fuzz = vnoise(u * 128, v * 128, 128) * 0.35 + fbm(u * 8, v * 8, 4, 8) * 0.4;
    h[y * S + x] = w * 0.6 + fuzz * 0.4;
    const k = 0.72 + w * 0.12 + fuzz * 0.25;
    const i = (y * S + x) * 4;
    d[i] = d[i + 1] = d[i + 2] = clamp(k) * 255; d[i + 3] = 255;
  }
  return { map: dataTex(S, d, { srgb: true }), normal: heightToNormal(h, S, kind === 'knit' ? 4 : 1.5) };
});

// skin detail: pores, freckles, blotches (grey-scale, tinted by material colour) + roughness
export const skinTextures = (seed = 5, age = 0.4) => cached('skin' + seed + age, () => {
  const S = 512;
  const h = new Float32Array(S * S);
  const d = new Uint8Array(S * S * 4), r = new Uint8Array(S * S * 4);
  const R = rng(seed); const ox = R() * 40, oy = R() * 40;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S, v = y / S;
    const pores = vnoise(u * 260 + ox, v * 260 + oy, 260);
    const blot = fbm(u * 6 + ox, v * 6 + oy, 4, 6);
    const fine = fbm(u * 40, v * 40, 3, 40);
    const wr = age * Math.max(0, Math.sin(v * 140 + fbm(u * 4, v * 4, 2, 4) * 8) - 0.6) * 1.5; // fine wrinkles
    h[y * S + x] = -pores * 0.6 + fine * 0.4 - wr;
    const k = 0.88 + fine * 0.1 - (pores > 0.82 ? 0.05 : 0) - wr * 0.08;
    const i = (y * S + x) * 4;
    d[i] = clamp(k + (blot - 0.5) * 0.08) * 255;
    d[i + 1] = clamp(k - (blot - 0.5) * 0.06) * 255;
    d[i + 2] = clamp(k - (blot - 0.5) * 0.08) * 255;
    d[i + 3] = 255;
    const rough = 0.5 + pores * 0.25 + (blot - 0.5) * 0.1;
    r[i] = r[i + 1] = r[i + 2] = clamp(rough) * 255; r[i + 3] = 255;
  }
  return { map: dataTex(S, d, { srgb: true }), normal: heightToNormal(h, S, 1.4), rough: dataTex(S, r) };
});

// hair / fur strands along v
export const hairTextures = () => cached('hair', () => {
  const S = 256;
  const h = new Float32Array(S * S);
  const d = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S, v = y / S;
    const s = vnoise(u * 120, v * 4, 0) * 0.7 + vnoise(u * 300, v * 9, 0) * 0.3;
    h[y * S + x] = s;
    const k = 0.55 + s * 0.6;
    const i = (y * S + x) * 4;
    d[i] = d[i + 1] = d[i + 2] = clamp(k) * 255; d[i + 3] = 255;
  }
  return { map: dataTex(S, d, { srgb: true }), normal: heightToNormal(h, S, 3) };
});

// tree bark
export const barkTextures = () => cached('bark', () => {
  const S = 256;
  const h = new Float32Array(S * S);
  const d = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S, v = y / S;
    const ridge = Math.abs(Math.sin((u * 14 + fbm(u * 3, v * 2, 4, 0) * 3) * Math.PI));
    const s = ridge * 0.7 + fbm(u * 20, v * 6, 3, 0) * 0.3;
    h[y * S + x] = s;
    const k = 0.4 + s * 0.5;
    const i = (y * S + x) * 4;
    d[i] = clamp(0.26 * k) * 255; d[i + 1] = clamp(0.23 * k) * 255; d[i + 2] = clamp(0.2 * k) * 255; d[i + 3] = 255;
  }
  return { map: dataTex(S, d, { srgb: true }), normal: heightToNormal(h, S, 4) };
});

// eye: iris + pupil + sclera veins, on a sphere's UV where u wraps around and v=0 is the front pole
export const eyeTexture = (iris = [0.33, 0.26, 0.18]) => cached('eye' + iris.join(), () => {
  const S = 256;
  const d = fill(S, (u, v) => {
    // map sphere uv (polar from the +Z axis after rotation) -> radial distance from front
    const r = v; // 0 front .. 1 back
    if (r < 0.07) return [0.02, 0.02, 0.02];
    if (r < 0.16) {
      const k = (r - 0.07) / 0.09;
      const fib = 0.75 + 0.25 * Math.sin(u * 120 + fbm(u * 20, r * 10, 3, 0) * 6);
      const ring = 1 - Math.pow(k, 4) * 0.6;
      return [iris[0] * fib * ring, iris[1] * fib * ring, iris[2] * fib * ring];
    }
    if (r < 0.175) return [0.12, 0.1, 0.09];
    const vein = Math.max(0, fbm(u * 30, r * 12, 4, 0) - 0.62) * (r - 0.17) * 2.5;
    return [0.86 - vein * 0.2, 0.8 - vein * 0.6, 0.76 - vein * 0.6];
  });
  const t = dataTex(S, d, { srgb: true, repeat: false });
  t.wrapS = THREE.RepeatWrapping;
  return t;
});

export function canvasTexture(canvas, srgb = true) {
  const t = new THREE.CanvasTexture(canvas);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}
