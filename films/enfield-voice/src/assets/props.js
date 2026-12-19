// Procedural 1970s props: furniture, the reel-to-reel tape recorder, microphones, lamps, paper.
// Everything is built from bevelled, lathed and extruded shapes with procedural textures; no model files.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as TX from './textures.js';
import { rng } from '../core/util.js';

// ---------------- helpers ----------------
export const std = (color, rough = 0.7, metal = 0, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...extra });
export function rbox(w, h, d, r = 0.01, seg = 3) { return new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4)); }
export function mesh(geo, mat, { pos = [0, 0, 0], rot = [0, 0, 0], cast = true, receive = true, name } = {}) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(...pos); m.rotation.set(...rot);
  m.castShadow = cast; m.receiveShadow = receive;
  if (name) m.name = name;
  return m;
}
const G = (...kids) => { const g = new THREE.Group(); for (const k of kids) g.add(k); return g; };
/** world-scale UVs on a box so textures keep their real size: repeat = size / tile */
function texMat(set, tile, opts = {}) {
  const { ns, ...base } = opts;
  const m = new THREE.MeshStandardMaterial({ roughness: 0.8, ...base });
  for (const k of ['map', 'normalMap', 'roughnessMap']) if (set[k]) { m[k] = set[k].clone(); m[k].needsUpdate = true; m[k].repeat.set(tile[0], tile[1]); }
  if (m.normalMap) m.normalScale = new THREE.Vector2(ns ?? 1, ns ?? 1);
  return m;
}
export { texMat };
/** a soft cushion: a rounded box whose faces bulge */
function cushion(w, h, d, r, bulge = 0.012, seed = 1) {
  const g = rbox(w, h, d, r, 4);
  const p = g.attributes.position, R = rng(seed);
  const ph = R() * 6;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) / (w / 2), y = p.getY(i) / (h / 2), z = p.getZ(i) / (d / 2);
    const b = (1 - x * x) * (1 - z * z);
    p.setY(i, p.getY(i) + Math.sign(y) * bulge * b + 0.002 * Math.sin(x * 9 + ph) * Math.sin(z * 7) * (y > 0 ? 1 : 0));
  }
  g.computeVertexNormals();
  return g;
}
export { cushion };

// ---------------- furniture ----------------
export function chestOfDrawers({ w = 0.86, h = 0.78, d = 0.44, wood = 'teak' } = {}) {
  const W = TX.wood(wood), mat = texMat(W, [1.2, 1], { ns: 1 });
  const g = new THREE.Group();
  g.add(mesh(rbox(w, 0.025, d + 0.01, 0.006), mat, { pos: [0, h - 0.0125, 0.005] }));        // top
  g.add(mesh(rbox(w - 0.02, h - 0.1, d - 0.02, 0.004), mat, { pos: [0, (h - 0.1) / 2 + 0.07, -0.01] })); // carcass
  g.add(mesh(rbox(w - 0.04, 0.06, d - 0.06, 0.004), std(0x24160c, 0.6), { pos: [0, 0.035, -0.01] }));     // plinth
  const handle = std(0xb08a4a, 0.3, 1);
  const dh = (h - 0.13) / 3;
  for (let i = 0; i < 3; i++) {
    const y = 0.085 + dh * (i + 0.5);
    g.add(mesh(rbox(w - 0.035, dh - 0.012, 0.022, 0.004), mat, { pos: [0, y, d / 2 - 0.012] }));
    const hg = new THREE.TorusGeometry(0.035, 0.0045, 6, 16, Math.PI); hg.rotateZ(Math.PI);
    for (const s of [-1, 1]) g.add(mesh(hg, handle, { pos: [s * w * 0.27, y + 0.012, d / 2 + 0.004], cast: false }));
  }
  return g;
}

export function wardrobe({ w = 1.0, h = 1.9, d = 0.55 } = {}) {
  const mat = texMat(TX.wood('dark'), [1, 2]);
  const g = new THREE.Group();
  g.add(mesh(rbox(w, h, d, 0.01), mat, { pos: [0, h / 2, 0] }));
  for (const s of [-1, 1]) {
    g.add(mesh(rbox(w / 2 - 0.02, h - 0.14, 0.02, 0.006), mat, { pos: [s * w / 4, h / 2 + 0.02, d / 2 + 0.008] }));
    g.add(mesh(rbox(w / 2 - 0.12, h - 0.4, 0.012, 0.01), mat, { pos: [s * w / 4, h / 2 + 0.02, d / 2 + 0.02] }));
    g.add(mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.12, 8), std(0xa08040, 0.3, 1), { pos: [s * 0.04, h * 0.55, d / 2 + 0.035] }));
  }
  return g;
}

