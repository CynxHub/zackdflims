// Small math, easing, keyframe and noise helpers. Everything here is deterministic:
// a frame must look the same whether it is rendered live, scrubbed to, or exported.
import * as THREE from 'three';

export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (t) => { t = clamp(t); return t * t * (3 - 2 * t); };
export const smoother = (t) => { t = clamp(t); return t * t * t * (t * (t * 6 - 15) + 10); };
export const easeOut = (t) => 1 - (1 - clamp(t)) ** 3;
export const easeIn = (t) => clamp(t) ** 3;
export const easeInOut = (t) => { t = clamp(t); return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2; };
export const easeOutQuad = (t) => 1 - (1 - clamp(t)) ** 2;
export const range = (t, a, b) => clamp((t - a) / (b - a));
export const pulse = (t, a, b, fadeIn = 0.15, fadeOut = 0.15) =>
  Math.min(range(t, a, a + fadeIn), 1 - range(t, b - fadeOut, b));

// keyframes: [[time, value (number | array)], ...]
export function kf(t, keys, ease = smooth) {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 0; i < keys.length - 1; i++) {
    const [t0, v0] = keys[i], [t1, v1] = keys[i + 1];
    if (t <= t1) {
      const k = ease((t - t0) / Math.max(1e-6, t1 - t0));
      return Array.isArray(v0) ? v0.map((x, j) => lerp(x, v1[j], k)) : lerp(v0, v1, k);
    }
  }
  return keys[keys.length - 1][1];
}

// Catmull-Rom path through points [[x,y,z],...] at u in 0..1, with optional easing
export function pathAt(points, u) {
  const n = points.length - 1;
  const f = clamp(u) * n;
  const i = Math.min(n - 1, Math.floor(f));
  const t = f - i;
  const p0 = points[Math.max(0, i - 1)], p1 = points[i], p2 = points[i + 1], p3 = points[Math.min(n, i + 2)];
  const t2 = t * t, t3 = t2 * t;
  return p1.map((_, k) => 0.5 * ((2 * p1[k]) + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3));
}

// seeded PRNG
export function rng(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function hash1(n) { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }
export function hash2(x, y) { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123; return s - Math.floor(s); }

// 2D value noise, tileable when period is given
export function vnoise(x, y, period = 0) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const w = (i, j) => {
    let X = xi + i, Y = yi + j;
    if (period) { X = ((X % period) + period) % period; Y = ((Y % period) + period) % period; }
    return hash2(X, Y);
  };
  return lerp(lerp(w(0, 0), w(1, 0), u), lerp(w(0, 1), w(1, 1), u), v);
}
export function fbm(x, y, oct = 5, period = 0, lac = 2, gain = 0.5) {
  let a = 0.5, s = 0, n = 0, p = period;
  for (let i = 0; i < oct; i++) {
    s += a * vnoise(x, y, p); n += a;
    x *= lac; y *= lac; if (p) p *= lac; a *= gain;
  }
  return s / n;
}
// smooth 1D noise for camera wobble, flicker, breathing
export function noise1(t, seed = 0) {
  const i = Math.floor(t), f = t - i;
  const u = f * f * (3 - 2 * f);
  return lerp(hash1(i + seed * 17.13), hash1(i + 1 + seed * 17.13), u) * 2 - 1;
}
export function wobble(t, seed = 0, freq = 1) {
  return noise1(t * freq, seed) * 0.6 + noise1(t * freq * 2.3, seed + 3) * 0.3 + noise1(t * freq * 5.1, seed + 7) * 0.1;
}
// handheld camera offset [x,y,z] metres and roll radians
export function handheld(t, amp = 1, seed = 0) {
  return {
    pos: [wobble(t, seed, 0.7) * 0.012 * amp, wobble(t, seed + 1, 0.8) * 0.01 * amp, wobble(t, seed + 2, 0.6) * 0.008 * amp],
    rot: [wobble(t, seed + 4, 0.9) * 0.004 * amp, wobble(t, seed + 5, 0.8) * 0.005 * amp, wobble(t, seed + 6, 0.5) * 0.004 * amp],
  };
}
// candle / lantern flicker 0.75..1.1
export function flicker(t, seed = 0) {
  return 0.92 + noise1(t * 7, seed) * 0.08 + noise1(t * 19, seed + 2) * 0.05 + noise1(t * 2.3, seed + 5) * 0.05;
}

export const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
export const deg = (d) => (d * Math.PI) / 180;

// place a camera: position, look-at target, roll (radians), plus optional handheld
export function aim(camera, pos, target, roll = 0, hh = null) {
  camera.position.set(pos[0], pos[1], pos[2]);
  if (hh) camera.position.add(new THREE.Vector3(...hh.pos));
  camera.up.set(0, 1, 0);
  camera.lookAt(target[0], target[1], target[2]);
  if (roll || hh) {
    const r = roll + (hh ? hh.rot[2] : 0);
    camera.rotateZ(r);
    if (hh) { camera.rotateX(hh.rot[0]); camera.rotateY(hh.rot[1]); }
  }
  camera.updateMatrixWorld(true);
}

// merge an array of BufferGeometries that share attributes (position/normal/uv)
export function mergeGeoms(geoms) {
  let total = 0, totalIdx = 0;
  const hasUv = geoms.every((g) => g.attributes.uv);
  const hasColor = geoms.every((g) => g.attributes.color);
  for (const g of geoms) { total += g.attributes.position.count; totalIdx += g.index ? g.index.count : g.attributes.position.count; }
  const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3);
  const uv = hasUv ? new Float32Array(total * 2) : null;
  const col = hasColor ? new Float32Array(total * 3) : null;
  const idx = new Uint32Array(totalIdx);
  let vo = 0, io = 0;
  for (const g of geoms) {
    const n = g.attributes.position.count;
    pos.set(g.attributes.position.array, vo * 3);
    if (!g.attributes.normal) g.computeVertexNormals();
    nor.set(g.attributes.normal.array, vo * 3);
    if (uv) uv.set(g.attributes.uv.array, vo * 2);
    if (col) col.set(g.attributes.color.array, vo * 3);
    if (g.index) { const a = g.index.array; for (let i = 0; i < a.length; i++) idx[io + i] = a[i] + vo; io += a.length; }
    else { for (let i = 0; i < n; i++) idx[io + i] = vo + i; io += n; }
    vo += n;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  if (uv) out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (col) out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}

export function shadows(obj, cast = true, receive = true) {
  obj.traverse((o) => { if (o.isMesh) { o.castShadow = cast; o.receiveShadow = receive; } });
  return obj;
}
