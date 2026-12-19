// A human body sculpted as a signed distance field: anatomy, face, hair and clothing are smooth-blended shapes.
// tools/build_characters.mjs turns it into a skinned triangle mesh (surface nets + meshoptimizer).
// Plain JS with no three.js, so it runs in Node at build time.
//
// Space: metres, Y up, the character faces +Z, its left hand is +X. Bind pose: arms 33 degrees out from vertical.

// ---------------- maths ----------------
const sq = x => x * x;
export function smin(a, b, k) { if (k <= 0) return Math.min(a, b); const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; }
export function smax(a, b, k) { return -smin(-a, -b, k); }
const len3 = (x, y, z) => Math.sqrt(x * x + y * y + z * z);
function norm(v) { const l = Math.hypot(...v) || 1; return v.map(x => x / l); }
function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const V = { add, sub, mul, norm, cross, mix3 };

/** rotation matrix (row-major, world->local) from Euler XYZ degrees */
function rotInv(rx = 0, ry = 0, rz = 0) {
  const [a, b, c] = [rx, ry, rz].map(d => d * Math.PI / 180);
  const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), cc = Math.cos(c), sc = Math.sin(c);
  // R = Rz * Ry * Rx (local->world); return its transpose
  const R = [
    cb * cc, sa * sb * cc - ca * sc, ca * sb * cc + sa * sc,
    cb * sc, sa * sb * sc + ca * cc, ca * sb * sc - sa * cc,
    -sb, sa * cb, ca * cb,
  ];
  return [R[0], R[3], R[6], R[1], R[4], R[7], R[2], R[5], R[8]];
}

// ---------------- primitives ----------------
// each: {t, c:[cx,cy,cz], R (bounding radius), ...params, bone, mat, k, op, clip, inflate}
let PID = 0;
function prim(o) { return { op: 'add', k: 0.01, inflate: 0, ...o, id: PID++ }; }
export const P = {
  sph: (c, r, o = {}) => prim({ t: 'sph', c, r, R: r, ...o }),
  ell: (c, r, o = {}) => prim({ t: 'ell', c, r, M: rotInv(...(o.rot || [0, 0, 0])), R: Math.max(...r), ...o }),
  cap: (a, b, r, o = {}) => prim({ t: 'cap', a, b, r, c: mix3(a, b, 0.5), R: Math.hypot(...sub(b, a)) / 2 + r, ...o }),
  cone: (a, b, r1, r2, o = {}) => {
    const l = Math.hypot(...sub(b, a));
    return prim({ t: 'cone', a, b, r1, r2, c: mix3(a, b, 0.5), R: l / 2 + Math.max(r1, r2), ...o });
  },
  box: (c, h, r, o = {}) => prim({ t: 'box', c, h, r, M: rotInv(...(o.rot || [0, 0, 0])), R: Math.hypot(...h) + r, ...o }),
};

function evalPrim(p, x, y, z) {
  let d;
  switch (p.t) {
    case 'sph': d = len3(x - p.c[0], y - p.c[1], z - p.c[2]) - p.r; break;
    case 'ell': {
      const dx = x - p.c[0], dy = y - p.c[1], dz = z - p.c[2], M = p.M;
      const lx = (M[0] * dx + M[1] * dy + M[2] * dz) / p.r[0], ly = (M[3] * dx + M[4] * dy + M[5] * dz) / p.r[1], lz = (M[6] * dx + M[7] * dy + M[8] * dz) / p.r[2];
      const k0 = Math.sqrt(lx * lx + ly * ly + lz * lz);
      const k1 = Math.sqrt(sq(lx / p.r[0]) + sq(ly / p.r[1]) + sq(lz / p.r[2]));
      d = k1 > 1e-9 ? k0 * (k0 - 1) / k1 : -Math.min(...p.r);
      break;
    }
    case 'cap': {
      const ax = p.a[0], ay = p.a[1], az = p.a[2];
      const bx = p.b[0] - ax, by = p.b[1] - ay, bz = p.b[2] - az;
      const px = x - ax, py = y - ay, pz = z - az;
      const h = Math.min(1, Math.max(0, (px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz)));
      d = len3(px - bx * h, py - by * h, pz - bz * h) - p.r;
      break;
    }
    case 'cone': { // iq sdRoundCone(p, a, b, r1, r2)
      const bax = p.b[0] - p.a[0], bay = p.b[1] - p.a[1], baz = p.b[2] - p.a[2];
      const l2 = bax * bax + bay * bay + baz * baz;
      const rr = p.r1 - p.r2, a2 = l2 - rr * rr, il2 = 1 / l2;
      const pax = x - p.a[0], pay = y - p.a[1], paz = z - p.a[2];
      const yy = pax * bax + pay * bay + paz * baz, zz = yy - l2;
      const qx = pax * l2 - bax * yy, qy = pay * l2 - bay * yy, qz = paz * l2 - baz * yy;
      const x2 = qx * qx + qy * qy + qz * qz, y2 = yy * yy * l2, z2 = zz * zz * l2;
      const kk = Math.sign(rr) * rr * rr * x2;
      if (Math.sign(zz) * a2 * z2 > kk) d = Math.sqrt(x2 + z2) * il2 - p.r2;
      else if (Math.sign(yy) * a2 * y2 < kk) d = Math.sqrt(x2 + y2) * il2 - p.r1;
      else d = (Math.sqrt(x2 * a2 * il2) + yy * rr) * il2 - p.r1;
      break;
    }
    case 'box': {
      const dx = x - p.c[0], dy = y - p.c[1], dz = z - p.c[2], M = p.M;
      const qx = Math.abs(M[0] * dx + M[1] * dy + M[2] * dz) - p.h[0], qy = Math.abs(M[3] * dx + M[4] * dy + M[5] * dz) - p.h[1], qz = Math.abs(M[6] * dx + M[7] * dy + M[8] * dz) - p.h[2];
      d = len3(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, Math.max(qy, qz)), 0) - p.r;
      break;
    }
  }
  d -= p.inflate;
  if (p.wave) { // fabric folds: a ripple along an axis, scaled by a mask
    const w = p.wave;
    d += w.amp * Math.sin((x * w.dir[0] + y * w.dir[1] + z * w.dir[2]) * w.freq + w.phase) * (w.mask ? w.mask(x, y, z) : 1);
  }
  if (p.clip) for (const c of p.clip) { // keep the side where n.(x - o) < 0
    const pd = c.n[0] * (x - c.o[0]) + c.n[1] * (y - c.o[1]) + c.n[2] * (z - c.o[2]);
    d = c.k ? smax(d, pd, c.k) : Math.max(d, pd);
  }
  return d;
}