/** single bed with a candlewick bedspread; `rumple` lifts the covers (someone is in it) */
export function bed({ w = 0.92, l = 1.95, spread = 'candlewick', headboard = 'teak' } = {}) {
  const g = new THREE.Group();
  const wood = texMat(TX.wood(headboard), [1, 1]);
  const legH = 0.12, matH = 0.2, top = legH + 0.12 + matH;
  g.add(mesh(rbox(w + 0.04, 0.16, l, 0.01), wood, { pos: [0, legH + 0.08, 0] }));                         // base
  g.add(mesh(rbox(w + 0.06, 0.95, 0.045, 0.02), wood, { pos: [0, 0.475, -l / 2 - 0.02] }));             // headboard
  g.add(mesh(rbox(w * 0.8, 0.3, 0.02, 0.06), texMat(TX.fabric('velour'), [1, 1]), { pos: [0, 0.7, -l / 2 + 0.01] }));
  g.add(mesh(cushion(w, matH, l - 0.02, 0.06, 0.01, 3), std(0xd8d0c0, 0.9), { pos: [0, legH + 0.12 + matH / 2, 0] }));
  // pillow
  const pil = mesh(cushion(w * 0.72, 0.12, 0.42, 0.06, 0.04, 5), texMat(TX.fabric('candlewick'), [1, 1], { color: 0xf0ece0 }), { pos: [0, top + 0.06, -l / 2 + 0.26], rot: [-0.25, 0, 0] });
  g.add(pil);
  // bedspread: a draped sheet over the mattress, hanging down the sides
  const sp = drape(w + 0.12, l - 0.36, 0.3, 11);
  const sm = texMat(TX.fabric(spread), [3, 5], { ns: 1.2 });
  const spm = mesh(sp, sm, { pos: [0, top + 0.012, 0.18] });
  g.add(spm);
  g.userData = { top, spread: spm, pillow: pil };
  return g;
}
/** a sheet lying on a box of width w and length l, falling `drop` down the sides, with folds */
export function drape(w, l, drop, seed = 1, nx = 40, nz = 50) {
  const R = rng(seed), ph = [R() * 6, R() * 6, R() * 6];
  const W = w + drop * 2, L = l + drop;
  const geo = new THREE.PlaneGeometry(W, L, nx, nz); geo.rotateX(-Math.PI / 2);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), z = p.getZ(i) + drop / 2, y = 0;
    const ox = Math.max(0, Math.abs(x) - w / 2), oz = Math.max(0, z - l / 2);
    const over = Math.max(ox, oz);
    if (over > 0) { // fold over the edge and hang
      const bendR = 0.04;
      const a = Math.min(over / bendR, Math.PI / 2);
      const hang = Math.max(0, over - bendR * Math.PI / 2);
      const out = bendR * Math.sin(a), down = bendR * (1 - Math.cos(a)) + hang;
      if (ox >= oz) x = Math.sign(x) * (w / 2 + out + hang * 0.05); else z = l / 2 + out + hang * 0.05;
      y = -down;
    }
    const fold = 0.008 * Math.sin(x * 14 + ph[0] + z * 3) + 0.006 * Math.sin(z * 9 + ph[1]) + (over > 0 ? 0.02 * Math.sin((ox >= oz ? z : x) * 22 + ph[2]) * Math.min(1, over * 6) : 0);
    if (over > 0) { if (ox >= oz) x += Math.sign(x) * fold; else z += fold; } else y += fold * 0.6;
    p.setXYZ(i, x, y, z - drop / 2);
  }
  geo.computeVertexNormals();
  return geo;
}

export function armchair({ fabric = 'tweedchair', color = 0xffffff } = {}) {
  const g = new THREE.Group();
  const fm = texMat(TX.fabric(fabric), [2, 2], { color, roughness: 0.95, ns: 1.4 });
  const legs = std(0x2a180c, 0.5);
  g.add(mesh(cushion(0.66, 0.22, 0.7, 0.05, 0.01, 1), fm, { pos: [0, 0.28, 0] }));                 // base
  g.add(mesh(cushion(0.56, 0.12, 0.56, 0.05, 0.03, 2), fm, { pos: [0, 0.45, 0.04] }));              // seat cushion
  g.add(mesh(cushion(0.66, 0.62, 0.17, 0.07, 0.01, 3), fm, { pos: [0, 0.66, -0.27], rot: [-0.12, 0, 0] })); // back
  g.add(mesh(cushion(0.52, 0.42, 0.1, 0.06, 0.03, 4), fm, { pos: [0, 0.66, -0.17], rot: [-0.14, 0, 0] }));  // back cushion
  for (const s of [-1, 1]) {
    g.add(mesh(cushion(0.13, 0.36, 0.72, 0.05, 0.008, 5 + s), fm, { pos: [s * 0.34, 0.47, 0.0] }));          // arms
    for (const z of [-0.3, 0.3]) g.add(mesh(new THREE.CylinderGeometry(0.018, 0.012, 0.17, 10), legs, { pos: [s * 0.3, 0.085, z] }));
  }
  g.userData.seat = new THREE.Vector3(0, 0.51, 0.06);
  return g;
}

