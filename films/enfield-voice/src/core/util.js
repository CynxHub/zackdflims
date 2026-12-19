// Small deterministic helpers shared by every shot. Nothing here may depend on wall-clock time:
// a frame at time t must look the same whether it is rendered first, last or alone.
import * as THREE from 'three';

export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = t => { t = clamp(t); return t * t * (3 - 2 * t); };
export const smoother = t => { t = clamp(t); return t * t * t * (t * (t * 6 - 15) + 10); };
export const easeOut = t => 1 - Math.pow(1 - clamp(t), 3);
export const easeIn = t => Math.pow(clamp(t), 3);
export const easeInOut = t => { t = clamp(t); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
/** 0..1 progress of t through [a, b] */
export const range = (t, a, b) => clamp((t - a) / (b - a));
/** a pulse that rises over [a, a+up], holds, falls over [b-down, b] */
export const pulse = (t, a, b, up = 0.1, down = 0.1) => Math.min(smooth((t - a) / up), smooth((b - t) / down));

/** keyframes: kf(t, [[t0, v0], [t1, v1], ...], ease) ; v may be number or array */
export function kf(t, keys, ease = smoother) {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 0; i < keys.length - 1; i++) {
    const [ta, va] = keys[i], [tb, vb] = keys[i + 1];
    if (t <= tb) {
      const u = ease((t - ta) / (tb - ta));
      return Array.isArray(va) ? va.map((x, j) => lerp(x, vb[j], u)) : lerp(va, vb, u);
    }
  }
  return keys[keys.length - 1][1];
}

// hash-based value noise, deterministic
export function hash(n) { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }
export function noise1(x) {
  const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f);
  return lerp(hash(i), hash(i + 1), u) * 2 - 1;
}
/** fractal 1D noise, roughly -1..1 */
export function fbm1(x, oct = 3) {
  let a = 0, amp = 0.5, f = 1, n = 0;
  for (let i = 0; i < oct; i++) { a += amp * noise1(x * f + i * 17.3); n += amp; amp *= 0.5; f *= 2.03; }
  return a / n;
}
/** handheld camera drift: returns [x, y, z] offsets */
export function handheld(t, amt = 1, speed = 1) {
  return [fbm1(t * 0.9 * speed + 3.1) * amt, fbm1(t * 0.8 * speed + 9.7) * amt, fbm1(t * 0.6 * speed + 21.4) * amt * 0.5];
}

export function rng(seed = 1) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

export function cam(fov = 35, near = 0.05, far = 200) {
  return new THREE.PerspectiveCamera(fov, 9 / 16, near, far);
}
const _v = new THREE.Vector3();
/** place a camera at pos looking at look, with optional roll (radians) */
export function place(camera, pos, look, roll = 0) {
  camera.position.set(pos[0], pos[1], pos[2]);
  camera.up.set(0, 1, 0);
  camera.lookAt(_v.set(look[0], look[1], look[2]));
  if (roll) camera.rotateZ(roll);
  camera.updateMatrixWorld();
}
export const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
export const deg = d => d * Math.PI / 180;