// ---------------- the model ----------------
// Layers are evaluated in order: skin, then cloth (whose garments can follow the skin surface), then hair.
export class SDFModel {
  constructor() { this.layers = { skin: [], cloth: [], hair: [] }; this.mats = []; this.matIndex = {}; this.skinD = 0; }
  mat(name, def) { if (!(name in this.matIndex)) { this.matIndex[name] = this.mats.length; this.mats.push({ name, ...def }); } return this.matIndex[name]; }
  push(layer, p) { this.layers[layer].push(p); return p; }
  finalize() {
    let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (const L of Object.values(this.layers)) for (const p of L) if (p.op === 'add' && p.t !== 'body') {
      for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], p.c[i] - p.R - p.inflate); hi[i] = Math.max(hi[i], p.c[i] + p.R + p.inflate); }
    }
    this.lo = lo.map(v => v - 0.03); this.hi = hi.map(v => v + 0.03);
  }
  /** distance; with out, also out.layer / out.mat / out.prims ([prim, distance, ...] of additive prims) */
  eval(x, y, z, out) {
    let best = 1e9, bestLayer = null, bestMat = -1;
    for (const name in this.layers) {
      const L = this.layers[name];
      if (!L.length) continue;
      let d = 1e9, m = -1, md = 1e9;
      for (let i = 0; i < L.length; i++) {
        const p = L[i];
        if (p.t === 'body') { // a garment: the skin surface pushed out by its thickness, kept inside its region
          const r = p.region(x, y, z);
          if (r > p.k + 0.01) continue;
          let pd = this.skinD - p.thick;
          if (p.fold) pd += p.fold(x, y, z);
          pd = smax(pd, r, p.k);
          if (out) out.prims.push(p, pd);
          if (pd < md) { md = pd; m = p.mat; }
          d = smin(d, pd, 0.004);
          continue;
        }
        const bd = len3(x - p.c[0], y - p.c[1], z - p.c[2]) - p.R - p.inflate - 0.004;
        if (p.op === 'add') {
          if (bd > d + p.k) { if (out) out.prims.push(p, bd); continue; }
          const pd = evalPrim(p, x, y, z);
          if (out) out.prims.push(p, pd);
          if (pd < md) { md = pd; m = p.mat; }
          d = smin(d, pd, p.k);
        } else if (p.op === 'sub') {
          if (bd > p.k) continue;
          d = smax(d, -evalPrim(p, x, y, z), p.k);
        } else if (p.op === 'paintsub') { // carve, and colour the inside of the carve (the mouth)
          if (bd > p.k) continue;
          const pd = evalPrim(p, x, y, z);
          const nd = smax(d, -pd, p.k);
          if (nd > d + 1e-6) m = p.mat;
          d = nd;
        }
      }
      if (name === 'skin') this.skinD = d;
      if (d < best) { best = d; bestLayer = name; bestMat = m; }
    }
    if (out) { out.layer = bestLayer; out.mat = bestMat; }
    return best;
  }
}

// region helpers for garments (negative inside)
const segDist = (x, y, z, a, b) => {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2];
  const px = x - a[0], py = y - a[1], pz = z - a[2];
  const h = Math.min(1, Math.max(0, (px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz)));
  return len3(px - bx * h, py - by * h, pz - bz * h);
};
const planeD = (x, y, z, n, o) => n[0] * (x - o[0]) + n[1] * (y - o[1]) + n[2] * (z - o[2]);

// ---------------- the body ----------------
/**
 * spec: {name, height, sex: 'm'|'f', age, build, skin, hair: {style, color}, outfit: [...]}
 * Head shapes are written in "head units" (1 = chin to crown) with the origin at eye level above the ear canal.
 */