export function sofa() {
  const g = new THREE.Group();
  const fm = texMat(TX.fabric('velour'), [3, 1], { roughness: 1.0, ns: 1.2 });
  g.add(mesh(cushion(1.8, 0.24, 0.82, 0.05, 0.01, 7), fm, { pos: [0, 0.27, 0] }));
  for (const x of [-0.42, 0.42]) g.add(mesh(cushion(0.8, 0.13, 0.62, 0.05, 0.03, 8), fm, { pos: [x, 0.45, 0.07] }));
  g.add(mesh(cushion(1.8, 0.5, 0.18, 0.06, 0.01, 9), fm, { pos: [0, 0.62, -0.32], rot: [-0.1, 0, 0] }));
  for (const s of [-1, 1]) g.add(mesh(cushion(0.14, 0.34, 0.82, 0.05, 0.01, 10), fm, { pos: [s * 0.88, 0.46, 0] }));
  return g;
}

/** a wooden dining chair with a vinyl seat (the chair the police officer reported moving) */
export function diningChair() {
  const g = new THREE.Group();
  const wood = texMat(TX.wood('teak'), [0.5, 1]);
  const legGeo = new THREE.CylinderGeometry(0.016, 0.012, 0.44, 10);
  for (const x of [-0.19, 0.19]) for (const z of [-0.18, 0.18]) g.add(mesh(legGeo, wood, { pos: [x, 0.22, z] }));
  g.add(mesh(cushion(0.44, 0.05, 0.42, 0.02, 0.012, 11), std(0x5a2a18, 0.35), { pos: [0, 0.465, 0] }));
  g.add(mesh(rbox(0.44, 0.035, 0.42, 0.008), wood, { pos: [0, 0.43, 0] }));
  for (const x of [-0.19, 0.19]) g.add(mesh(new THREE.CylinderGeometry(0.014, 0.016, 0.48, 10), wood, { pos: [x, 0.68, -0.19], rot: [-0.08, 0, 0] }));
  g.add(mesh(rbox(0.42, 0.11, 0.025, 0.01), wood, { pos: [0, 0.86, -0.2], rot: [-0.08, 0, 0] }));
  g.add(mesh(rbox(0.38, 0.025, 0.02, 0.006), wood, { pos: [0, 0.66, -0.19], rot: [-0.08, 0, 0] }));
  return g;
}

export function dropLeafTable() {
  const g = new THREE.Group();
  const wood = texMat(TX.wood('teak'), [1, 1]);
  g.add(mesh(rbox(1.1, 0.03, 0.8, 0.01), wood, { pos: [0, 0.74, 0] }));
  g.add(mesh(rbox(1.0, 0.08, 0.7, 0.006), wood, { pos: [0, 0.68, 0] }));
  for (const x of [-0.48, 0.48]) for (const z of [-0.33, 0.33]) g.add(mesh(new THREE.CylinderGeometry(0.022, 0.016, 0.7, 10), wood, { pos: [x, 0.35, z] }));
  return g;
}

/** a 1970s television: wood-effect cabinet, curved screen, knobs, on splayed legs */
export function television({ on = false } = {}) {
  const g = new THREE.Group();
  const cab = texMat(TX.wood('teak'), [1, 1], { roughness: 0.35 });
  g.add(mesh(rbox(0.66, 0.5, 0.42, 0.03), cab, { pos: [0, 0.68, 0] }));
  g.add(mesh(rbox(0.6, 0.44, 0.02, 0.02), std(0x1a1816, 0.5), { pos: [0, 0.68, 0.205] }));
  const scr = new THREE.SphereGeometry(1.2, 32, 32, Math.PI / 2 - 0.2, 0.4, Math.PI / 2 - 0.15, 0.3);
  const screenMat = std(on ? 0x203040 : 0x0e1210, 0.12, 0.0, { emissive: on ? 0x5a7a9a : 0x000000, emissiveIntensity: on ? 0.6 : 0 });
  const s = mesh(scr, screenMat, { pos: [-0.06, 0.68, 0.215 - 1.2 + 0.015], cast: false });
  s.rotation.y = 0; g.add(s);
  const knob = std(0xb0b0b0, 0.25, 1);
  for (let i = 0; i < 3; i++) g.add(mesh(new THREE.CylinderGeometry(0.014, 0.016, 0.02, 16), knob, { pos: [0.25, 0.8 - i * 0.07, 0.22], rot: [Math.PI / 2, 0, 0] }));
  for (const x of [-0.26, 0.26]) for (const z of [-0.14, 0.14]) g.add(mesh(new THREE.CylinderGeometry(0.012, 0.007, 0.44, 8), std(0x1a120a, 0.4), { pos: [x * 1.05, 0.21, z * 1.05], rot: [z * 0.6, 0, -x * 0.35] }));
  g.userData.screen = screenMat;
  return g;
}

