// Exterior, night: a pair of 1930s semi-detached council houses on a north London street, 1977.
// Brick ground floor, pebbledash above, hipped tile roof, shared chimney stack, sodium street lamp, fog.
import * as THREE from 'three';
import * as TX from '../assets/textures.js';
import { rbox, mesh, std, texMat, cushion } from '../assets/props.js';
import { wallGeo, spot, point } from './common.js';
import { nightSky, fogSheet, halo, beam } from '../assets/fx.js';
import { rng } from '../core/util.js';

// ---- lit and dark window interiors, painted ----
function windowCard(kind, seed = 1) {
  const W = 256, H = 256, c = TX.canvas(W, H), g = c.getContext('2d'), r = rng(seed);
  if (kind === 'lit') { // drawn curtains glowing from a lamp inside
    const gr = g.createRadialGradient(W * 0.45, H * 0.4, 10, W * 0.5, H * 0.5, W * 0.8);
    gr.addColorStop(0, '#ffcf8a'); gr.addColorStop(0.5, '#d9893a'); gr.addColorStop(1, '#6a3010');
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    for (let x = 0; x < W; x += 4) { const f = 0.5 + 0.5 * Math.sin(x * 0.19 + r() * 0.4); g.fillStyle = `rgba(60,20,0,${0.35 * f})`; g.fillRect(x, 0, 4, H); }
    g.fillStyle = 'rgba(40,10,0,0.5)'; g.fillRect(W / 2 - 3, 0, 6, H); // the gap where the curtains meet
    for (let k = 0; k < 7; k++) { g.fillStyle = 'rgba(120,50,10,0.25)'; g.beginPath(); g.arc(30 + r() * 200, 30 + r() * 200, 14 + r() * 12, 0, 7); g.fill(); } // pattern
  } else if (kind === 'dim') { // a far room lit through a doorway
    g.fillStyle = '#1a120c'; g.fillRect(0, 0, W, H);
    const gr = g.createLinearGradient(0, 0, W, 0); gr.addColorStop(0, 'rgba(160,90,40,0.5)'); gr.addColorStop(0.4, 'rgba(60,30,10,0.2)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
  } else if (kind === 'tv') {
    const gr = g.createRadialGradient(W * 0.6, H * 0.6, 5, W * 0.6, H * 0.6, W * 0.7);
    gr.addColorStop(0, '#6a8aaa'); gr.addColorStop(1, '#0a1220'); g.fillStyle = gr; g.fillRect(0, 0, W, H);
  } else { // dark: net curtains catching a little street light
    g.fillStyle = '#07080a'; g.fillRect(0, 0, W, H);
    for (let x = 0; x < W; x += 3) { g.fillStyle = `rgba(90,80,70,${0.08 + 0.06 * Math.sin(x * 0.3)})`; g.fillRect(x, 0, 2, H); }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** a timber casement window with a top light: frame, glazing bars, glass, and the room behind */
function houseWindow(w, h, kind, seed) {
  const g = new THREE.Group();
  const paint = std(0xe8e6de, 0.45);
  const t = 0.055;
  const bars = [[0, h / 2, w, t], [0, -h / 2, w, t], [-w / 2, 0, t, h], [w / 2, 0, t, h], [0, h * 0.22, w, t * 0.8]];
  const panes = Math.round(w / 0.6);
  for (let i = 1; i < panes; i++) bars.push([-w / 2 + (w / panes) * i, -h * 0.14, t * 0.8, h * 0.72]);
  for (const [x, y, sw, sh] of bars) g.add(mesh(rbox(sw, sh, 0.07, 0.006), paint, { pos: [x, y, 0] }));
  g.add(mesh(rbox(w + 0.14, 0.06, 0.2, 0.01), std(0xc8c2b4, 0.6), { pos: [0, -h / 2 - 0.04, 0.08] })); // sill
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x000000, roughness: 0.04, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.02, transparent: true, opacity: 0.35 });
  g.add(mesh(new THREE.PlaneGeometry(w, h), glass, { pos: [0, 0, 0.0], cast: false, receive: false }));
  const card = new THREE.MeshBasicMaterial({ map: windowCard(kind, seed), color: 0xffffff });
  const cm = mesh(new THREE.PlaneGeometry(w, h), card, { pos: [0, 0, -0.12], cast: false, receive: false });
  g.add(cm);
  g.userData = { card, glass, kind };
  return g;
}

/** the hipped roof of a semi pair: x from -L/2..L/2, front at z = 0, depth D, pitch rise */
function hippedRoof(L, D, rise, mat) {
  const o = 0.3; // overhang
  const x0 = -L / 2 - o, x1 = L / 2 + o, z0 = o, z1 = -D - o, hd = (D + 2 * o) / 2;
  const rx0 = x0 + hd, rx1 = x1 - hd, rz = (z0 + z1) / 2, ry = rise;
  const P = [], UV = [];
  const tri = (a, b, c) => {
    P.push(...a, ...b, ...c);
    // uv: along the eave (x or z) and up the slope
    const n = new THREE.Vector3().crossVectors(new THREE.Vector3(...b).sub(new THREE.Vector3(...a)), new THREE.Vector3(...c).sub(new THREE.Vector3(...a))).normalize();
    for (const p of [a, b, c]) {
      const along = Math.abs(n.x) > Math.abs(n.z) ? p[2] : p[0];
      const up = Math.hypot(p[1], (Math.abs(n.x) > Math.abs(n.z) ? (p[0] - (n.x > 0 ? x1 : x0)) : (p[2] - (n.z > 0 ? z0 : z1))));
      UV.push(along / 1.3, up / 0.8);
    }
  };
  // front, back slopes (trapezoids) and hips
  tri([x0, 0, z0], [x1, 0, z0], [rx1, ry, rz]); tri([x0, 0, z0], [rx1, ry, rz], [rx0, ry, rz]);
  tri([x1, 0, z1], [x0, 0, z1], [rx0, ry, rz]); tri([x1, 0, z1], [rx0, ry, rz], [rx1, ry, rz]);
  tri([x0, 0, z1], [x0, 0, z0], [rx0, ry, rz]);
  tri([x1, 0, z0], [x1, 0, z1], [rx1, ry, rz]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
  geo.computeVertexNormals();
  const g = new THREE.Group();
  g.add(mesh(geo, mat, {}));
  // ridge and hip tiles
  const ridgeMat = std(0x3a1e14, 0.8);
  const ridge = mesh(new THREE.CylinderGeometry(0.09, 0.09, rx1 - rx0, 10, 1, false, 0, Math.PI), ridgeMat, { pos: [(rx0 + rx1) / 2, ry, rz], rot: [0, 0, Math.PI / 2] });
  ridge.rotation.set(Math.PI / 2, 0, Math.PI / 2); g.add(ridge);
  for (const [a, b] of [[[x0, 0, z0], [rx0, ry, rz]], [[x1, 0, z0], [rx1, ry, rz]], [[x0, 0, z1], [rx0, ry, rz]], [[x1, 0, z1], [rx1, ry, rz]]]) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), len = A.distanceTo(B);
    const m = mesh(new THREE.CylinderGeometry(0.07, 0.07, len, 8), ridgeMat, { pos: A.clone().add(B).multiplyScalar(0.5).toArray() });
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize());
    g.add(m);
  }
  // fascia / gutter
  const gut = std(0x1a1a1a, 0.5);
  g.add(mesh(new THREE.BoxGeometry(x1 - x0, 0.12, 0.12), gut, { pos: [0, -0.04, z0] }));
  g.add(mesh(new THREE.BoxGeometry(x1 - x0, 0.12, 0.12), gut, { pos: [0, -0.04, z1] }));
  return g;
}