export function buildHuman(spec) {
  PID = 0;
  const H = spec.height, fem = spec.sex === 'f', child = spec.age < 14, old = spec.age > 60;
  const B = spec.build ?? 1;
  const M = new SDFModel();
  const skinMat = M.mat('skin', { color: spec.skin || [0.82, 0.62, 0.52], rough: 0.55, type: 'skin' });
  const S = (layer, p) => M.push(layer, p);

  // ---- proportions ----
  const headH = child ? 0.148 * H : 0.13 * H;
  const hipY = (child ? 0.505 : 0.515) * H;
  const shY = (child ? 0.8 : 0.815) * H;
  const w = H / 1.75;
  const shX = (fem ? 0.168 : 0.19) * w * (child ? 0.96 : 1) * (0.95 + 0.05 * B);
  const hipX = (fem ? 0.09 : 0.083) * w * (0.9 + 0.1 * B);
  const kneeY = 0.285 * H, ankleY = 0.045 * H;
  const neckBase = [0, shY + 0.012 * H, -0.016];
  const chinY = H - headH;
  const hs = headH;
  const headC = [0, chinY + 0.5 * hs, -0.004];
  const hp = (x, y, z) => [headC[0] + x * hs, headC[1] + y * hs, headC[2] + z * hs];
  const hr = (...r) => r.map(v => v * hs);
  const arm = side => {
    const s = side === 'l' ? 1 : -1;
    const sh = [s * shX, shY - 0.005, -0.014];
    const dir = norm([s * Math.sin(33 * Math.PI / 180), -Math.cos(33 * Math.PI / 180), 0.03]);
    const el = add(sh, mul(dir, 0.186 * H));
    const fdir = norm(add(dir, [0, 0, 0.12]));
    const wr = add(el, mul(fdir, 0.146 * H));
    return { s, sh, el, wr, dir, fdir };
  };
  const L = arm('l'), R = arm('r');
  const leg = side => {
    const s = side === 'l' ? 1 : -1;
    return { s, hip: [s * hipX, hipY - 0.01, 0.0], knee: [s * (hipX + 0.004), kneeY, 0.012], ankle: [s * (hipX + 0.01), ankleY, -0.012] };
  };
  const LL = leg('l'), RL = leg('r');
  const g = B;

  const bones = [
    ['root', null, [0, hipY, 0]],
    ['spine', 'root', [0, 0.6 * H, -0.012]],
    ['chest', 'spine', [0, 0.7 * H, -0.015]],
    ['neck', 'chest', neckBase],
    ['head', 'neck', [0, chinY + 0.03 * H, -0.02]],
    ['l_clav', 'chest', [0.03 * w, shY - 0.01, 0.0]],
    ['l_upper', 'l_clav', L.sh], ['l_fore', 'l_upper', L.el], ['l_hand', 'l_fore', L.wr],
    ['r_clav', 'chest', [-0.03 * w, shY - 0.01, 0.0]],
    ['r_upper', 'r_clav', R.sh], ['r_fore', 'r_upper', R.el], ['r_hand', 'r_fore', R.wr],
    ['l_thigh', 'root', LL.hip], ['l_shin', 'l_thigh', LL.knee], ['l_foot', 'l_shin', LL.ankle],
    ['r_thigh', 'root', RL.hip], ['r_shin', 'r_thigh', RL.knee], ['r_foot', 'r_shin', RL.ankle],
  ];

  // ---- head ----
  // head units: 1 = chin to crown; origin at eye level above the ear canal; the face front is about z = +0.45
  const HD = { bone: 'head', mat: skinMat };
  const brow = fem || child ? 0.5 : 1.0;
  const fz = child ? 0.97 : 1;                     // children: flatter, smaller face
  S('skin', P.ell(hp(0, 0.12, -0.02), hr(0.315, 0.4, 0.41), { ...HD, k: 0.02 * hs }));                    // cranium
  S('skin', P.ell(hp(0, -0.16, 0.2 * fz), hr(0.23, 0.2, 0.2), { ...HD, k: 0.16 * hs }));                   // maxilla / midface
  for (const s of [-1, 1]) {
    S('skin', P.ell(hp(s * 0.3, 0.13, 0.2), hr(0.045, 0.08, 0.08), { ...HD, op: 'sub', k: 0.05 * hs }));     // temple hollow
    S('skin', P.ell(hp(s * 0.2, -0.06, 0.24 * fz), hr(0.085, 0.05, 0.085), { ...HD, k: 0.13 * hs, rot: [0, s * 22, 0] })); // cheekbone
    S('skin', P.cap(hp(s * 0.245, -0.1, -0.05), hp(s * 0.225, -0.33, -0.02), 0.05 * hs, { ...HD, k: 0.12 * hs }));         // ramus
    S('skin', P.cap(hp(s * 0.225, -0.33, -0.02), hp(s * 0.07, -0.455, 0.31 * fz), (child ? 0.05 : 0.056) * hs, { ...HD, k: 0.14 * hs }));   // jaw line
    S('skin', P.ell(hp(s * 0.15, -0.21, 0.3 * fz), hr(0.085, 0.085, 0.06), { ...HD, k: 0.16 * hs, inflate: child ? 0.003 : 0 })); // cheek
  }
  S('skin', P.ell(hp(0, -0.29, 0.13 * fz), hr(0.2, 0.17, 0.22), { ...HD, k: 0.16 * hs }));                 // lower face soft tissue
  S('skin', P.ell(hp(0, -0.445, 0.33 * fz), hr(child ? 0.085 : 0.1, 0.07, 0.065), { ...HD, k: 0.12 * hs }));  // chin
  S('skin', P.ell(hp(0, 0.1, 0.335 + 0.02 * brow), hr(0.26, 0.05, 0.05), { ...HD, k: 0.14 * hs, inflate: 0.002 * brow })); // brow ridge
  // eyes: hollow the orbit, wrap lids round the eyeball, cut the opening, add the lid folds
  const eyeR = child ? 0.0115 : 0.012;
  const eyes = [];
  for (const s of [-1, 1]) S('skin', P.ell(hp(s * 0.135, 0.015, 0.395), hr(0.08, 0.058, 0.06), { ...HD, op: 'sub', k: 0.03 * hs }));
  for (const s of [-1, 1]) {
    const ec = hp(s * 0.137, 0.0, 0.322 * fz);
    eyes.push({ side: s > 0 ? 'l' : 'r', c: ec, r: eyeR });
    S('skin', P.sph(ec, eyeR + 0.0015, { ...HD, k: 0.004 }));
    S('skin', P.ell(add(ec, [s * 0.0012, -0.0006, eyeR * 0.85]), [eyeR * 1.22, eyeR * 0.39, eyeR * 0.85],
      { ...HD, op: 'sub', k: 0.002 * hs, rot: [0, 0, s * -7] }));
    S('skin', P.ell(add(ec, [0, eyeR * 0.98, eyeR * 0.28]), [eyeR * 1.3, eyeR * 0.24, eyeR * 0.55], { ...HD, k: 0.004 }));   // upper lid fold
    S('skin', P.ell(add(ec, [0, -eyeR * 0.88, eyeR * 0.42]), [eyeR * 1.1, eyeR * 0.2, eyeR * 0.5], { ...HD, k: 0.003 }));     // lower lid
  }
  // nose
  const nz = child ? 0.86 : old ? 1.06 : 1;
  const tipZ = 0.4 + 0.085 * nz;
  S('skin', P.cone(hp(0, 0.05, 0.385), hp(0, -0.15, tipZ - 0.01), 0.03 * hs, 0.036 * hs * nz, { ...HD, k: 0.09 * hs }));   // bridge
  S('skin', P.sph(hp(0, -0.165, tipZ - 0.012), 0.04 * hs * nz, { ...HD, k: 0.06 * hs }));                           // tip
  for (const s of [-1, 1]) {
    S('skin', P.sph(hp(s * 0.048, -0.195, 0.42), 0.032 * hs * nz, { ...HD, k: 0.06 * hs }));                               // wings
    S('skin', P.ell(hp(s * 0.026, -0.222, tipZ - 0.035), hr(0.017, 0.01, 0.02), { ...HD, op: 'sub', k: 0.01 * hs }));  // nostrils
    if (!child) S('skin', P.cap(hp(s * 0.075, -0.19, 0.43), hp(s * 0.11, -0.31, 0.405), 0.008 * hs, { ...HD, op: 'sub', k: (old ? 0.03 : 0.022) * hs })); // nasolabial fold
  }
  // mouth: philtrum, lips and a shallow dark lip line (the jaw morph opens it)
  const my = -0.322;
  const mouthMat = M.mat('mouth', { color: [0.34, 0.15, 0.14], rough: 0.6, type: 'skin' });
  S('skin', P.ell(hp(0, -0.255, 0.4 * fz), hr(0.1, 0.06, 0.05), { ...HD, k: 0.1 * hs }));
  S('skin', P.ell(hp(0, my + 0.021, 0.42 * fz), hr(0.082, 0.02, 0.03), { ...HD, k: 0.05 * hs }));        // upper lip
  S('skin', P.ell(hp(0, my - 0.025, 0.41 * fz), hr(0.072, 0.023, 0.03), { ...HD, k: 0.05 * hs }));         // lower lip
  S('skin', P.ell(hp(0, my - 0.07, 0.42 * fz), hr(0.07, 0.025, 0.03), { ...HD, op: 'sub', k: 0.03 * hs })); // groove under the lip
  S('skin', P.ell(hp(0, my, 0.468 * fz), hr(0.07, 0.0038, 0.03), { ...HD, mat: mouthMat, op: 'paintsub', k: 0.0012 }));
  // ears
  for (const s of [-1, 1]) {
    S('skin', P.ell(hp(s * 0.325, -0.1, -0.045), hr(0.035, 0.13, 0.08), { ...HD, k: 0.015 * hs, rot: [0, s * -18, s * 8] }));
    S('skin', P.ell(hp(s * 0.355, -0.11, -0.025), hr(0.022, 0.06, 0.04), { ...HD, op: 'sub', k: 0.01 * hs, rot: [0, s * -18, 0] }));
  }
  // ---- neck & torso ----
  const NK = { bone: 'neck', mat: skinMat };
  S('skin', P.cone(add(neckBase, [0, -0.02, 0]), hp(0, -0.42, -0.04), 0.056 * w * (fem ? 0.9 : 1) * g * (child ? 0.95 : 1), 0.05 * w * (fem ? 0.88 : 1), { ...NK, k: 0.04 }));
  if (!fem && !child) S('skin', P.sph(hp(0, -0.64, 0.12), 0.015, { ...NK, k: 0.02 }));
  const TO = { bone: 'chest', mat: skinMat };
  const chestW = (fem ? 0.135 : 0.155) * w * g, chestD = (fem ? 0.098 : 0.11) * w * g;
  S('skin', P.ell([0, 0.715 * H, -0.004], [chestW, 0.11 * H, chestD], { ...TO, k: 0.05 }));
  S('skin', P.ell([0, shY - 0.03 * H, -0.02], [shX * 0.8, 0.045 * H, chestD * 0.78], { ...TO, k: 0.05 }));
  for (const s of [-1, 1]) {
    S('skin', P.cap(add(neckBase, [s * 0.03 * w, 0, -0.01]), [s * shX * 0.86, shY - 0.012, -0.02], 0.026 * w, { ...TO, k: 0.05 }));
    if (fem && !child) S('skin', P.sph([s * 0.058 * w, 0.715 * H, 0.05 * w * g], 0.058 * w * g, { ...TO, k: 0.04 }));
    else if (!child) S('skin', P.ell([s * 0.066 * w, 0.738 * H, 0.045 * w * g], [0.068 * w, 0.048 * w, 0.042 * w * g], { ...TO, k: 0.05 }));
    S('skin', P.ell([s * 0.068 * w, 0.718 * H, -0.058 * w], [0.068 * w, 0.088 * w, 0.038 * w], { ...TO, k: 0.06 }));
  }
  const SP = { bone: 'spine', mat: skinMat };
  const belly = old && !fem ? 1.12 : child ? 0.95 : 1;
  S('skin', P.ell([0, 0.612 * H, 0.004 + (belly > 1 ? 0.012 : 0)], [(fem ? 0.115 : 0.128) * w * g * belly, 0.09 * H, 0.098 * w * g * belly], { ...SP, k: 0.06 }));
  const RT = { bone: 'root', mat: skinMat };
  S('skin', P.ell([0, hipY + 0.02 * H, -0.005], [(fem ? 0.155 : 0.138) * w * g, 0.075 * H, 0.098 * w * g], { ...RT, k: 0.06 }));
  for (const s of [-1, 1]) S('skin', P.sph([s * 0.06 * w, hipY - 0.005 * H, -0.048 * w * g], 0.074 * w * g * (fem ? 1.08 : 1), { ...RT, k: 0.05 }));
  // ---- arms ----
  for (const A of [L, R]) {
    const sd = A.s > 0 ? 'l' : 'r';
    const UA = { bone: `${sd}_upper`, mat: skinMat }, FA = { bone: `${sd}_fore`, mat: skinMat }, HA = { bone: `${sd}_hand`, mat: skinMat };
    const ar = w * g * (fem ? 0.88 : 1) * (child ? 0.85 : 1);
    A.ar = ar;
    S('skin', P.sph(add(A.sh, [A.s * 0.002, -0.004, 0]), 0.043 * ar, { ...UA, k: 0.03 }));
    S('skin', P.cone(A.sh, A.el, 0.043 * ar, 0.033 * ar, { ...UA, k: 0.02 }));
    S('skin', P.ell(add(mix3(A.sh, A.el, 0.55), [0, 0, 0.016 * ar]), [0.028 * ar, 0.058 * ar, 0.025 * ar], { ...UA, k: 0.03, rot: [0, 0, A.s * 33] }));
    S('skin', P.cone(A.el, A.wr, 0.036 * ar, 0.023 * ar, { ...FA, k: 0.02 }));
    S('skin', P.ell(add(mix3(A.el, A.wr, 0.25), [0, 0, 0.007]), [0.032 * ar, 0.052 * ar, 0.028 * ar], { ...FA, k: 0.03, rot: [0, 0, A.s * 33] }));
    handSDF(S, A, HA, ar, fem || child);
  }
  // ---- legs ----
  for (const G of [LL, RL]) {
    const sd = G.s > 0 ? 'l' : 'r';
    const TH = { bone: `${sd}_thigh`, mat: skinMat }, SH = { bone: `${sd}_shin`, mat: skinMat }, FT = { bone: `${sd}_foot`, mat: skinMat };
    const lr = w * g * (child ? 0.82 : 1) * (fem ? 1.02 : 1);
    S('skin', P.cone(G.hip, G.knee, 0.083 * lr, 0.049 * lr, { ...TH, k: 0.04 }));
    S('skin', P.ell(add(mix3(G.hip, G.knee, 0.4), [0, 0, 0.018]), [0.06 * lr, 0.12 * lr, 0.058 * lr], { ...TH, k: 0.05 }));
    S('skin', P.sph(add(G.knee, [0, 0.005, 0.028 * lr]), 0.034 * lr, { ...SH, k: 0.03 }));
    S('skin', P.cone(G.knee, G.ankle, 0.046 * lr, 0.026 * lr, { ...SH, k: 0.02 }));
    S('skin', P.ell(add(mix3(G.knee, G.ankle, 0.3), [0, 0, -0.021 * lr]), [0.044 * lr, 0.083 * lr, 0.039 * lr], { ...SH, k: 0.04 }));
    const heel = add(G.ankle, [0, -0.035 * lr, -0.035 * lr]), toe = add(G.ankle, [G.s * 0.012, -0.045 * lr, 0.15 * lr]);
    S('skin', P.cone(heel, toe, 0.03 * lr, 0.026 * lr, { ...FT, k: 0.025 }));
    S('skin', P.sph(G.ankle, 0.031 * lr, { ...FT, k: 0.02 }));
    G.heel = heel; G.toe = toe; G.lr = lr;
  }

  // garment regions
  const armRegion = (x, y, z, A, cuff) => {
    let d = Math.min(segDist(x, y, z, A.sh, A.el) - 0.075 * A.ar, segDist(x, y, z, A.el, A.wr) - 0.062 * A.ar);
    if (cuff != null) d = Math.max(d, planeD(x, y, z, A.fdir, add(A.wr, mul(A.fdir, -cuff))));
    return d;
  };
  const handRegion = (x, y, z, A) => segDist(x, y, z, A.wr, add(A.wr, mul(A.fdir, 0.17 * A.ar))) - 0.06 * A.ar;
  // everything of an arm and hand, so garments below the waist never wrap the hands
  const armAll = (x, y, z, A) => Math.min(armRegion(x, y, z, A, null), handRegion(x, y, z, A));
  const remats = []; // (x, y, z, matIndex) => matIndex: painted material regions (shirt fronts, ties)
  const ctx = { M, S, H, w, g, fem, child, old, hs, hp, hr, headC, chinY, neckBase, L, R, LL, RL, hipY, shY, shX, eyes, spec, skinMat, armRegion, handRegion, armAll, remats };
  if (spec.hair) hairSDF(ctx, spec.hair);
  if (spec.outfit) for (const item of spec.outfit) CLOTHES[item.type](ctx, item);
  M.finalize();
  return {
    model: M, bones, eyes,
    head: { c: headC, unit: hs, mouthY: headC[1] + my * hs, chinY, faceZ: headC[2] + 0.45 * hs },
    paint: makePaint(ctx),
    remat: (x, y, z, mi) => { for (const f of remats) mi = f(x, y, z, mi); return mi; },
  };
}