/** a wall-mounted gas fire with glowing radiants in a tiled surround */
export function gasFire() {
  const g = new THREE.Group();
  const tile = std(0x6a4a32, 0.35);
  g.add(mesh(rbox(1.2, 1.05, 0.12, 0.01), tile, { pos: [0, 0.525, 0] }));
  g.add(mesh(rbox(1.36, 0.06, 0.28, 0.01), std(0x3a2a1c, 0.4), { pos: [0, 1.08, 0.06] }));          // mantel
  g.add(mesh(rbox(1.3, 0.06, 0.38, 0.01), tile, { pos: [0, 0.03, 0.14] }));                          // hearth
  g.add(mesh(rbox(0.56, 0.5, 0.2, 0.02), std(0xb8b0a0, 0.3, 0.6), { pos: [0, 0.36, 0.12] }));       // fire body
  const glow = new THREE.MeshStandardMaterial({ color: 0x220800, emissive: 0xff5a14, emissiveIntensity: 2.2, roughness: 0.8 });
  for (let i = 0; i < 4; i++) g.add(mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.22, 12), glow, { pos: [-0.165 + i * 0.11, 0.33, 0.2], cast: false }));
  g.add(mesh(rbox(0.5, 0.06, 0.04, 0.01), std(0x2a2a2a, 0.5, 0.5), { pos: [0, 0.16, 0.22] }));
  g.userData.glow = glow;
  return g;
}

/** a floor lamp: turned pole and a pleated fabric shade with a bulb */
export function standardLamp({ on = true } = {}) {
  const g = new THREE.Group();
  const brass = std(0x8a6a30, 0.35, 1);
  const pts = [[0, 0], [0.16, 0], [0.16, 0.02], [0.05, 0.05], [0.015, 0.08], [0.015, 1.45], [0.03, 1.47], [0, 1.48]].map(([x, y]) => new THREE.Vector2(x, y));
  g.add(mesh(new THREE.LatheGeometry(pts, 24), brass, { pos: [0, 0, 0] }));
  const shadeGeo = new THREE.CylinderGeometry(0.16, 0.26, 0.3, 32, 1, true);
  const sp = shadeGeo.attributes.position;
  for (let i = 0; i < sp.count; i++) { const a = Math.atan2(sp.getZ(i), sp.getX(i)); const k = 1 + 0.02 * Math.cos(a * 24); sp.setX(i, sp.getX(i) * k); sp.setZ(i, sp.getZ(i) * k); }
  shadeGeo.computeVertexNormals();
  const shadeMat = new THREE.MeshStandardMaterial({ color: 0xd8b880, roughness: 0.9, side: THREE.DoubleSide, emissive: 0xffb060, emissiveIntensity: on ? 0.55 : 0, transparent: false });
  g.add(mesh(shadeGeo, shadeMat, { pos: [0, 1.5, 0], cast: false }));
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.03, 12, 8), new THREE.MeshBasicMaterial({ color: on ? 0xffe0b0 : 0x333333 }));
  bulb.position.set(0, 1.47, 0); g.add(bulb);
  g.userData = { shade: shadeMat, bulb, bulbPos: new THREE.Vector3(0, 1.47, 0) };
  return g;
}

export function pictureFrame({ w = 0.34, h = 0.26, kind = 'window' } = {}) {
  const g = new THREE.Group();
  g.add(mesh(rbox(w, h, 0.025, 0.004), std(0x5a3a1a, 0.4), {}));
  g.add(mesh(new THREE.PlaneGeometry(w - 0.05, h - 0.05), new THREE.MeshStandardMaterial({ map: TX.photo(kind).map, roughness: 0.25 }), { pos: [0, 0, 0.0135], cast: false }));
  return g;
}