/** a pair of semis. lit: {key: kind} for windows: 'gl'/'gr' ground left/right of each house, 'ul'/'ur' upstairs */
function semiPair({ lit = {}, seed = 1, ours = false } = {}) {
  const g = new THREE.Group();
  const HW = 5.3, L = HW * 2, D = 7.6, H1 = 2.75, H2 = 5.25;
  const brick = TX.brick(), peb = TX.pebbledash();
  const brickM = texMat(brick, [1, 1], { roughness: 0.92, ns: 1.2 });
  const pebM = texMat(peb, [1, 1], { color: 0xd8d2c4, roughness: 1, ns: 1.5 });
  // windows and doors per house (x measured from the house's outer side, mirrored for the left house)
  const win = { gl: { x: 0.7, y: 0.85, w: 1.9, h: 1.3 }, door: { x: 3.4, y: 0, w: 0.9, h: 2.05 }, sw: { x: 4.55, y: 1.25, w: 0.5, h: 0.8 }, ul: { x: 0.7, y: 3.35, w: 1.9, h: 1.2 }, ur: { x: 3.3, y: 3.55, w: 1.1, h: 1.0 } };
  const holesFor = (keys, y0) => {
    const out = [];
    for (const side of [-1, 1]) for (const k of keys) {
      const o = win[k];
      const x = side > 0 ? HW + (HW - o.x - o.w) : o.x; // left house measured from x=0 (its outer side)
      out.push({ x, y: o.y - y0, w: o.w, h: o.h });
    }
    return out;
  };
  // texture scale: 1 tile = 1.2 m (brick), 0.8 m (pebbledash)
  brickM.map.repeat.set(1 / 1.2, 1 / 1.2); brickM.normalMap.repeat.set(1 / 1.2, 1 / 1.2); brickM.roughnessMap.repeat.set(1 / 1.2, 1 / 1.2);
  pebM.map.repeat.set(1 / 0.8, 1 / 0.8); pebM.normalMap.repeat.set(1 / 0.8, 1 / 0.8);
  const lower = mesh(wallGeo(L, H1, holesFor(['gl', 'door', 'sw'], 0)), brickM, { pos: [-L / 2, 0, 0] });
  const upper = mesh(wallGeo(L, H2 - H1, holesFor(['ul', 'ur'], H1)), pebM, { pos: [-L / 2, H1, 0] });
  g.add(lower, upper);
  g.add(mesh(rbox(L + 0.04, 0.08, 0.06, 0.01), std(0xbab4a8, 0.8), { pos: [0, H1, 0.03] })); // string course
  // sides and back
  for (const s of [-1, 1]) {
    g.add(mesh(new THREE.PlaneGeometry(D, H1), brickM, { pos: [s * L / 2, H1 / 2, -D / 2], rot: [0, s * Math.PI / 2, 0] }));
    g.add(mesh(new THREE.PlaneGeometry(D, H2 - H1), pebM, { pos: [s * L / 2, (H1 + H2) / 2, -D / 2], rot: [0, s * Math.PI / 2, 0] }));
  }
  g.add(mesh(new THREE.BoxGeometry(L - 0.1, H2, D - 0.2), std(0x050505, 1), { pos: [0, H2 / 2, -D / 2 - 0.05], cast: false })); // interior volume (dark)
  // reveals, windows, doors
  const reveal = std(0xb8b2a6, 0.9);
  const windows = {};
  const R = rng(seed);
  for (const side of [-1, 1]) for (const k of ['gl', 'sw', 'ul', 'ur']) {
    const o = win[k];
    const x = side > 0 ? HW + (HW - o.x - o.w) - L / 2 : o.x - L / 2;
    const cx = x + o.w / 2, cy = o.y + o.h / 2;
    for (const [rx, ry, rw, rh] of [[cx, o.y + 0.005, o.w, 0.01], [cx, o.y + o.h - 0.005, o.w, 0.01], [x + 0.005, cy, 0.01, o.h], [x + o.w - 0.005, cy, 0.01, o.h]]) {
      g.add(mesh(new THREE.BoxGeometry(Math.max(rw, 0.01), Math.max(rh, 0.01), 0.14), reveal, { pos: [rx, ry, -0.07], cast: false }));
    }
    const key = (side > 0 ? 'R' : 'L') + k;
    const kind = lit[key] || 'dark';
    const wm = houseWindow(o.w, o.h, kind, Math.floor(R() * 1000));
    wm.position.set(cx, cy, -0.08);
    g.add(wm); windows[key] = wm;
  }
  // front doors with porch hoods
  for (const side of [-1, 1]) {
    const o = win.door;
    const x = side > 0 ? HW + (HW - o.x - o.w) - L / 2 : o.x - L / 2;
    const door = new THREE.Group();
    const dm = std(side > 0 ? 0x2a3a5a : 0x5a2a1e, 0.45);
    door.add(mesh(rbox(o.w, o.h, 0.05, 0.004), dm, { pos: [0, o.h / 2, 0] }));
    for (let i = 0; i < 3; i++) door.add(mesh(rbox(o.w * 0.65, 0.42, 0.015, 0.01), dm, { pos: [0, 0.35 + i * 0.5, 0.03] }));
    door.add(mesh(new THREE.PlaneGeometry(0.3, 0.3), new THREE.MeshStandardMaterial({ color: 0x302820, roughness: 0.2, emissive: lit[(side > 0 ? 'R' : 'L') + 'door'] ? 0x8a5020 : 0x000000, emissiveIntensity: 0.6 }), { pos: [0, 1.75, 0.028] }));
    door.add(mesh(new THREE.BoxGeometry(0.2, 0.04, 0.02), std(0xb09050, 0.3, 1), { pos: [0, 1.05, 0.04] }));
    door.position.set(x + o.w / 2, 0, -0.12);
    g.add(door);
    // the hood: a small tiled canopy on brackets
    const hood = new THREE.Group();
    hood.add(mesh(rbox(o.w + 0.6, 0.08, 0.7, 0.01), std(0xd8d2c4, 0.8), { pos: [0, 0, 0.35] }));
    hood.add(mesh(rbox(o.w + 0.7, 0.05, 0.78, 0.01), texMat(TX.roofTiles(), [1, 1], {}), { pos: [0, 0.07, 0.38], rot: [0.18, 0, 0] }));
    for (const s of [-1, 1]) hood.add(mesh(rbox(0.06, 0.3, 0.5, 0.01), std(0xd8d2c4, 0.8), { pos: [s * (o.w / 2 + 0.22), -0.17, 0.27] }));
    hood.position.set(x + o.w / 2, o.h + 0.25, 0);
    g.add(hood);
    // step
    g.add(mesh(rbox(o.w + 0.4, 0.15, 0.5, 0.01), std(0x8a8478, 0.9), { pos: [x + o.w / 2, 0.075, 0.2] }));
  }
  // roof and chimney
  const roofM = texMat(TX.roofTiles(), [1, 1], { roughness: 0.75, ns: 1.5 });
  const roof = hippedRoof(L, D, 3.1, roofM);
  roof.position.set(0, H2, 0);
  g.add(roof);
  const ch = new THREE.Group();
  const cbm = texMat(brick, [1, 1], { roughness: 0.9 });
  cbm.map.repeat.set(0.6, 1.5);
  ch.add(mesh(rbox(1.3, 2.2, 0.6, 0.01), cbm, { pos: [0, 1.1, 0] }));
  ch.add(mesh(rbox(1.4, 0.1, 0.7, 0.01), std(0x8a8478, 0.9), { pos: [0, 2.2, 0] }));
  for (let i = 0; i < 4; i++) ch.add(mesh(new THREE.CylinderGeometry(0.09, 0.12, 0.45, 12), std(0x7a3a22, 0.8), { pos: [-0.45 + i * 0.3, 2.45, 0] }));
  ch.position.set(0, H2 + 2.0, -D / 2);
  g.add(ch);
  // drainpipes
  for (const s of [-1, 1]) g.add(mesh(new THREE.CylinderGeometry(0.04, 0.04, H2, 8), std(0x1a1a1a, 0.5), { pos: [s * (L / 2 - 0.15), H2 / 2, 0.08] }));
  g.userData = { windows, L, D };
  void ours;
  return g;
}