function handSDF(S, A, HA, ar, slim) {
  // palm and relaxed, slightly curled fingers along the forearm; the palm faces the thigh
  const f = A.fdir, s = A.s;
  const inward = norm([-s, 0, 0]);                       // towards the body (palm side)
  const fw = slim ? 0.9 : 1;
  const palmLen = 0.088 * ar;
  const palmC = add(A.wr, mul(f, palmLen * 0.5));
  S('skin', P.box(palmC, [0.006 * ar, palmLen * 0.42, 0.037 * ar * fw], 0.011 * ar, { ...HA, k: 0.016, rot: [0, 0, s * 33] }));
  const knuckle = add(A.wr, mul(f, palmLen * 0.95));
  const fingers = [[1.5, 0.92], [0.5, 1.03], [-0.5, 0.98], [-1.5, 0.8]];
  for (const [o, l] of fingers) {
    const base = add(knuckle, add([0, 0, o * 0.0175 * ar * fw], mul(f, -0.006 * Math.abs(o))));
    const s1 = add(base, add(mul(f, 0.04 * l * ar), mul(inward, 0.008 * ar)));
    const s2 = add(s1, add(mul(f, 0.022 * l * ar), mul(inward, 0.013 * ar)));
    const s3 = add(s2, add(mul(f, 0.012 * l * ar), mul(inward, 0.012 * ar)));
    S('skin', P.cone(base, s1, 0.0092 * ar * fw, 0.0082 * ar * fw, { ...HA, k: 0.005 }));
    S('skin', P.cone(s1, s2, 0.0082 * ar * fw, 0.0074 * ar * fw, { ...HA, k: 0.004 }));
    S('skin', P.cone(s2, s3, 0.0074 * ar * fw, 0.0066 * ar * fw, { ...HA, k: 0.003 }));
  }
  // thumb: from the base of the palm, forward (+z) and along the hand
  const tb = add(A.wr, add(mul(f, 0.02 * ar), [0, 0, 0.026 * ar]));
  const t1 = add(tb, add(mul(f, 0.032 * ar), add([0, 0, 0.016 * ar], mul(inward, 0.006 * ar))));
  const t2 = add(t1, add(mul(f, 0.026 * ar), add([0, 0, 0.004 * ar], mul(inward, 0.009 * ar))));
  S('skin', P.cone(tb, t1, 0.014 * ar, 0.0102 * ar, { ...HA, k: 0.012 }));
  S('skin', P.cone(t1, t2, 0.0102 * ar, 0.0086 * ar, { ...HA, k: 0.004 }));
}