/** a sash/casement window for an interior wall: frame, glazing bars, glass, net curtain and curtains */
export function interiorWindow({ w = 1.2, h = 1.1, curtains = 'curtain', open = 0.25, night = 0x0a1424 } = {}) {
  const g = new THREE.Group();
  const frame = std(0xe8e4da, 0.45);
  const t = 0.05;
  for (const [x, y, sw, sh] of [[0, h / 2, w, t], [0, -h / 2, w, t], [-w / 2, 0, t, h], [w / 2, 0, t, h], [0, h * 0.18, w, t * 0.7], [0, 0, t * 0.7, h]]) g.add(mesh(rbox(sw, sh, 0.06, 0.006), frame, { pos: [x, y, 0] }));
  g.add(mesh(rbox(w + 0.12, 0.04, 0.16, 0.01), frame, { pos: [0, -h / 2 - 0.03, 0.06] }));        // sill
  const glass = new THREE.MeshPhysicalMaterial({ color: night, roughness: 0.05, metalness: 0, emissive: night, emissiveIntensity: 1, reflectivity: 0.6, clearcoat: 1 });
  g.add(mesh(new THREE.PlaneGeometry(w, h), glass, { pos: [0, 0, -0.01], cast: false }));
  const net = new THREE.MeshStandardMaterial({ map: TX.lace().map, transparent: true, side: THREE.DoubleSide, roughness: 1, depthWrite: false, alphaTest: 0.02 });
  const ng = new THREE.PlaneGeometry(w, h * 0.98, 60, 1); const np = ng.attributes.position;
  for (let i = 0; i < np.count; i++) np.setZ(i, 0.012 * Math.sin(np.getX(i) * 40));
  ng.computeVertexNormals();
  g.add(mesh(ng, net, { pos: [0, 0, 0.05], cast: false }));
  if (curtains) { // heavy curtains, gathered
    const cm = texMat(TX.fabric(curtains), [1.5, 2.5], { side: THREE.DoubleSide, roughness: 0.95 });
    for (const s of [-1, 1]) {
      const cw = w * (0.5 - open * 0.45) + 0.2;
      const cg = new THREE.PlaneGeometry(cw, h + 0.5, 50, 1); const cp = cg.attributes.position;
      for (let i = 0; i < cp.count; i++) cp.setZ(i, 0.03 * Math.sin(cp.getX(i) / cw * 9 * Math.PI) + 0.015 * Math.sin(cp.getX(i) * 61));
      cg.computeVertexNormals();
      g.add(mesh(cg, cm, { pos: [s * (w / 2 + 0.1 - cw / 2), 0.05, 0.12] }));
    }
    g.add(mesh(new THREE.CylinderGeometry(0.012, 0.012, w + 0.5, 8), std(0x8a6a30, 0.4, 1), { pos: [0, h / 2 + 0.25, 0.13], rot: [0, 0, Math.PI / 2] }));
  }
  g.userData.glass = glass;
  return g;
}

export function panelDoor({ w = 0.78, h = 1.98, color = 0xe2dccc } = {}) {
  const g = new THREE.Group();
  const paint = std(color, 0.4);
  const leaf = new THREE.Group();
  leaf.add(mesh(rbox(w, h, 0.04, 0.004), paint, { pos: [w / 2, h / 2, 0] }));
  for (let i = 0; i < 4; i++) leaf.add(mesh(rbox(w * 0.7, h * 0.18, 0.012, 0.01), paint, { pos: [w / 2, h * (0.15 + i * 0.22), 0.022] }));
  leaf.add(mesh(new THREE.SphereGeometry(0.026, 12, 8), std(0xb09050, 0.25, 1), { pos: [w - 0.07, 1.0, 0.05] }));
  g.add(leaf);
  for (const [x, y, sw, sh] of [[-0.03, h / 2, 0.06, h + 0.06], [w + 0.03, h / 2, 0.06, h + 0.06], [w / 2, h + 0.03, w + 0.12, 0.06]]) g.add(mesh(rbox(sw, sh, 0.07, 0.006), paint, { pos: [x, y, 0] }));
  g.userData.leaf = leaf;
  return g;
}

/** a ceiling pendant with a fabric shade */
export function pendant({ on = true, drop = 0.5 } = {}) {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(0.004, 0.004, drop, 6), std(0xeeeeee, 0.5), { pos: [0, -drop / 2, 0], cast: false }));
  const sg = new THREE.SphereGeometry(0.2, 32, 16, 0, Math.PI * 2, 0.35, 1.55);
  const shade = new THREE.MeshStandardMaterial({ color: 0xe8c090, side: THREE.DoubleSide, roughness: 0.9, emissive: 0xffb060, emissiveIntensity: on ? 0.5 : 0 });
  g.add(mesh(sg, shade, { pos: [0, -drop - 0.12, 0], cast: false }));
  g.userData = { shade, bulbPos: new THREE.Vector3(0, -drop - 0.1, 0) };
  return g;
}

