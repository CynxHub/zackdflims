// Builds every character in src/assets/cast.js into a skinned mesh:
//   SDF (src/assets/sdf_human.js) -> surface nets on a 2.6 mm grid -> Newton projection onto the surface ->
//   colours, material ids and bone weights from the SDF -> meshoptimizer simplification -> assets/characters/<id>.{json,bin}
//   node tools/build_characters.mjs [id ...] [--res 0.0026]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MeshoptSimplifier } from 'meshoptimizer';
import { buildHuman } from '../src/assets/sdf_human.js';
import { CAST } from '../src/assets/cast.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const OUT = path.join(ROOT, 'assets/characters');
fs.mkdirSync(OUT, { recursive: true });
const args = process.argv.slice(2);
const resI = args.indexOf('--res');
const RES = resI >= 0 ? Number(args[resI + 1]) : 0.0026;
const HEAD_ONLY = args.includes('--head'); // look-dev: mesh only the head and shoulders
const ids = args.filter((a, i) => !a.startsWith('--') && (resI < 0 || i !== resI + 1));
await MeshoptSimplifier.ready;
MeshoptSimplifier.useExperimentalFeatures = true;

for (const id of ids.length ? ids : Object.keys(CAST)) build(id, CAST[id]);

function build(id, spec) {
  const T0 = Date.now();
  const H = buildHuman(spec);
  const M = H.model;
  const h = RES;
  const lo = M.lo.slice(), hi = M.hi.slice();
  if (HEAD_ONLY) { lo[1] = H.head.chinY - 0.12; lo[0] = Math.max(lo[0], -0.25); hi[0] = Math.min(hi[0], 0.25); }
  const nx = Math.ceil((hi[0] - lo[0]) / h) + 1, ny = Math.ceil((hi[1] - lo[1]) / h) + 1, nz = Math.ceil((hi[2] - lo[2]) / h) + 1;
  // coarse grid (4 cells) to skip points far from the surface
  const C = 4, cnx = Math.ceil(nx / C) + 1, cny = Math.ceil(ny / C) + 1, cnz = Math.ceil(nz / C) + 1;
  const coarse = new Float32Array(cnx * cny * cnz);
  for (let k = 0; k < cnz; k++) for (let j = 0; j < cny; j++) for (let i = 0; i < cnx; i++)
    coarse[i + cnx * (j + cny * k)] = M.eval(lo[0] + i * C * h, lo[1] + j * C * h, lo[2] + k * C * h);
  const band = C * h * 1.9 + 0.004;
  let exact = 0;
  const value = (i, j, k) => {
    const dc = coarse[Math.round(i / C) + cnx * (Math.round(j / C) + cny * Math.round(k / C))];
    if (Math.abs(dc) > band) return dc;
    exact++;
    return M.eval(lo[0] + i * h, lo[1] + j * h, lo[2] + k * h);
  };
  const slice = k => { const s = new Float32Array(nx * ny); for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) s[i + nx * j] = value(i, j, k); return s; };

  const pos = [];          // vertex positions
  const quads = [];        // [a, b, c, d, flip]
  const cnxy = (nx - 1) * (ny - 1);
  let prevCells = new Int32Array(cnxy).fill(-1), curCells = new Int32Array(cnxy).fill(-1);
  let sA = slice(0), sB = slice(1);
  let sPrev = null; // slice k-1 (for x/y edges we need values at z = k only)
  const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const cv = new Float32Array(8);
  for (let k = 0; k < nz - 1; k++) {
    curCells.fill(-1);
    for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      let mask = 0, n = 0;
      for (let c = 0; c < 8; c++) {
        const di = c & 1, dj = (c >> 1) & 1, dk = (c >> 2) & 1;
        const v = (dk ? sB : sA)[i + di + nx * (j + dj)];
        cv[c] = v; if (v < 0) { mask |= 1 << c; n++; }
      }
      if (n === 0 || n === 8) continue;
      let px = 0, py = 0, pz = 0, cnt = 0;
      for (const [a, b] of E) {
        const va = cv[a], vb = cv[b];
        if ((va < 0) === (vb < 0)) continue;
        const t = va / (va - vb);
        const ax = a & 1, ay = (a >> 1) & 1, az = (a >> 2) & 1, bx = b & 1, by = (b >> 1) & 1, bz = (b >> 2) & 1;
        px += ax + (bx - ax) * t; py += ay + (by - ay) * t; pz += az + (bz - az) * t; cnt++;
      }
      curCells[i + (nx - 1) * j] = pos.length / 3;
      pos.push(lo[0] + (i + px / cnt) * h, lo[1] + (j + py / cnt) * h, lo[2] + (k + pz / cnt) * h);
    }
    // faces: edges that start at grid points of slice k
    for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const c0 = curCells[i + (nx - 1) * j];
      if (c0 < 0) continue;
      const v0 = sA[i + nx * j];
      // z edge (i,j,k)->(i,j,k+1): cells (i-1..i, j-1..j) in slab k
      if (i > 0 && j > 0) {
        const v1 = sB[i + nx * j];
        if ((v0 < 0) !== (v1 < 0)) quads.push(curCells[i - 1 + (nx - 1) * (j - 1)], curCells[i + (nx - 1) * (j - 1)], c0, curCells[i - 1 + (nx - 1) * j]);
      }
      if (k > 0) {
        // x edge (i,j,k)->(i+1,j,k): cells (i, j-1..j) in slabs k-1, k
        if (j > 0) {
          const v1 = sA[i + 1 + nx * j];
          if ((v0 < 0) !== (v1 < 0)) quads.push(prevCells[i + (nx - 1) * (j - 1)], prevCells[i + (nx - 1) * j], c0, curCells[i + (nx - 1) * (j - 1)]);
        }
        // y edge (i,j,k)->(i,j+1,k): cells (i-1..i, j) in slabs k-1, k
        if (i > 0) {
          const v1 = sA[i + nx * (j + 1)];
          if ((v0 < 0) !== (v1 < 0)) quads.push(prevCells[i - 1 + (nx - 1) * j], prevCells[i + (nx - 1) * j], c0, curCells[i - 1 + (nx - 1) * j]);
        }
      }
    }
    [prevCells, curCells] = [curCells, prevCells];
    sPrev = sA; sA = sB; sB = k + 2 < nz ? slice(k + 2) : sA;
  }
  void sPrev;
  const nv = pos.length / 3;
  const P = new Float32Array(pos);
  // project vertices onto the surface and take normals from the field gradient
  const N = new Float32Array(nv * 3);
  const e = h * 0.35;
  const grad = (x, y, z) => [M.eval(x + e, y, z) - M.eval(x - e, y, z), M.eval(x, y + e, z) - M.eval(x, y - e, z), M.eval(x, y, z + e) - M.eval(x, y, z - e)];
  for (let v = 0; v < nv; v++) {
    let x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
    const x0 = x, y0 = y, z0 = z;
    for (let it = 0; it < 2; it++) {
      const d = M.eval(x, y, z);
      const g = grad(x, y, z); const gl = Math.hypot(...g) || 1;
      x -= d * g[0] / gl; y -= d * g[1] / gl; z -= d * g[2] / gl;
    }
    // stay near the original cell so thin features do not collapse
    const dx = x - x0, dy = y - y0, dz = z - z0, dl = Math.hypot(dx, dy, dz);
    if (dl > h * 0.9) { const s = h * 0.9 / dl; x = x0 + dx * s; y = y0 + dy * s; z = z0 + dz * s; }
    P[v * 3] = x; P[v * 3 + 1] = y; P[v * 3 + 2] = z;
    const g = grad(x, y, z); const gl = Math.hypot(...g) || 1;
    N[v * 3] = g[0] / gl; N[v * 3 + 1] = g[1] / gl; N[v * 3 + 2] = g[2] / gl;
  }
  // triangles, wound so the face normal agrees with the field gradient
  const tris = [];
  const fn = (a, b, c) => {
    const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2];
    const vx = P[c * 3] - P[a * 3], vy = P[c * 3 + 1] - P[a * 3 + 1], vz = P[c * 3 + 2] - P[a * 3 + 2];
    const nx_ = uy * vz - uz * vy, ny_ = uz * vx - ux * vz, nz_ = ux * vy - uy * vx;
    return nx_ * (N[a * 3] + N[b * 3] + N[c * 3]) + ny_ * (N[a * 3 + 1] + N[b * 3 + 1] + N[c * 3 + 1]) + nz_ * (N[a * 3 + 2] + N[b * 3 + 2] + N[c * 3 + 2]);
  };
  const tri = (a, b, c) => { if (a < 0 || b < 0 || c < 0 || a === b || b === c || a === c) return; if (fn(a, b, c) >= 0) tris.push(a, b, c); else tris.push(a, c, b); };
  const d2 = (a, b) => (P[a * 3] - P[b * 3]) ** 2 + (P[a * 3 + 1] - P[b * 3 + 1]) ** 2 + (P[a * 3 + 2] - P[b * 3 + 2]) ** 2;
  for (let q = 0; q < quads.length; q += 4) {
    const [a, b, c, d] = [quads[q], quads[q + 1], quads[q + 2], quads[q + 3]];
    if (d2(a, c) < d2(b, d)) { tri(a, b, c); tri(a, c, d); } else { tri(a, b, d); tri(b, c, d); }
  }
  // per-vertex material, colour and bone weights from the field
  const boneIndex = Object.fromEntries(H.bones.map((b, i) => [b[0], i]));
  const COL = new Float32Array(nv * 3), MAT = new Uint8Array(nv), SI = new Uint8Array(nv * 4), SW = new Float32Array(nv * 4);
  const out = { prims: [], layer: null, mat: 0 };
  const sigma = 0.011;
  for (let v = 0; v < nv; v++) {
    const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
    out.prims.length = 0;
    // sample slightly inside so the winning layer is the one this surface belongs to
    M.eval(x - N[v * 3] * h * 0.3, y - N[v * 3 + 1] * h * 0.3, z - N[v * 3 + 2] * h * 0.3, out);
    const mi = H.remat(x, y, z, Math.max(0, out.mat));
    MAT[v] = mi;
    const mdef = M.mats[mi];
    let col = mdef.color;
    if (mdef.type === 'skin' && mdef.name === 'skin') col = H.paint(x, y, z, col);
    COL[v * 3] = col[0]; COL[v * 3 + 1] = col[1]; COL[v * 3 + 2] = col[2];
    const wb = new Float32Array(H.bones.length);
    for (let i = 0; i < out.prims.length; i += 2) {
      const p = out.prims[i], d = out.prims[i + 1];
      if (!p.bone) continue;
      wb[boneIndex[p.bone]] += Math.exp(-Math.max(d, 0) / sigma) * (d < 0.002 ? 1.5 : 1);
    }
    const order = [...wb.keys()].sort((a, b) => wb[b] - wb[a]).slice(0, 4);
    let tot = 0; for (const o of order) tot += wb[o];
    order.forEach((o, n) => { SI[v * 4 + n] = o; SW[v * 4 + n] = tot > 0 ? wb[o] / tot : (n === 0 ? 1 : 0); });
  }
  // simplify, keeping colour and material borders
  const attrs = new Float32Array(nv * 6);
  for (let v = 0; v < nv; v++) { attrs.set([N[v * 3], N[v * 3 + 1], N[v * 3 + 2], COL[v * 3], COL[v * 3 + 1], COL[v * 3 + 2]], v * 6); }
  const idx = new Uint32Array(tris);
  const target = Math.min(idx.length, (spec.tris || 70000) * 3);
  const [simp, err] = MeshoptSimplifier.simplifyWithAttributes(idx, P, 3, attrs, 6, [0.25, 0.25, 0.25, 1.5, 1.5, 1.5], null, target, 0.02, []);
  // compact
  const remap = new Int32Array(nv).fill(-1);
  let n2 = 0;
  for (const i of simp) if (remap[i] < 0) remap[i] = n2++;
  const big = n2 > 65535;
  const I2 = big ? new Uint32Array(simp.length) : new Uint16Array(simp.length);
  for (let i = 0; i < simp.length; i++) I2[i] = remap[simp[i]];
  const P2 = new Float32Array(n2 * 3), N2 = new Int8Array(n2 * 4), C2 = new Uint8Array(n2 * 4), S2 = new Uint8Array(n2 * 4), W2 = new Uint8Array(n2 * 4);
  for (let v = 0; v < nv; v++) {
    const r = remap[v]; if (r < 0) continue;
    for (let a = 0; a < 3; a++) { P2[r * 3 + a] = P[v * 3 + a]; N2[r * 4 + a] = Math.round(N[v * 3 + a] * 127); C2[r * 4 + a] = Math.round(Math.min(1, COL[v * 3 + a]) * 255); }
    C2[r * 4 + 3] = MAT[v];
    let ws = 0; const q = [];
    for (let a = 0; a < 4; a++) { q.push(Math.round(SW[v * 4 + a] * 255)); ws += q[a]; }
    q[0] += 255 - ws;
    for (let a = 0; a < 4; a++) { S2[r * 4 + a] = SI[v * 4 + a]; W2[r * 4 + a] = q[a]; }
  }
  const parts = [['pos', P2], ['nrm', N2], ['col', C2], ['si', S2], ['sw', W2], ['idx', I2]];
  let off = 0; const buffers = {}; const bufs = [];
  for (const [name, arr] of parts) {
    const pad = (4 - (off % 4)) % 4; if (pad) { bufs.push(Buffer.alloc(pad)); off += pad; }
    buffers[name] = { offset: off, length: arr.length, type: arr.constructor.name };
    bufs.push(Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength)); off += arr.byteLength;
  }
  fs.writeFileSync(path.join(OUT, `${id}.bin`), Buffer.concat(bufs));
  const meta = {
    id, height: spec.height, sex: spec.sex, age: spec.age, glasses: !!spec.glasses, eyeColor: spec.eyes,
    vertices: n2, triangles: I2.length / 3, buffers,
    bones: H.bones, eyes: H.eyes, head: H.head, mats: M.mats.map(m => ({ name: m.name, color: m.color, rough: m.rough, type: m.type })),
  };
  fs.writeFileSync(path.join(OUT, `${id}.json`), JSON.stringify(meta));
  console.log(`${id}: grid ${nx}x${ny}x${nz}, ${exact} exact samples, ${nv} verts / ${tris.length / 3} tris -> ${n2} / ${I2.length / 3} (err ${err.toFixed(4)}), ${(off / 1024 / 1024).toFixed(2)} MB, ${((Date.now() - T0) / 1000).toFixed(1)} s`);
}