// ---------------- hair ----------------
function hairSDF(c, hair) {
  const { M, S, hp, hr, hs } = c;
  const mat = M.mat('hair', { color: hair.color, rough: 0.5, type: 'hair' });
  const H = { bone: 'head', mat };
  const wv = (amp, freq, dir = [1, 0, 0.3]) => ({ amp, freq, dir: norm(dir), phase: 1.3 });
  // a cap over the cranium, cut at the hairline (front) and the nape (back)
  const cap = (grow, hairline, nape, sideCut = 0.0) => {
    const clip = [{ n: norm([0, -0.35, 1]), o: hp(0, hairline, 0.3), k: 0.012 * hs }, { n: [0, -1, 0], o: hp(0, nape, 0), k: 0.03 * hs }];
    if (sideCut) clip.push({ n: norm([0, -1, 0.4]), o: hp(0, sideCut, 0.1), k: 0.04 * hs });
    return P.ell(hp(0, 0.12 + grow * 0.2, -0.02), hr(0.315 + grow, 0.4 + grow, 0.41 + grow), { ...H, k: 0.03 * hs, clip, wave: wv(0.0012, 300, [1, 0, 0.5]) });
  };
  const style = hair.style;
  if (style === 'long') {        // long, straight, parted, framing the face
    S('hair', cap(0.07, 0.3, -0.3));
    for (const s of [-1, 1]) {
      S('hair', P.cone(hp(s * 0.3, 0.22, 0.1), hp(s * 0.27, -1.0, -0.02), 0.11 * hs, 0.07 * hs, { ...H, k: 0.08 * hs, wave: wv(0.0016, 260, [0, 0, 1]),
        clip: [{ n: norm([0.0, 0, 1]), o: hp(0, 0, 0.27), k: 0.03 * hs }, { n: [-s, 0, 0], o: hp(s * 0.22, 0, 0), k: 0.04 * hs }] }));
    }
    S('hair', P.box(hp(0, -0.5, -0.28), hr(0.3, 0.55, 0.08), 0.07 * hs, { ...H, k: 0.12 * hs, wave: wv(0.0016, 240, [1, 0, 0]) }));
  } else if (style === 'bob') {
    S('hair', cap(0.05, 0.25, -0.55));
    S('hair', P.ell(hp(0, -0.25, -0.05), hr(0.39, 0.34, 0.38), { ...H, k: 0.06 * hs, clip: [{ n: [0, 0, 1], o: hp(0, 0, 0.18), k: 0.05 * hs }], wave: wv(0.002, 220, [0, 1, 0]) }));
  } else if (style === 'perm') { // short set curls
    S('hair', cap(0.06, 0.28, -0.42));
    for (let i = 0; i < 60; i++) {
      const a = i * 2.39996, y = 0.5 - (i / 60) * 0.9;
      const r = Math.sqrt(Math.max(0, 1 - ((y - 0.1) / 0.5) ** 2));
      const x = Math.cos(a) * 0.39 * r, z = Math.sin(a) * 0.45 * r - 0.02;
      if (z > 0.28 && y < 0.32) continue;
      S('hair', P.sph(hp(x, y + 0.02, z), 0.07 * hs, { ...H, k: 0.035 * hs }));
    }
  } else if (style === 'bun') {
    S('hair', cap(0.03, 0.3, -0.35));
    S('hair', P.sph(hp(0, -0.1, -0.5), 0.13 * hs, { ...H, k: 0.05 * hs, wave: wv(0.002, 200, [1, 1, 0]) }));
  } else if (style === 'balding') {
    S('hair', P.ell(hp(0, 0.05, -0.04), hr(0.36, 0.37, 0.45), { ...H, k: 0.03 * hs,
      clip: [{ n: [0, 0, 1], o: hp(0, 0, 0.12), k: 0.04 * hs }, { n: [0, 1, 0], o: hp(0, 0.3, 0), k: 0.06 * hs }, { n: [0, -1, 0], o: hp(0, -0.28, 0), k: 0.03 * hs }],
      wave: wv(0.0012, 300, [0, 1, 0]) }));
  } else if (style === 'swept') {
    S('hair', cap(0.055, 0.32, -0.5));
    S('hair', P.ell(hp(0, 0.43, 0.12), hr(0.3, 0.12, 0.26), { ...H, k: 0.07 * hs, wave: wv(0.0016, 220, [1, 0, 0.6]) }));
  } else if (style === 'thin') {
    S('hair', P.ell(hp(0, 0.08, -0.04), hr(0.345, 0.43, 0.44), { ...H, k: 0.02 * hs,
      clip: [{ n: [0, 0, 1], o: hp(0, 0, 0.05), k: 0.05 * hs }, { n: [0, -1, 0], o: hp(0, -0.25, 0), k: 0.03 * hs }], wave: wv(0.001, 320, [1, 0, 0]) }));
  }
  if (hair.moustache) S('hair', P.ell(hp(0, -0.27, 0.45), hr(0.1, 0.022, 0.03), { ...H, k: 0.01 * hs, wave: wv(0.0008, 600, [1, 0, 0]) }));
}