// ---------------- the tape recorder ----------------
/** a reel-to-reel recorder in the style of mid-70s portable machines (unbranded): reels, heads, VU meters, keys */
export function reelToReel() {
  const g = new THREE.Group();
  const W = 0.44, H = 0.13, D = 0.38;
  const alu = texMat(TX.brushed(), [1, 1], { color: 0xc8c8c8, metalness: 0.9, roughness: 0.35 });
  const black = std(0x101012, 0.45);
  const wood = texMat(TX.wood('teak'), [1, 0.4], { roughness: 0.4 });
  g.add(mesh(rbox(W, H, D, 0.012), black, { pos: [0, H / 2, 0] }));
  for (const s of [-1, 1]) g.add(mesh(rbox(0.018, H + 0.01, D + 0.004, 0.006), wood, { pos: [s * (W / 2 + 0.006), H / 2 + 0.002, 0] }));
  const deck = mesh(rbox(W - 0.012, 0.006, D - 0.012, 0.002), alu, { pos: [0, H + 0.002, 0] });
  g.add(deck);
  // reels
  const reels = [];
  const reelGeo = (() => {
    const shape = new THREE.Shape(); shape.absarc(0, 0, 0.088, 0, Math.PI * 2);
    for (let i = 0; i < 3; i++) { const a = i * 2.094 + 0.5, h = new THREE.Path(); h.absarc(Math.cos(a) * 0.052, Math.sin(a) * 0.052, 0.024, 0, Math.PI * 2, true); shape.holes.push(h); }
    const hub = new THREE.Path(); hub.absarc(0, 0, 0.012, 0, Math.PI * 2, true); shape.holes.push(hub);
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.0025, bevelEnabled: true, bevelSize: 0.0008, bevelThickness: 0.0008, bevelSegments: 1, curveSegments: 48 });
    geo.rotateX(-Math.PI / 2);
    return geo;
  })();
  const flangeMat = new THREE.MeshPhysicalMaterial({ color: 0x9aa0a8, roughness: 0.15, metalness: 0.0, transmission: 0, transparent: true, opacity: 0.88, clearcoat: 1 });
  const tapeMat = std(0x2a1a10, 0.55);
  for (const [i, x] of [[0, -0.105], [1, 0.105]]) {
    const r = new THREE.Group();
    r.add(mesh(reelGeo, flangeMat, { pos: [0, 0.0, 0] }));
    r.add(mesh(reelGeo, flangeMat, { pos: [0, 0.016, 0] }));
    const pack = mesh(new THREE.CylinderGeometry(1, 1, 0.0125, 48), tapeMat, { pos: [0, 0.0085, 0] });
    r.add(pack);
    r.add(mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.022, 16), std(0xe0e0e0, 0.3, 0.6), { pos: [0, 0.01, 0] }));
    r.position.set(x, H + 0.018, -0.045);
    r.userData.pack = pack;
    g.add(r); reels.push(r);
    g.add(mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.05, 8), std(0xdddddd, 0.2, 1), { pos: [x, H + 0.02, -0.045] }));
  }
  // head block, capstan, pinch roller, tape path
  g.add(mesh(rbox(0.13, 0.028, 0.045, 0.006), alu, { pos: [0, H + 0.016, 0.075] }));
  g.add(mesh(rbox(0.1, 0.02, 0.02, 0.004), black, { pos: [0, H + 0.02, 0.1] }));
  g.add(mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.03, 8), std(0xeeeeee, 0.1, 1), { pos: [0.075, H + 0.02, 0.088] }));
  g.add(mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.018, 16), std(0x111111, 0.7), { pos: [0.088, H + 0.02, 0.1] }));
  const tapeLine = std(0x3a2414, 0.5);
  for (const [a, b] of [[[-0.15, 0.02], [-0.07, 0.085]], [[-0.07, 0.085], [0.07, 0.085]], [[0.07, 0.085], [0.15, 0.02]]]) {
    const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz);
    const t = mesh(new THREE.BoxGeometry(L, 0.0125, 0.0005), tapeLine, { pos: [(a[0] + b[0]) / 2, H + 0.026, (a[1] + b[1]) / 2], cast: false });
    t.rotation.y = -Math.atan2(dz, dx); g.add(t);
  }
  // front panel: VU meters, keys, knobs
  const vus = [];
  for (const x of [-0.12, 0.0]) {
    const face = new THREE.MeshStandardMaterial({ map: TX.vuFace().map, emissive: 0xffc070, emissiveMap: TX.vuFace().map, emissiveIntensity: 0.45, roughness: 0.4 });
    const f = mesh(new THREE.PlaneGeometry(0.09, 0.056), face, { pos: [x, 0.075, D / 2 + 0.0015], cast: false });
    g.add(f);
    g.add(mesh(rbox(0.1, 0.066, 0.006, 0.003), std(0x0a0a0a, 0.3), { pos: [x, 0.075, D / 2 - 0.002] }));
    const needle = new THREE.Group();
    needle.add(mesh(new THREE.BoxGeometry(0.0012, 0.05, 0.0006), std(0x111111, 0.6), { pos: [0, 0.025, 0], cast: false }));
    needle.position.set(x, 0.075 - 0.032, D / 2 + 0.004);
    g.add(needle); vus.push(needle);
    g.add(mesh(new THREE.PlaneGeometry(0.094, 0.06), new THREE.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: 0.08, roughness: 0.02, clearcoat: 1 }), { pos: [x, 0.075, D / 2 + 0.006], cast: false }));
  }
  const keyMat = std(0xd8d8d0, 0.3), redKey = std(0xb01818, 0.3);
  for (let i = 0; i < 6; i++) g.add(mesh(rbox(0.026, 0.016, 0.03, 0.003), i === 4 ? redKey : keyMat, { pos: [0.08 + (i % 3) * 0.03, 0.04 + Math.floor(i / 3) * 0.045 - 0.01, D / 2 + 0.008] }));
  const knobMat = std(0x1a1a1a, 0.35);
  for (let i = 0; i < 3; i++) g.add(mesh(new THREE.CylinderGeometry(0.011, 0.013, 0.014, 20), knobMat, { pos: [-0.17 + i * 0.032, 0.025, D / 2 + 0.007], rot: [Math.PI / 2, 0, 0] }));
  // the red recording lamp
  const lamp = new THREE.MeshStandardMaterial({ color: 0x300000, emissive: 0xff2010, emissiveIntensity: 0 });
  g.add(mesh(new THREE.SphereGeometry(0.004, 10, 8), lamp, { pos: [0.065, 0.11, D / 2 + 0.003], cast: false }));
  // cable to the microphone, trailing off the back
  g.userData = { reels, vus, lamp, top: H, D, W };
  /** spin and meter: t seconds, level 0..1 (signal), fill 0..1 (tape on the left reel) */
  g.userData.animate = (t, level, fill = 0.6, speed = 1) => {
    const rA = 0.03 + 0.055 * Math.sqrt(fill), rB = 0.03 + 0.055 * Math.sqrt(1 - fill);
    reels[0].userData.pack.scale.set(rA, 1, rA); reels[1].userData.pack.scale.set(rB, 1, rB);
    // tape at 9.5 cm/s: angular speed = v / r
    reels[0].rotation.y = -t * speed * 0.095 / rA * 0.5; reels[1].rotation.y = -t * speed * 0.095 / rB * 0.5;
    vus.forEach((n, i) => { n.rotation.z = 0.75 - level * 1.35 - 0.06 * i * level; });
    lamp.emissiveIntensity = level > 0.02 ? 3 : 0.2;
  };
  return g;
}