/** a generic late-60s/70s four-door saloon (no real make or model) */
function saloon(color = 0x6a7a5a) {
  const g = new THREE.Group();
  const Lc = 4.25, Wd = 1.64;
  const s = new THREE.Shape();
  const pts = [[0, 0.3], [0.02, 0.62], [0.9, 0.74], [1.45, 0.8], [1.95, 1.3], [3.05, 1.31], [3.5, 0.84], [4.18, 0.8], [4.25, 0.62], [4.24, 0.3]];
  s.moveTo(...pts[0]); for (const p of pts.slice(1)) s.lineTo(...p);
  // wheel arches
  s.lineTo(3.65, 0.3); s.absarc(3.35, 0.3, 0.37, 0, Math.PI, false); s.lineTo(1.15, 0.3); s.absarc(0.85, 0.3, 0.37, 0, Math.PI, false); s.lineTo(0, 0.3);
  const bodyGeo = new THREE.ExtrudeGeometry(s, { depth: Wd - 0.12, bevelEnabled: true, bevelSize: 0.06, bevelThickness: 0.06, bevelSegments: 3, curveSegments: 16 });
  bodyGeo.translate(-Lc / 2, 0, -(Wd - 0.12) / 2);
  const paint = new THREE.MeshPhysicalMaterial({ color, roughness: 0.35, metalness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.15 });
  g.add(mesh(bodyGeo, paint, {}));
  // the glasshouse: inset dark glass
  const gs = new THREE.Shape();
  const gp = [[1.52, 0.84], [1.98, 1.25], [3.0, 1.26], [3.42, 0.86]];
  gs.moveTo(...gp[0]); for (const p of gp.slice(1)) gs.lineTo(...p);
  const glassGeo = new THREE.ExtrudeGeometry(gs, { depth: Wd - 0.04, bevelEnabled: false });
  glassGeo.translate(-Lc / 2, 0, -(Wd - 0.04) / 2);
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x0a0c10, roughness: 0.05, metalness: 0.2, clearcoat: 1 });
  g.add(mesh(glassGeo, glass, { cast: false }));
  const chrome = std(0xdddddd, 0.15, 1);
  for (const x of [-Lc / 2 - 0.05, Lc / 2 + 0.05]) g.add(mesh(rbox(0.1, 0.1, Wd + 0.04, 0.03), chrome, { pos: [x, 0.42, 0] }));
  for (const z of [-0.55, 0.55]) {
    g.add(mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.04, 20), new THREE.MeshStandardMaterial({ color: 0xccccbb, roughness: 0.1, emissive: 0x000000 }), { pos: [Lc / 2 + 0.03, 0.56, z], rot: [0, 0, Math.PI / 2] }));
    g.add(mesh(rbox(0.04, 0.09, 0.22, 0.01), std(0x6a0a08, 0.3), { pos: [-Lc / 2 - 0.03, 0.58, z] }));
  }
  g.add(mesh(rbox(0.02, 0.11, 0.48, 0.005), std(0xd8c830, 0.6), { pos: [-Lc / 2 - 0.08, 0.42, 0] })); // blank rear plate
  const tyre = std(0x111111, 0.85), hub = std(0xbbbbbb, 0.2, 1);
  for (const x of [-Lc / 2 + 0.85, -Lc / 2 + 3.35]) for (const z of [-Wd / 2 + 0.1, Wd / 2 - 0.1]) {
    g.add(mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.18, 24), tyre, { pos: [x, 0.3, z], rot: [Math.PI / 2, 0, 0] }));
    g.add(mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.19, 20), hub, { pos: [x, 0.3, z], rot: [Math.PI / 2, 0, 0] }));
  }
  return g;
}