// ---------------- clothing ----------------
// Most garments are the skin surface pushed out by their thickness inside a region, so they always cover the body.
const fabricFold = (amp, f1, f2) => (x, y, z) => amp * (Math.sin(y * f1 + Math.sin(x * f2 * 0.7) * 1.7) * 0.6 + Math.sin((x + z) * f2 + y * 7) * 0.4);
const CLOTHES = {
  top(c, it) {
    const { M, S, H, w, L, R, hipY, neckBase, armRegion } = c;
    const mat = M.mat(it.name || 'top', { color: it.color, rough: it.rough ?? 0.9, type: it.fabric || 'knit' });
    const hem = it.hem ?? hipY + 0.035 * H;
    const neckTop = neckBase[1] + (it.collarUp ?? 0.025);
    S('cloth', prim({ t: 'body', mat, thick: it.thick ?? 0.012, k: 0.008, c: [0, 0, 0], R: 0,
      fold: fabricFold(it.fold ?? 0.0016, 60, 45),
      region: (x, y, z) => {
        const torso = Math.max(hem - y, y - neckTop, Math.abs(x) - c.shX * 1.4, -c.armAll(x, y, z, L) - 0.5, -c.armAll(x, y, z, R) - 0.5);
        return Math.min(torso, armRegion(x, y, z, L, it.cuff ?? 0.012), armRegion(x, y, z, R, it.cuff ?? 0.012));
      } }));
    if (it.collar === 'roll') S('cloth', P.cone(add(neckBase, [0, -0.012, 0.002]), add(neckBase, [0, 0.05 * w, 0.01]), 0.066 * w, 0.06 * w, { mat, k: 0.02, bone: 'neck', wave: { amp: 0.0012, freq: 500, dir: [1, 0, 1], phase: 0 } }));
    if (it.collar === 'shirt' || it.collar === 'open') {
      const sm = it.shirtColor ? M.mat('shirt', { color: it.shirtColor, rough: 0.7, type: 'woven' }) : mat;
      S('cloth', P.cone(add(neckBase, [0, -0.015, 0.006]), add(neckBase, [0, 0.038 * w, 0.012]), 0.062 * w, 0.058 * w,
        { mat: sm, k: 0.01, bone: 'neck', clip: it.collar === 'open' ? [{ n: norm([0, -0.5, 1]), o: add(neckBase, [0, 0.0, 0.035]), k: 0.01 }] : null }));
      // the V of shirt (and tie) showing at the front, painted onto the garment surface
      const vTop = neckBase[1] + 0.01, vBot = it.vBottom ?? (c.shY - (it.lapels ? 0.135 : 0.1) * H), vHalf = (it.vWidth ?? 0.055) * w;
      const tm = it.tie ? M.mat('tie', { color: it.tie, rough: 0.6, type: 'woven' }) : -1;
      const own = M.matIndex[it.name || 'top'];
      c.remats.push((x, y, z, mi) => {
        if (mi !== own || z < 0.02 || y > vTop || y < vBot) return mi;
        const half = vHalf * (y - vBot) / (vTop - vBot);
        if (Math.abs(x) > half) return mi;
        if (tm >= 0 && Math.abs(x) < 0.013 * w + 0.004 * (vTop - y) / (vTop - vBot)) return tm;
        return sm;
      });
      if (it.lapels) for (const s of [-1, 1]) {
        const zt = 0.078 * w * c.g + (it.thick ?? 0.012), zb = 0.1 * w * c.g + (it.thick ?? 0.012);
        S('cloth', P.cap([s * (vHalf + 0.012), vTop - 0.01, zt], [s * 0.012, vBot - 0.004, zb], 0.0045, { mat, k: 0.01, bone: 'chest' }));
      }
    }
    if (it.tie) { // the knot
      const tm = M.mat('tie', { color: it.tie, rough: 0.6, type: 'woven' });
      S('cloth', P.box([0, neckBase[1] - 0.004, 0.072 * w * c.g + 0.006], [0.012 * w, 0.012 * w, 0.006], 0.004, { mat: tm, k: 0.004, bone: 'chest' }));
    }
    if (it.buttons) {
      const bm = M.mat('buttons', { color: it.buttons, rough: 0.3, type: 'metal' });
      for (let i = 0; i < 4; i++) S('cloth', P.sph([0.0, c.shY - (0.12 + i * 0.055) * H, (i < 2 ? 0.1 : 0.1) * w * c.g + (it.thick ?? 0.012) + 0.008], 0.006, { mat: bm, k: 0.002, bone: i < 2 ? 'chest' : 'spine' }));
    }
  },
  trousers(c, it) {
    const { M, S, H, LL, RL, hipY, L, R, armRegion } = c;
    const mat = M.mat(it.name || 'trousers', { color: it.color, rough: it.rough ?? 0.85, type: it.fabric || 'woven' });
    const waist = hipY + 0.075 * H;
    S('cloth', prim({ t: 'body', mat, thick: it.thick ?? 0.009, k: 0.006, c: [0, 0, 0], R: 0,
      fold: fabricFold(0.0018, 45, 35),
      region: (x, y, z) => Math.max(y - waist, LL.ankle[1] - 0.02 - y, -c.armAll(x, y, z, L), -c.armAll(x, y, z, R)) }));
    if (it.flare) for (const G of [LL, RL]) {
      const sd = G.s > 0 ? 'l' : 'r', lr = G.lr;
      S('cloth', P.cone(add(G.knee, [0, -0.12, 0]), add(G.ankle, [0, -0.04, 0]), 0.05 * lr, 0.068 * lr, { mat, k: 0.05, bone: `${sd}_shin`,
        clip: [{ n: [0, -1, 0], o: add(G.ankle, [0, -0.045, 0]), k: 0.004 }], wave: { amp: 0.002, freq: 70, dir: [1, 0, 0.6], phase: G.s } }));
    }
  },
  skirt(c, it) {
    const { M, S, H, w, g, hipY } = c;
    const mat = M.mat(it.name || 'skirt', { color: it.color, rough: 0.85, type: 'serge' });
    const hem = it.hem ?? 0.3 * H;
    S('cloth', P.cone([0, hipY + 0.07 * H, -0.006], [0, hem, 0.0], 0.15 * w * g, 0.165 * w * g, { mat, k: 0.04, bone: 'root',
      clip: [{ n: [0, -1, 0], o: [0, hem, 0], k: 0.004 }], wave: { amp: 0.0025, freq: 45, dir: [1, 0, 0.4], phase: 0 } }));
  },
  tights(c, it) {
    const { M, S, LL, RL } = c;
    const mat = M.mat('tights', { color: it.color, rough: 0.5, type: 'woven' });
    S('cloth', prim({ t: 'body', mat, thick: 0.0012, k: 0.004, c: [0, 0, 0], R: 0, region: (x, y, z) => Math.max(y - LL.knee[1] - 0.15, LL.ankle[1] - 0.06 - y, -c.armAll(x, y, z, c.L), -c.armAll(x, y, z, c.R)) }));
    void RL;
  },
  shoes(c, it) {
    const { M, S, LL, RL } = c;
    const mat = M.mat(it.name || 'shoes', { color: it.color, rough: it.rough ?? 0.4, type: it.fabric || 'leather' });
    for (const G of [LL, RL]) {
      const sd = G.s > 0 ? 'l' : 'r', lr = G.lr;
      S('cloth', P.cone(add(G.heel, [0, -0.002, -0.008]), add(G.toe, [0, -0.002, 0.014]), 0.041 * lr, 0.034 * lr, { mat, k: 0.03, bone: `${sd}_foot`,
        clip: [{ n: [0, 1, 0], o: add(G.ankle, [0, it.high ? 0.03 : -0.006, 0]), k: 0.01 }] }));
      S('cloth', P.box(add(mix3(G.heel, G.toe, 0.5), [0, -0.029 * lr, 0.004]), [0.04 * lr, 0.006, 0.122 * lr], 0.006, { mat, k: 0.01, bone: `${sd}_foot`, rot: [0, G.s * -4, 0] }));
    }
  },
  socks(c, it) {
    const { M, S, LL } = c;
    const mat = M.mat('socks', { color: it.color, rough: 0.9, type: 'knit' });
    S('cloth', prim({ t: 'body', mat, thick: 0.002, k: 0.004, c: [0, 0, 0], R: 0, region: (x, y) => y - (LL.ankle[1] + 0.05) }));
  },
  policeHat(c) {
    const { M, S, hp, hr, hs } = c;
    const mat = M.mat('hat', { color: [0.03, 0.035, 0.06], rough: 0.5, type: 'felt' });
    const band = M.mat('hatband', { color: [0.9, 0.9, 0.9], rough: 0.6, type: 'check' });
    S('cloth', P.ell(hp(0, 0.38, -0.02), hr(0.37, 0.22, 0.43), { mat, k: 0.02 * hs, bone: 'head', clip: [{ n: [0, -1, 0], o: hp(0, 0.22, 0), k: 0.01 * hs }] }));
    S('cloth', P.cone(hp(0, 0.19, -0.01), hp(0, 0.3, -0.01), 0.39 * hs, 0.375 * hs, { mat: band, k: 0.005 * hs, bone: 'head',
      clip: [{ n: [0, 1, 0], o: hp(0, 0.3, 0) }, { n: [0, -1, 0], o: hp(0, 0.19, 0) }] }));
    S('cloth', P.ell(hp(0, 0.19, 0.03), hr(0.48, 0.016, 0.56), { mat, k: 0.01 * hs, bone: 'head', rot: [-8, 0, 0] }));
  },
};