/** a 1970s dynamic microphone on a short table stand with a cable */
export function microphone({ stand = 'table', height = 1.1 } = {}) {
  const g = new THREE.Group();
  const chrome = std(0xcfcfcf, 0.18, 1), black = std(0x141414, 0.4);
  if (stand === 'table') {
    g.add(mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.018, 32), black, { pos: [0, 0.009, 0] }));
    g.add(mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.2, 10), chrome, { pos: [0, 0.11, 0] }));
  } else {
    for (let i = 0; i < 3; i++) { const a = i * 2.094; const l = mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.36, 8), black, { pos: [Math.cos(a) * 0.15, 0.1, Math.sin(a) * 0.15] }); l.rotation.set(Math.sin(a) * 1.0, 0, -Math.cos(a) * 1.0); g.add(l); }
    g.add(mesh(new THREE.CylinderGeometry(0.01, 0.01, height, 10), chrome, { pos: [0, 0.1 + height / 2, 0] }));
  }
  const top = stand === 'table' ? 0.21 : height + 0.1;
  const head = new THREE.Group();
  const prof = [[0, -0.09], [0.012, -0.09], [0.016, -0.06], [0.019, -0.02], [0.022, 0.0], [0.0, 0.0]].map(([x, y]) => new THREE.Vector2(x, y));
  head.add(mesh(new THREE.LatheGeometry(prof, 24), black, {}));
  const grille = new THREE.MeshStandardMaterial({ color: 0x9a9a9a, metalness: 1, roughness: 0.45 });
  const gm = mesh(new THREE.SphereGeometry(0.03, 32, 24, 0, Math.PI * 2, 0, Math.PI * 0.62), grille, { pos: [0, 0.012, 0] });
  head.add(gm);
  head.add(mesh(new THREE.TorusGeometry(0.0245, 0.003, 8, 32), chrome, { pos: [0, 0.004, 0], rot: [Math.PI / 2, 0, 0] }));
  head.position.set(0, top + 0.04, 0);
  head.rotation.x = 0.5;
  g.add(head);
  g.add(mesh(new THREE.TorusGeometry(0.012, 0.004, 8, 16, Math.PI), chrome, { pos: [0, top + 0.01, 0], rot: [0, Math.PI / 2, 0] }));
  g.userData.head = head;
  return g;
}

/** a cable as a tube through points */
export function cable(points, r = 0.0035, color = 0x111111) {
  const c = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)));
  return mesh(new THREE.TubeGeometry(c, 64, r, 6, false), std(color, 0.5), { cast: true });
}

export function tapeBox(label = 'TAPE 1', seed = 1) {
  const m = [std(0xb8a070, 0.8), std(0xb8a070, 0.8), new THREE.MeshStandardMaterial({ map: TX.tapeLabel(label, seed).map, roughness: 0.8 }), std(0x8a7050, 0.8), std(0xb8a070, 0.8), std(0xb8a070, 0.8)];
  const b = new THREE.Mesh(new THREE.BoxGeometry(0.135, 0.018, 0.135), m);
  b.castShadow = b.receiveShadow = true;
  return b;
}

/** a portable cassette recorder (generic, mid-70s) */
export function cassetteRecorder() {
  const g = new THREE.Group();
  g.add(mesh(rbox(0.25, 0.055, 0.16, 0.012), std(0x1a1a1a, 0.4), { pos: [0, 0.0275, 0] }));
  g.add(mesh(rbox(0.12, 0.004, 0.075, 0.003), new THREE.MeshPhysicalMaterial({ color: 0x222222, roughness: 0.1, clearcoat: 1 }), { pos: [-0.04, 0.056, 0.01] }));
  for (let i = 0; i < 6; i++) g.add(mesh(rbox(0.018, 0.012, 0.025, 0.003), i === 0 ? std(0xb01818, 0.3) : std(0xbbbbbb, 0.3, 0.5), { pos: [-0.07 + i * 0.024, 0.058, -0.058] }));
  const grille = std(0x5a5a5a, 0.5, 0.8);
  g.add(mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.004, 32), grille, { pos: [0.075, 0.056, 0.02] }));
  return g;
}

