// Small motion helpers for the characters: sitting placement, breathing, walking, looking, talking.
import { POSES, mixPose } from './assets/human.js';
import { fbm1, noise1, clamp } from './core/util.js';

export const hipY = p => p.meta.bones.find(b => b[0] === 'root')[2][1];

/** put a person's pelvis on a seat whose top is at world height seatY (root group at x, z, facing yaw) */
export function seat(p, x, seatY, z, yaw = 0) {
  p.root.position.set(x, seatY + 0.085 * (p.meta.height / 1.7) - hipY(p), z);
  p.root.rotation.set(0, yaw, 0);
}
export function stand(p, x, z, yaw = 0, y = 0) { p.root.position.set(x, y, z); p.root.rotation.set(0, yaw, 0); }

/** layered pose: base, then additive offsets (degrees) */
export function compose(base, ...adds) {
  const out = {};
  for (const [k, v] of Object.entries(base)) out[k] = Array.isArray(v) ? v.slice() : v;
  for (const a of adds) for (const [k, v] of Object.entries(a || {})) {
    if (!Array.isArray(v)) { out[k] = v; continue; }
    out[k] = (out[k] || [0, 0, 0]).map((x, i) => x + v[i]);
  }
  return out;
}
/** slow breathing and idle sway */
export function idle(t, amt = 1, seed = 0) {
  const b = Math.sin(t * 1.6 + seed) * amt;
  return {
    spine: [b * 0.6, fbm1(t * 0.2 + seed) * 2 * amt, 0],
    chest: [b * 0.8, 0, 0],
    neck: [fbm1(t * 0.3 + seed + 5) * 2 * amt, fbm1(t * 0.25 + seed + 9) * 3 * amt, 0],
    head: [fbm1(t * 0.35 + seed + 13) * 2 * amt, fbm1(t * 0.3 + seed + 17) * 4 * amt, fbm1(t * 0.2 + seed + 21) * 1.5 * amt],
  };
}
/** a cautious walk cycle; phase in cycles */
export function walk(phase, amt = 1) {
  const s = Math.sin(phase * Math.PI * 2), c = Math.cos(phase * Math.PI * 2);
  const k = v => v * amt;
  return {
    l_thigh: [k(-22 * s), 0, -2], r_thigh: [k(22 * s), 0, 2],
    l_shin: [k(Math.max(0, 40 * -c) + 6), 0, 0], r_shin: [k(Math.max(0, 40 * c) + 6), 0, 0],
    l_foot: [k(8 * s), 0, 0], r_foot: [k(-8 * s), 0, 0],
    spine: [3, k(4 * s), 0], chest: [0, k(-6 * s), 0],
    root: [0, 0, k(1.5 * s)],
    drop: -Math.abs(c) * 0.018 * amt,
  };
}
/** speech: a jaw value that follows syllables (rate per second) */
export function talk(t, rate = 4.2, amt = 0.6, seed = 0) {
  const v = 0.5 + 0.5 * Math.sin(t * rate * Math.PI * 2 + noise1(t * 3 + seed) * 2.2);
  const env = clamp(0.4 + 0.8 * fbm1(t * 1.3 + seed + 4));
  return clamp(v * env * amt);
}
/** aim the head and neck towards a direction (yaw/pitch degrees) */
export function aim(yaw, pitch) { return { neck: [pitch * 0.4, yaw * 0.4, 0], head: [pitch * 0.6, yaw * 0.6, 0] }; }

export { POSES, mixPose };