// ---------------- skin colour variation ----------------
function makePaint(c) {
  const { hs, headC, spec, fem, old, eyes } = c;
  const lip = fem && !c.child ? [0.66, 0.34, 0.33] : [0.66, 0.42, 0.39];
  const browC = spec.hair ? spec.hair.brow || spec.hair.color.map(x => x * 0.8) : [0.2, 0.15, 0.1];
  const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  return (x, y, z, base) => {
    const hx = (x - headC[0]) / hs, hy = (y - headC[1]) / hs, hz = (z - headC[2]) / hs;
    let col = base.slice();
    const mixc = (tgt, a) => { col = mix3(col, tgt, Math.min(1, Math.max(0, a))); };
    if (hy > -0.7 && hy < 0.6) {
      const ld = Math.hypot(hx / 0.092, (hy + 0.322) / 0.052);
      if (hz > 0.32) mixc(lip, (1 - sm(0.7, 1.05, ld)) * 0.5);
      for (const s of [-1, 1]) mixc([0.86, 0.5, 0.45], (1 - sm(0.0, 0.13, Math.hypot(hx - s * 0.19, hy + 0.14))) * (fem || c.child ? 0.32 : 0.18));
      mixc([0.82, 0.5, 0.44], (1 - sm(0.0, 0.08, Math.hypot(hx, hy + 0.17, hz - 0.5))) * 0.28);
      if (Math.abs(hx) > 0.3 && hy > -0.3 && hy < 0.05) mixc([0.82, 0.47, 0.42], 0.22);
      for (const s of [-1, 1]) {
        const bx = (hx - s * 0.14) / 0.1, by = (hy - 0.12 - 0.022 * (1 - bx * bx) + s * bx * 0.01) / 0.017;
        if (hz > 0.25 && Math.abs(bx) < 1.2) mixc(browC, (1 - sm(0.5, 1.2, Math.hypot(bx, by))) * (fem || c.child ? 0.62 : 0.8));
      }
      for (const e of eyes) {
        const ex = (x - e.c[0]) / hs, ey = (y - e.c[1]) / hs;
        mixc([0.56, 0.38, 0.38], (1 - sm(0.0, 0.08, Math.hypot(ex * 0.8, ey + 0.07))) * (old ? 0.42 : 0.16));
        const er = Math.hypot((x - e.c[0]) / (e.r * 1.25), (y - e.c[1]) / (e.r * 0.6));
        if ((z - e.c[2]) > e.r * 0.35) mixc([0.3, 0.18, 0.16], (1 - sm(0.95, 1.2, er)) * 0.4);
      }
      if (!fem && !c.child && hy < -0.2 && hz > 0.1) mixc([col[0] * 0.8, col[1] * 0.8, col[2] * 0.85], 0.3);
    }
    return col;
  };
}