// ---------------- desk props ----------------
export function desk() {
  const g = new THREE.Group();
  const wood = texMat(TX.wood('dark'), [1.5, 1], { roughness: 0.35 });
  g.add(mesh(rbox(1.5, 0.04, 0.8, 0.01), wood, { pos: [0, 0.74, 0] }));
  g.add(mesh(rbox(1.2, 0.36, 0.006, 0.002), std(0x1a3424, 0.6), { pos: [0, 0.761, 0], rot: [-Math.PI / 2, 0, 0] })); // leather inlay (green)
  for (const s of [-1, 1]) g.add(mesh(rbox(0.42, 0.7, 0.72, 0.008), wood, { pos: [s * 0.52, 0.36, 0] }));
  return g;
}
/** an anglepoise-type desk lamp with a spotlight in its shade */
export function deskLamp() {
  const g = new THREE.Group();
  const m = std(0x2a3a2a, 0.35, 0.4);
  g.add(mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.03, 24), m, { pos: [0, 0.015, 0] }));
  const a1 = mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.36, 8), std(0x999999, 0.3, 1), { pos: [0.05, 0.19, 0], rot: [0, 0, -0.35] }); g.add(a1);
  const a2 = mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.34, 8), std(0x999999, 0.3, 1), { pos: [0.18, 0.4, 0], rot: [0, 0, 0.9] }); g.add(a2);
  const shade = mesh(new THREE.ConeGeometry(0.07, 0.13, 24, 1, true), new THREE.MeshStandardMaterial({ color: 0x2a3a2a, roughness: 0.35, metalness: 0.4, side: THREE.DoubleSide }), { pos: [0.32, 0.42, 0], rot: [0, 0, 2.2] });
  g.add(shade);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.025, 12, 8), new THREE.MeshBasicMaterial({ color: 0xfff0d0 }));
  bulb.position.set(0.34, 0.4, 0); g.add(bulb);
  g.userData.bulbPos = new THREE.Vector3(0.34, 0.39, 0);
  return g;
}
/** a sheet of paper (newspaper, photo) slightly curled */
export function paper(map, w, h, curl = 0.01, seg = 16) {
  const geo = new THREE.PlaneGeometry(w, h, seg, seg); geo.rotateX(-Math.PI / 2);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i) / (w / 2), z = p.getZ(i) / (h / 2); p.setY(i, curl * (x * x * 0.6 + z * z * 0.4) + 0.0005); }
  geo.computeVertexNormals();
  return mesh(geo, new THREE.MeshStandardMaterial({ map, roughness: 0.75, side: THREE.DoubleSide }), {});
}
export function mug() {
  const pts = [[0, 0], [0.04, 0], [0.042, 0.005], [0.042, 0.095], [0.038, 0.095], [0.038, 0.008], [0, 0.008]].map(([x, y]) => new THREE.Vector2(x, y));
  const g = new THREE.Group();
  const m = std(0xd0c8b0, 0.3);
  g.add(mesh(new THREE.LatheGeometry(pts, 24), m, {}));
  g.add(mesh(new THREE.TorusGeometry(0.025, 0.006, 8, 16, Math.PI), m, { pos: [0.042, 0.05, 0], rot: [0, 0, -Math.PI / 2] }));
  g.add(mesh(new THREE.CylinderGeometry(0.037, 0.037, 0.002, 20), std(0x2a1408, 0.1), { pos: [0, 0.075, 0], cast: false }));
  return g;
}
export function ashtray() {
  const pts = [[0, 0], [0.06, 0], [0.065, 0.02], [0.05, 0.022], [0.045, 0.006], [0, 0.006]].map(([x, y]) => new THREE.Vector2(x, y));
  return mesh(new THREE.LatheGeometry(pts, 24), new THREE.MeshPhysicalMaterial({ color: 0x6a8a7a, roughness: 0.05, transmission: 0, transparent: true, opacity: 0.7, clearcoat: 1 }), {});
}
/** a torch (flashlight) with a spotlight; returns {group, light} */
export function torch() {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.16, 16), std(0x1a1a1a, 0.4, 0.3), { rot: [Math.PI / 2, 0, 0] }));
  g.add(mesh(new THREE.CylinderGeometry(0.03, 0.02, 0.05, 16), std(0xaaaaaa, 0.2, 1), { pos: [0, 0, 0.1], rot: [Math.PI / 2, 0, 0] }));
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.028, 20), new THREE.MeshBasicMaterial({ color: 0xfff2d0 }));
  lens.position.z = 0.126; g.add(lens);
  return g;
}

export { mergeGeometries };