export async function buildExterior(engine) {
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x0a0e15, 0.03);
  const sky = nightSky({ moonDir: [-0.45, 0.32, -0.83], moon: 0.7 });
  scene.add(sky);
  scene.environment = engine.envFrom(s => {
    s.add(new THREE.Mesh(new THREE.SphereGeometry(20, 16, 8), new THREE.MeshBasicMaterial({ color: 0x06080c, side: THREE.BackSide })));
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(1.2, 8, 8), new THREE.MeshBasicMaterial({ color: 0xffa040 }));
    lamp.position.set(8, 8, 8); s.add(lamp);
    const moon = new THREE.Mesh(new THREE.SphereGeometry(2, 8, 8), new THREE.MeshBasicMaterial({ color: 0x8090b0 }));
    moon.position.set(-9, 7, -16); s.add(moon);
  });
  scene.environmentIntensity = 0.35;

  // ground: road, kerbs, pavements, gardens
  const roadM = texMat(TX.asphalt(), [12, 3], { roughness: 1, ns: 1 });
  scene.add(mesh(new THREE.PlaneGeometry(80, 7.4), roadM, { pos: [0, 0, 7.7], rot: [-Math.PI / 2, 0, 0], cast: false }));
  const paveM = texMat(TX.paving(), [40, 1], { roughness: 0.9 });
  scene.add(mesh(new THREE.BoxGeometry(80, 0.12, 2.0), paveM, { pos: [0, 0.06, 3.0] }));
  scene.add(mesh(new THREE.BoxGeometry(80, 0.12, 2.0), paveM, { pos: [0, 0.06, 12.4] }));
  for (const z of [4.0, 11.4]) scene.add(mesh(rbox(80, 0.14, 0.16, 0.02), std(0x8a8a86, 0.85), { pos: [0, 0.07, z] }));
  const lawn = texMat(TX.hedge(), [30, 3], { color: 0x506040, roughness: 1, ns: 0.6 });
  scene.add(mesh(new THREE.PlaneGeometry(80, 6), lawn, { pos: [0, 0.01, -1.0], rot: [-Math.PI / 2, 0, 0], cast: false }));
  scene.add(mesh(new THREE.PlaneGeometry(80, 30), std(0x050605, 1), { pos: [0, 0.0, -20], rot: [-Math.PI / 2, 0, 0], cast: false }));

  // the street: our pair of semis, neighbours on both sides, and the row opposite
  const ours = semiPair({ lit: { Rur: 'lit', Rdoor: true, Lgl: 'tv' }, seed: 3, ours: true });
  ours.position.set(0, 0, -4.0);
  scene.add(ours);
  const pairs = [
    [-13.5, { Lul: 'dim' }], [13.5, { Rgl: 'dim' }], [-27, {}], [27, { Lul: 'tv' }],
  ];
  for (const [x, lit] of pairs) { const p = semiPair({ lit, seed: Math.abs(x) | 0 }); p.position.set(x, 0, -4.0); scene.add(p); }
  for (const x of [-20, -6.5, 7, 20.5]) { const p = semiPair({ lit: x === 7 ? { Rul: 'dim' } : {}, seed: 50 + (x | 0) }); p.position.set(x, 0, 19.5); p.rotation.y = Math.PI; scene.add(p); }

  // front garden walls, hedges, paths, gates
  const brickWall = texMat(TX.brick(), [1, 1], { roughness: 0.9 });
  brickWall.map.repeat.set(3, 0.4);
  const coping = std(0x8a857c, 0.85);
  const hedgeM = texMat(TX.hedge(), [2, 1], { roughness: 1, ns: 1.4 });
  for (const px of [-27, -13.5, 0, 13.5, 27]) {
    for (const [a, b] of [[px - 5.3, px - 2.0], [px - 1.1, px + 1.1], [px + 2.0, px + 5.3]]) {
      scene.add(mesh(new THREE.BoxGeometry(b - a, 0.55, 0.22), brickWall, { pos: [(a + b) / 2, 0.39, 1.95] }));
      scene.add(mesh(rbox(b - a + 0.04, 0.08, 0.28, 0.02), coping, { pos: [(a + b) / 2, 0.7, 1.95] }));
    }
    scene.add(mesh(cushion(0.7, 1.1, 5.4, 0.3, 0.08, px | 0), hedgeM, { pos: [px, 0.55, -1.0] }));
    for (const s of [-1, 1]) scene.add(mesh(new THREE.PlaneGeometry(1.1, 6), texMat(TX.paving(), [1, 4], { roughness: 0.9 }), { pos: [px + s * 1.55, 0.015, -1.0], rot: [-Math.PI / 2, 0, 0], cast: false }));
  }
  // the car, parked opposite-ish, nose towards the camera
  const car = saloon(0x4a5a48);
  car.position.set(-6.0, 0, 5.3); car.rotation.y = Math.PI;
  scene.add(car);
  const car2 = saloon(0x6a2a1e); car2.position.set(17, 0, 10.0); scene.add(car2);

  // street lamp: concrete column, swan-neck bracket, sodium lantern
  const lampPos = [-3.4, 0, 3.6];
  const lampG = new THREE.Group();
  lampG.add(mesh(new THREE.CylinderGeometry(0.08, 0.13, 7.2, 12), std(0x7a7a74, 0.9), { pos: [0, 3.6, 0] }));
  const arm = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 7.0, 0), new THREE.Vector3(0, 7.6, 0.2), new THREE.Vector3(0, 7.7, 0.9), new THREE.Vector3(0, 7.55, 1.4)]);
  lampG.add(mesh(new THREE.TubeGeometry(arm, 24, 0.05, 8, false), std(0x6a6a64, 0.8), {}));
  lampG.add(mesh(rbox(0.32, 0.14, 0.7, 0.05), std(0x2a2a2a, 0.6), { pos: [0, 7.5, 1.55] }));
  const sodium = new THREE.MeshBasicMaterial({ color: 0xffa040 });
  lampG.add(mesh(rbox(0.26, 0.06, 0.6, 0.03), sodium, { pos: [0, 7.41, 1.55], cast: false }));
  lampG.position.set(...lampPos);
  scene.add(lampG);
  const lampLight = spot(0xff9a3a, 140, [lampPos[0], 7.3, lampPos[2] + 1.55], [lampPos[0] + 1.2, 0, lampPos[2] - 0.6], { angle: 1.15, penumbra: 0.6, map: 2048, bias: -0.0006, near: 0.5 });
  lampLight.shadow.camera.far = 30;
  scene.add(lampLight, lampLight.target);
  const lh = halo(0xff9a40, 2.6, 0.9); lh.position.set(lampPos[0], 7.35, lampPos[2] + 1.55); scene.add(lh);
  const lb = beam({ length: 8, r0: 0.15, r1: 4.5, color: 0xff9a40, intensity: 0.07 });
  lb.position.set(lampPos[0], 7.35, lampPos[2] + 1.55); lb.lookAt(lampPos[0], 0, lampPos[2] + 1.0); scene.add(lb);
  // a second, distant lamp down the street
  const l2 = halo(0xff9a40, 1.6, 0.6); l2.position.set(-22, 7.3, 5.1); scene.add(l2);
  scene.add(point(0xff9a3a, 30, [-22, 7.0, 5.1], { decay: 2 }));

  // moonlight and a faint sky fill
  const moon = new THREE.DirectionalLight(0x8aa2d0, 0.55);
  moon.position.set(-10, 14, 12); moon.target.position.set(0, 0, -3);
  moon.castShadow = true; moon.shadow.mapSize.set(2048, 2048);
  Object.assign(moon.shadow.camera, { left: -14, right: 14, top: 14, bottom: -6, near: 1, far: 50 });
  moon.shadow.bias = -0.0005; moon.shadow.normalBias = 0.03;
  scene.add(moon, moon.target);
  scene.add(new THREE.HemisphereLight(0x22303f, 0x0a0806, 0.35));

  // the lit bedroom window throws warm light on the front garden
  const bw = ours.userData.windows.Rur;
  const bwPos = new THREE.Vector3(); bw.getWorldPosition(bwPos);
  const winLight = spot(0xffa860, 6, [bwPos.x, bwPos.y, bwPos.z - 0.3], [bwPos.x, 0, bwPos.z + 6], { angle: 0.9, penumbra: 1, shadow: false });
  scene.add(winLight, winLight.target);
  const winHalo = halo(0xffb070, 2.4, 0.5); winHalo.position.copy(bwPos).add(new THREE.Vector3(0, 0, 0.15)); scene.add(winHalo);
  // a shadow crossing behind the curtain
  const shadowFig = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 1.0), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.0, depthWrite: false }));
  shadowFig.position.copy(bwPos).add(new THREE.Vector3(0, -0.15, -0.1)); scene.add(shadowFig);
  // the room behind the lit window, revealed when the camera is close: just a warm glow card is enough at this size

  // fog banks
  const fogs = [];
  for (const [z, y, op, sc] of [[6, 1.2, 0.22, 0.18], [0.5, 1.0, 0.18, 0.22], [-9, 3, 0.3, 0.12], [14, 1.5, 0.25, 0.15]]) {
    const f = fogSheet({ w: 60, h: 4 + y, color: 0x7a8aa0, opacity: op, scale: sc, seed: z });
    f.position.set(0, y + 1, z); scene.add(f); fogs.push(f);
  }

  const bedroomWin = bw.userData.card;
  const state = {
    lightsOn: 1,
  };
  return {
    scene,
    anchors: { bedroomWindow: bwPos.clone(), door: new THREE.Vector3(1.3, 1.0, -4.0), lamp: new THREE.Vector3(...lampPos) },
    update(t, s = {}) {
      sky.userData.update(t);
      for (const f of fogs) f.userData.update(t);
      lb.userData.update(t);
      const on = s.lightsOn ?? 1;
      const flick = 1 - 0.04 * Math.max(0, Math.sin(t * 13.1) * Math.sin(t * 7.3));
      bedroomWin.color.setScalar(on * flick * 3.4);
      winLight.intensity = 6 * on * flick;
      winHalo.material.opacity = 0.5 * on;
      shadowFig.material.opacity = s.figure ?? 0;
      shadowFig.position.x = bwPos.x + (s.figureX ?? 0);
      void state;
    },
  };
}
