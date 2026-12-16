// Small, deterministic animation helpers. Everything is a pure function of time.
import * as THREE from 'three';

export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const range = (t, a, b) => clamp((t - a) / (b - a));
export const smooth = t => { t = clamp(t); return t * t * (3 - 2 * t); };
export const smoother = t => { t = clamp(t); return t * t * t * (t * (t * 6 - 15) + 10); };
export const easeOut = t => 1 - (1 - clamp(t)) ** 3;
export const easeIn = t => clamp(t) ** 3;
export const easeInOut = t => { t = clamp(t); return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2; };
export const easeOutExpo = t => { t = clamp(t); return t >= 1 ? 1 : 1 - 2 ** (-10 * t); };
export const easeInExpo = t => { t = clamp(t); return t <= 0 ? 0 : 2 ** (10 * t - 10); };

// keyframes: [[time, value(number|array)], ...]
export function kf(t, keys, ease = smooth) {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 0; i < keys.length - 1; i++) {
    const [t0, v0] = keys[i], [t1, v1] = keys[i + 1];
    if (t <= t1) {
      const k = ease((t - t0) / (t1 - t0));
      return Array.isArray(v0) ? v0.map((x, j) => lerp(x, v1[j], k)) : lerp(v0, v1, k);
    }
  }
  return keys[keys.length - 1][1];
}

// seeded random
export function rng(seed = 1) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

// smooth value noise in 1D (for camera drift), deterministic
const P = new Float32Array(512).map((_, i) => { const r = rng(1234 + i); return r() * 2 - 1; });
export function noise1(x) {
  const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f);
  const a = P[i & 511], b = P[(i + 1) & 511];
  return a + (b - a) * u;
}
// handheld / floating camera drift: returns [x, y, z] offsets in metres
export function drift(t, amp = 1, seed = 0, freq = 0.35) {
  return [0, 1, 2].map(k => (noise1(t * freq + seed * 17.3 + k * 41.7) * 0.7 + noise1(t * freq * 2.3 + seed * 5.1 + k * 13.1) * 0.3) * amp);
}

export const V3 = (x, y, z) => new THREE.Vector3(x, y, z);

export function cam(fov = 40, near = 0.05, far = 3000) {
  return new THREE.PerspectiveCamera(fov, 1080 / 1920, near, far);
}
export function place(c, pos, look, roll = 0) {
  c.position.set(pos[0], pos[1], pos[2]);
  const f = new THREE.Vector3(look[0] - pos[0], look[1] - pos[1], look[2] - pos[2]).normalize();
  const up = new THREE.Vector3(0, 1, 0);
  if (Math.abs(f.dot(up)) > 0.999) up.set(0, 0, -1);
  // roll around the forward axis
  if (roll) up.applyAxisAngle(f, roll);
  c.up.copy(up);
  c.lookAt(look[0], look[1], look[2]);
  c.updateMatrixWorld(true);
}
