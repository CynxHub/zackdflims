// A snowbound South Devon village, c. 1855: whitewashed cob cottages under thatch and slate,
// red sandstone and limestone rubble walls, plank doors, small-paned casements, a Perpendicular
// church tower, bare trees and yews. Everything is generated from code.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mats, cloth } from './materials.js';
import { windowTextures, noiseTexture } from './textures.js';
import { rng, hash2, fbm, vnoise, clamp, smooth, mergeGeoms, shadows } from './util.js';

const box = (w, h, d, mat, seg = 1) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d, seg, seg, seg), mat);
const rbox = (w, h, d, r, mat, seg = 3) => new THREE.Mesh(new RoundedBoxGeometry(w, h, d, seg, r), mat);

// ---------- ground ----------
// heightAt(x,z): drifts and gentle undulation, flattened inside `flats` corridors where the
// prints are, so that the print patches sit flush.
export function makeGround({ size = 160, seg = 200, amp = 0.12, flats = [], center = [0, 0] } = {}) {
  const flatMask = (x, z) => {
    let m = 1;
    for (const f of flats) {
      // f: {a:[x,z], b:[x,z], r}
      const ax = f.a[0], az = f.a[1], bx = f.b[0], bz = f.b[1];
      const vx = bx - ax, vz = bz - az; const L2 = vx * vx + vz * vz || 1;
      const t = clamp(((x - ax) * vx + (z - az) * vz) / L2);
      const d = Math.hypot(x - (ax + vx * t), z - (az + vz * t));
      m = Math.min(m, smooth((d - f.r) / 3.0));
    }
    return m;
  };
  const heightAt = (x, z) => {
    const h = (fbm(x * 0.06 + 10, z * 0.06, 4) - 0.5) * 2 * amp + (fbm(x * 0.4, z * 0.4, 3) - 0.5) * amp * 0.25;
    return h * flatMask(x, z);
  };
  const g = new THREE.PlaneGeometry(size, size, seg, seg);
  g.rotateX(-Math.PI / 2);
  g.translate(center[0], 0, center[1]);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, heightAt(p.getX(i), p.getZ(i)));
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, mats.snowGround());
  mesh.receiveShadow = true;
  mesh.userData.heightAt = heightAt;
  return mesh;
}

// soft warm pool of light thrown onto the snow by a lit window or lantern (additive decal)
export function lightPool(radius = 2, color = 0xffa055, strength = 0.5) {
  const mat = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uStrength: { value: strength } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `uniform vec3 uColor; uniform float uStrength; varying vec2 vUv;
      void main(){ float r = length(vUv - 0.5) * 2.0; float a = pow(max(0.0, 1.0 - r), 2.2);
        gl_FragColor = vec4(uColor * a * uStrength, 1.0);
        #include <colorspace_fragment>
      }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2, radius * 2), mat);
  m.rotation.x = -Math.PI / 2;
  m.renderOrder = 2;
  m.userData.setStrength = (s) => (mat.uniforms.uStrength.value = s);
  return m;
}

// ---------- icicles ----------
function icicles(length, seed, mat) {
  const R = rng(seed);
  const geoms = [];
  for (let x = -length / 2; x < length / 2; x += 0.05 + R() * 0.12) {
    if (R() < 0.35) continue;
    const h = 0.04 + R() ** 2 * 0.3;
    const c = new THREE.ConeGeometry(0.008 + R() * 0.012, h, 6);
    c.rotateX(Math.PI); c.translate(x, -h / 2, (R() - 0.5) * 0.04);
    geoms.push(c);
  }
  if (!geoms.length) return new THREE.Group();
  return new THREE.Mesh(mergeGeoms(geoms), mat);
}
const iceMat = () => new THREE.MeshPhysicalMaterial({ color: 0xcfe0f0, roughness: 0.08, transmission: 0, transparent: true, opacity: 0.75, clearcoat: 1 });

// ---------- window & door ----------
export function casement({ w = 0.7, h = 0.85, lit = false, glow = [1, 0.6, 0.28], cols = 2, rows = 3, intensity = 1.6 } = {}) {
  const g = new THREE.Group();
  const tex = windowTextures(cols, rows, glow);
  const glass = new THREE.MeshStandardMaterial({ map: tex.map, roughness: 0.12, metalness: 0.0, emissiveMap: lit ? tex.emissive : null, emissive: lit ? new THREE.Color(1, 1, 1) : new THREE.Color(0), emissiveIntensity: lit ? intensity : 0 });
  const pane = new THREE.Mesh(new THREE.PlaneGeometry(w, h), glass);
  pane.position.z = -0.06;
  g.add(pane);
  const fr = mats.wood(11, [0.2, 0.17, 0.14]);
  const t = 0.06;
  for (const [x, y, ww, hh] of [[0, h / 2 + t / 2, w + 2 * t, t], [0, -h / 2 - t / 2, w + 2 * t, t], [-w / 2 - t / 2, 0, t, h], [w / 2 + t / 2, 0, t, h]]) {
    const b = box(ww, hh, 0.1, fr); b.position.set(x, y, -0.03); g.add(b);
  }
  // reveal (dark recess) and stone sill
  const rev = box(w + 0.02, h + 0.02, 0.2, new THREE.MeshStandardMaterial({ color: 0x15120f, roughness: 1 }));
  rev.position.z = -0.17; g.add(rev);
  const sill = box(w + 0.26, 0.07, 0.2, mats.stone(4, 0.2)); sill.position.set(0, -h / 2 - t - 0.035, 0.03); g.add(sill);
  const sn = rbox(w + 0.22, 0.05, 0.16, 0.02, mats.snowCap(), 2); sn.position.set(0, -h / 2 - t + 0.02, 0.04); g.add(sn);
  g.userData.glass = glass;
  shadows(g);
  pane.castShadow = false;
  return g;
}

export function plankDoor({ w = 0.95, h = 1.9, seed = 3, color = [0.24, 0.16, 0.1] } = {}) {
  const g = new THREE.Group();
  const frame = mats.wood(seed + 1, [0.18, 0.13, 0.09]);
  const lintel = box(w + 0.3, 0.16, 0.3, frame); lintel.position.set(0, h + 0.08, 0); g.add(lintel);
  for (const s of [-1, 1]) { const j = box(0.12, h, 0.25, frame); j.position.set(s * (w / 2 + 0.06), h / 2, 0); g.add(j); }
  const step = rbox(w + 0.5, 0.18, 0.55, 0.03, mats.stone(7, 0.3)); step.position.set(0, 0.03, 0.25); g.add(step);
  // the leaf hinges on the left (pivot at -w/2)
  const pivot = new THREE.Group(); pivot.position.set(-w / 2, 0, -0.02); g.add(pivot);
  const leafMat = mats.wood(seed, color);
  const leaf = box(w, h, 0.06, leafMat); leaf.position.set(w / 2, h / 2, 0); pivot.add(leaf);
  for (const y of [0.35, h - 0.35]) {
    const ledge = box(w - 0.08, 0.12, 0.04, leafMat); ledge.position.set(w / 2, y, 0.045); pivot.add(ledge);
    const hinge = box(w * 0.55, 0.035, 0.012, mats.iron()); hinge.position.set(w * 0.3, y, 0.07); pivot.add(hinge);
  }
  const latch = box(0.16, 0.02, 0.02, mats.iron()); latch.position.set(w - 0.15, h * 0.52, 0.06); pivot.add(latch);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.006, 6, 16), mats.iron()); ring.position.set(w - 0.15, h * 0.48, 0.07); pivot.add(ring);
  // dark interior behind the door
  // the dark doorway behind the leaf: hides the leaf as it swings in, glows faintly from the hearth
  const voidMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.035, 0.02, 0.012) });
  const inside = new THREE.Mesh(new THREE.PlaneGeometry(w, h), voidMat); inside.position.set(0, h / 2, -0.012); g.add(inside);
  g.userData.voidMat = voidMat;
  g.userData.pivot = pivot;
  shadows(g);
  return g;
}

// ---------- cottage ----------
// Footprint w (along street, x) by d (depth, z). The front faces +z. Origin at ground centre.
export function cottage({ w = 7, d = 5, h = 4.2, roof = 'thatch', seed = 1, walls = 'plaster', lit = [], door = 0.3,
  windowsUp = [-0.3, 0.3], windowsDown = [0.15, -0.3], doorColor, chimney = 1, smoke = false } = {}) {
  const R = rng(seed);
  const g = new THREE.Group();
  const wallMat = walls === 'stone' ? mats.stone(seed + 20, 0.6) : mats.plaster(seed % 4, walls === 'pink' ? [0.86, 0.76, 0.7] : null);
  // slightly bulging cob walls
  const wg = new THREE.BoxGeometry(w, h, d, 14, 8, 10);
  const p = wg.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const bulge = (fbm(x * 0.5 + seed, y * 0.5 + z * 0.5, 3) - 0.5) * 0.08 * (1 - Math.abs(y / (h / 2)) * 0.5);
    const taper = (y / h) * -0.04; // cob walls lean in slightly
    p.setX(i, x * (1 + taper / w * 2) + Math.sign(x) * bulge * (Math.abs(x) > w / 2 - 0.01 ? 1 : 0));
    p.setZ(i, z + Math.sign(z) * bulge * (Math.abs(z) > d / 2 - 0.01 ? 1 : 0));
  }
  wg.computeVertexNormals();
  // UVs in metres so the plaster texture keeps its scale
  const uv = wg.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const nx = Math.abs(wg.attributes.normal.getX(i)) > 0.5;
    uv.setXY(i, (nx ? z : x) / 3.2, (y + h / 2) / 3.2 * -1 + 1);
  }
  const wallMesh = new THREE.Mesh(wg, wallMat); wallMesh.position.y = h / 2; g.add(wallMesh);
  // tarred plinth band at the base of the cob
  const plinth = box(w + 0.04, 0.45, d + 0.04, new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.85 })); plinth.position.y = 0.2; g.add(plinth);

  // roof
  const over = 0.45, pitch = roof === 'thatch' ? 0.85 : 0.65;
  const half = d / 2 + over;
  const rise = Math.tan(pitch) * (d / 2);
  const slope = Math.hypot(half, Math.tan(pitch) * half);
  const roofLen = w + (roof === 'thatch' ? 0.6 : 0.35);
  const thick = roof === 'thatch' ? 0.42 : 0.12;
  const roofMat = roof === 'thatch' ? mats.thatch() : mats.slate();
  const snowMat = mats.snowCap();
  for (const s of [-1, 1]) {
    const slab = rbox(roofLen, thick, slope, roof === 'thatch' ? 0.16 : 0.03, roofMat, 3);
    slab.rotation.x = s * pitch;
    slab.position.set(0, h + rise / 2 + 0.05, s * (half / 2));
    // move slab so its top surface runs from eave to ridge
    slab.position.y = h + Math.tan(pitch) * (half / 2) - over * Math.tan(pitch) + thick * 0.3;
    g.add(slab);
    // snow blanket: thinner, pillowy, stops short of the eave so the roof edge shows
    const sn = rbox(roofLen + 0.06, 0.2, slope * 0.96, 0.09, snowMat, 3);
    sn.rotation.x = s * pitch;
    const nrm = new THREE.Vector3(0, Math.cos(pitch), s * Math.sin(pitch));
    sn.position.copy(slab.position).addScaledVector(nrm, thick / 2 + 0.06);
    sn.position.z -= s * 0.03;
    g.add(sn);
    // icicles hanging from the eave
    const eaveY = slab.position.y - Math.sin(pitch) * slope / 2 - thick * 0.5;
    const eaveZ = slab.position.z + s * Math.cos(pitch) * slope / 2;
    const ic = icicles(roofLen * 0.9, seed * 3 + (s > 0 ? 1 : 2), iceMat());
    ic.position.set(0, eaveY, eaveZ); g.add(ic);
    if (s > 0) g.userData.eave = { y: eaveY, z: eaveZ };
  }
  const ridgeY = h + Math.tan(pitch) * (half / 2) * 2 - over * Math.tan(pitch) + thick * 0.3;
  if (roof === 'thatch') {
    const ridge = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, roofLen - 0.4, 6, 16), snowMat);
    ridge.rotation.z = Math.PI / 2; ridge.position.set(0, ridgeY + 0.12, 0); ridge.scale.set(1, 1, 0.8); g.add(ridge);
  } else {
    const ridge = new THREE.Mesh(new THREE.CapsuleGeometry(0.12, roofLen - 0.2, 4, 12), snowMat);
    ridge.rotation.z = Math.PI / 2; ridge.position.set(0, ridgeY + 0.12, 0); g.add(ridge);
  }
  // gable ends (triangles of wall)
  const gShape = new THREE.Shape();
  gShape.moveTo(-d / 2, 0); gShape.lineTo(d / 2, 0); gShape.lineTo(0, rise); gShape.closePath();
  const gGeo = new THREE.ShapeGeometry(gShape);
  for (const s of [-1, 1]) {
    const gm = new THREE.Mesh(gGeo, wallMat);
    gm.rotation.y = s * Math.PI / 2; gm.position.set(s * (w / 2 - 0.005), h - 0.01, 0);
    if (s < 0) gm.scale.x = -1;
    g.add(gm);
  }
  g.userData.ridgeY = ridgeY; g.userData.roofPitch = pitch; g.userData.roofHalf = half; g.userData.roofLen = roofLen;
  // chimney stack at one gable
  if (chimney) {
    const cx = (w / 2 - 0.5) * (R() < 0.5 ? -1 : 1);
    const ch = box(0.8, 2.2, 0.75, mats.stone(seed + 30, 0.7));
    ch.position.set(cx, ridgeY + 0.1, 0); g.add(ch);
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.4, 12), new THREE.MeshStandardMaterial({ color: 0x5a2e22, roughness: 0.8 }));
    pot.position.set(cx, ridgeY + 1.4, 0); g.add(pot);
    const cap = rbox(0.86, 0.12, 0.8, 0.05, snowMat); cap.position.set(cx, ridgeY + 1.24, 0); g.add(cap);
    g.userData.chimneyTop = new THREE.Vector3(cx, ridgeY + 1.6, 0);
  }
  // front door
  const dr = plankDoor({ seed: seed + 3, color: doorColor });
  dr.position.set(door * w / 2 * 2 - (door > 0 ? 0 : 0), 0, d / 2 + 0.02);
  dr.position.x = door * (w / 2 - 0.8);
  g.add(dr); g.userData.door = dr;
  // windows: front face, ground and upper floor
  const wins = [];
  const addWin = (fx, y, isLit, sizeK = 1) => {
    const win = casement({ w: 0.75 * sizeK, h: 0.85 * sizeK, lit: isLit });
    win.position.set(fx * (w / 2 - 0.6), y, d / 2 + 0.04);
    g.add(win); wins.push(win);
  };
  windowsDown.forEach((fx, i) => addWin(fx, 1.35, lit.includes('d' + i)));
  windowsUp.forEach((fx, i) => addWin(fx, h - 0.9, lit.includes('u' + i), 0.85));
  g.userData.windows = wins;
  shadows(g);
  return g;
}

// ---------- walls, gates ----------
// a rubble wall from a to b ([x,z]), height h, with a snow coping
export function stoneWall(a, b, { h = 1.3, t = 0.5, seed = 9, red = 0.5, snow = true } = {}) {
  const g = new THREE.Group();
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const L = Math.hypot(dx, dz);
  const geo = new THREE.BoxGeometry(L, h, t, Math.max(2, Math.round(L * 2)), 4, 2);
  const p = geo.attributes.position, uv = geo.attributes.uv, n0 = geo.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const nz = Math.abs(n0.getZ(i)) > 0.5, nx = Math.abs(n0.getX(i)) > 0.5;
    uv.setXY(i, nx ? (z + 7) / 2.4 : (x + 7) / 2.4, (y + h / 2) / 2.4);
    p.setZ(i, z + Math.sign(z) * (vnoise(x * 2 + seed, y * 2) - 0.5) * 0.05);
  }
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, mats.stone(seed, red));
  mesh.position.y = h / 2;
  g.add(mesh);
  if (snow) {
    const cap = rbox(L + 0.06, 0.16, t + 0.08, 0.07, mats.snowCap(), 3);
    cap.position.y = h + 0.05; g.add(cap);
  }
  g.position.set(a[0] + dx / 2, 0, a[1] + dz / 2);
  g.rotation.y = -Math.atan2(dz, dx);
  g.userData.top = h + 0.13; g.userData.length = L;
  shadows(g);
  return g;
}

export function gatePier(h = 1.7, seed = 12) {
  const g = new THREE.Group();
  const pier = box(0.55, h, 0.55, mats.stone(seed, 0.4)); pier.position.y = h / 2; g.add(pier);
  const capS = rbox(0.68, 0.12, 0.68, 0.03, mats.stone(seed + 1, 0.1)); capS.position.y = h + 0.06; g.add(capS);
  const sn = rbox(0.66, 0.14, 0.66, 0.06, mats.snowCap()); sn.position.y = h + 0.17; g.add(sn);
  shadows(g);
  return g;
}

// a tall ledged-and-braced plank gate between piers, chained and padlocked
export function lockedGate({ w = 1.3, h = 1.8, seed = 14 } = {}) {
  const g = new THREE.Group();
  for (const s of [-1, 1]) { const pr = gatePier(h + 0.15, seed + s); pr.position.x = s * (w / 2 + 0.3); g.add(pr); }
  const wood = mats.wood(seed, [0.26, 0.19, 0.13]);
  const leaf = new THREE.Group(); g.add(leaf);
  const planks = 7;
  for (let i = 0; i < planks; i++) {
    const pw = w / planks;
    const ph = h - 0.05 - Math.abs(i - (planks - 1) / 2) * 0.02;
    const b = box(pw - 0.012, ph, 0.04, wood); b.position.set(-w / 2 + pw * (i + 0.5), ph / 2 + 0.05, 0); leaf.add(b);
  }
  for (const y of [0.3, h - 0.3]) { const r = box(w, 0.12, 0.05, wood); r.position.set(0, y, -0.045); leaf.add(r); }
  const brace = box(Math.hypot(w, h - 0.6) - 0.1, 0.11, 0.05, wood);
  brace.rotation.z = Math.atan2(h - 0.6, w); brace.position.set(0, h / 2, -0.045); leaf.add(brace);
  // iron chain looped through the gate and round the pier, and a padlock
  const chainMat = mats.iron();
  const linkG = new THREE.TorusGeometry(0.022, 0.006, 6, 12);
  // the chain runs from a staple on the gate's edge to a ring on the pier's face, sagging, with the lock at the bottom
  const N = 15;
  const chain = new THREE.InstancedMesh(linkG, chainMat, N);
  const m = new THREE.Matrix4();
  const P0 = new THREE.Vector3(w / 2 - 0.1, 1.04, 0.05), P1 = new THREE.Vector3(w / 2 + 0.22, 1.02, 0.3);
  const pts = [];
  for (let i = 0; i < N; i++) {
    const k = i / (N - 1);
    const p = P0.clone().lerp(P1, k); p.y -= Math.sin(k * Math.PI) * 0.13;
    pts.push(p);
  }
  for (let i = 0; i < N; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(N - 1, i + 1)];
    const dir = b.clone().sub(a).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir);
    if (i % 2) q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2));
    m.compose(pts[i], q, new THREE.Vector3(1, 1, 1));
    chain.setMatrixAt(i, m);
  }
  g.add(chain);
  const staple = new THREE.Mesh(new THREE.TorusGeometry(0.02, 0.005, 6, 12, Math.PI), mats.iron()); staple.position.copy(P0).add(new THREE.Vector3(0, 0, -0.02)); g.add(staple);
  const lock = new THREE.Group();
  const body = rbox(0.075, 0.085, 0.03, 0.012, mats.iron()); lock.add(body);
  const shackle = new THREE.Mesh(new THREE.TorusGeometry(0.025, 0.006, 8, 16, Math.PI), mats.iron()); shackle.position.y = 0.042; lock.add(shackle);
  const key = box(0.007, 0.018, 0.01, new THREE.MeshStandardMaterial({ color: 0x050505 })); key.position.set(0, -0.012, 0.016); lock.add(key);
  const low = pts[Math.floor(N / 2)];
  lock.position.set(low.x, low.y - 0.07, low.z + 0.01); lock.rotation.y = -0.6; g.add(lock);
  g.userData.lock = lock;
  // snow resting on top of the gate's rails
  const sn = rbox(w, 0.04, 0.07, 0.015, mats.snowCap()); sn.position.set(0, h + 0.02, 0); g.add(sn);
  shadows(g);
  return g;
}

// ---------- church ----------
export function churchTower({ s = 1, seed = 40 } = {}) {
  const g = new THREE.Group();
  const stone = mats.stone(seed, 0.75);
  const H = 19 * s, W = 4.6 * s;
  const shaft = box(W, H, W, stone); shaft.position.y = H / 2; g.add(shaft);
  // set-back buttresses
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    for (let k = 0; k < 3; k++) {
      const bh = H * (0.42 - k * 0.1);
      const b = box(0.6 * s, bh, 0.6 * s, stone);
      b.position.set(x * (W / 2 + 0.1 * s), bh / 2 + k * 0.4, z * (W / 2 + 0.1 * s)); g.add(b);
    }
  }
  // crenellated parapet and corner pinnacles
  const crenG = [];
  for (let i = -3; i <= 3; i++) {
    if (i % 2) continue;
    for (const [rx, rz] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
      const c = new THREE.BoxGeometry(0.5 * s, 0.7 * s, 0.35 * s);
      c.translate(rz ? i * 0.6 * s : rx * (W / 2 - 0.1 * s), H + 0.35 * s, rx ? i * 0.6 * s : rz * (W / 2 - 0.1 * s));
      crenG.push(c);
    }
  }
  const pg = new THREE.BoxGeometry(W + 0.2 * s, 0.4 * s, W + 0.2 * s); pg.translate(0, H - 0.1 * s, 0); crenG.push(pg);
  g.add(new THREE.Mesh(mergeGeoms(crenG), stone));
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const pin = new THREE.Mesh(new THREE.ConeGeometry(0.28 * s, 2.0 * s, 4), stone);
    pin.position.set(x * (W / 2 - 0.05), H + 1.2 * s, z * (W / 2 - 0.05)); pin.rotation.y = Math.PI / 4; g.add(pin);
    const pb = box(0.5 * s, 0.7 * s, 0.5 * s, stone); pb.position.set(x * (W / 2 - 0.05), H + 0.2 * s, z * (W / 2 - 0.05)); g.add(pb);
  }
  // belfry openings (louvred, dark)
  const dark = new THREE.MeshStandardMaterial({ color: 0x07070a, roughness: 1 });
  for (const r of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    const o = new THREE.Group();
    const op = box(0.9 * s, 2.2 * s, 0.1, dark); op.position.set(0, H - 2.6 * s, W / 2 + 0.01); o.add(op);
    const arch = new THREE.Mesh(new THREE.CircleGeometry(0.45 * s, 16, 0, Math.PI), dark); arch.position.set(0, H - 1.5 * s, W / 2 + 0.06); o.add(arch);
    o.rotation.y = r; g.add(o);
  }
  // clock-less west window
  const ww = box(1.2 * s, 3 * s, 0.1, dark); ww.position.set(0, 4.5 * s, W / 2 + 0.01); g.add(ww);
  // snow on the parapet walk
  const sn = rbox(W - 0.4, 0.3, W - 0.4, 0.1, mats.snowCap()); sn.position.y = H + 0.05; g.add(sn);
  shadows(g);
  g.userData.height = H;
  return g;
}

export function churchNave({ len = 16, w = 7, h = 6, seed = 41 } = {}) {
  const g = new THREE.Group();
  const stone = mats.stone(seed, 0.7);
  const wall = box(w, h, len, stone); wall.position.y = h / 2; g.add(wall);
  const pitch = 0.9, half = w / 2 + 0.3, slope = half / Math.cos(pitch);
  for (const s of [-1, 1]) {
    const r = rbox(slope, 0.25, len + 0.4, 0.05, mats.slate()); r.rotation.z = -s * pitch;
    r.position.set(s * half / 2, h + Math.tan(pitch) * half / 2, 0); g.add(r);
    const sn = rbox(slope * 0.98, 0.22, len + 0.3, 0.1, mats.snowCap()); sn.rotation.z = -s * pitch;
    sn.position.set(s * (half / 2 - 0.12 * Math.sin(pitch)), h + Math.tan(pitch) * half / 2 + 0.2, 0); g.add(sn);
  }
  // tall pointed windows with faint light
  for (const z of [-5, 0, 5]) for (const s of [-1, 1]) {
    const win = box(0.05, 2.6, 1.1, new THREE.MeshStandardMaterial({ color: 0x0a0b10, emissive: new THREE.Color(0.6, 0.38, 0.18), emissiveIntensity: 0.15 }));
    win.position.set(s * (w / 2 + 0.01), h * 0.55, z); g.add(win);
  }
  shadows(g);
  return g;
}

// ---------- trees ----------
export function bareTree({ seed = 1, height = 9, spread = 1, snow = 1 } = {}) {
  const R = rng(seed);
  const geoms = [];
  const up = new THREE.Vector3(0, 1, 0);
  function branch(start, dir, len, rad, depth) {
    const segs = 3;
    let p = start.clone(), d = dir.clone();
    for (let i = 0; i < segs; i++) {
      const l = len / segs;
      const r0 = rad * (1 - i / segs * 0.45), r1 = rad * (1 - (i + 1) / segs * 0.45);
      const c = new THREE.CylinderGeometry(r1, r0, l, Math.max(4, Math.round(10 - (4 - depth) * 1.5)), 1);
      c.translate(0, l / 2, 0);
      const q = new THREE.Quaternion().setFromUnitVectors(up, d.clone().normalize());
      c.applyQuaternion(q); c.translate(p.x, p.y, p.z);
      geoms.push(c);
      p = p.clone().addScaledVector(d.clone().normalize(), l);
      d.add(new THREE.Vector3((R() - 0.5) * 0.45, (R() - 0.35) * 0.25, (R() - 0.5) * 0.45)).normalize();
    }
    if (depth <= 0) return;
    const kids = depth > 2 ? 3 : 2 + (R() < 0.5 ? 1 : 0);
    for (let k = 0; k < kids; k++) {
      const a = R() * Math.PI * 2;
      const nd = d.clone().add(new THREE.Vector3(Math.cos(a) * spread * 0.9, 0.25 + R() * 0.3, Math.sin(a) * spread * 0.9)).normalize();
      branch(p, nd, len * (0.6 + R() * 0.15), rad * 0.62, depth - 1);
    }
  }
  branch(new THREE.Vector3(0, -0.3, 0), new THREE.Vector3(0, 1, 0), height * 0.38, height * 0.032, 4);
  const mesh = new THREE.Mesh(mergeGeoms(geoms), mats.bark());
  mesh.castShadow = true; mesh.receiveShadow = true;
  return mesh;
}

export function yew({ seed = 2, height = 6 } = {}) {
  const R = rng(seed);
  const g = new THREE.Group();
  const leaf = new THREE.MeshStandardMaterial({ color: 0x0f1a12, roughness: 0.95 });
  const snow = mats.snowCap();
  for (let i = 0; i < 9; i++) {
    const y = height * (0.15 + i / 11);
    const r = (1 - i / 10) * height * 0.32 + 0.2;
    const s = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 2), leaf);
    s.position.set((R() - 0.5) * 0.6, y, (R() - 0.5) * 0.6); s.scale.y = 0.55; g.add(s);
    const c = new THREE.Mesh(new THREE.SphereGeometry(r * 0.82, 16, 8, 0, Math.PI * 2, 0, 1.1), snow);
    c.position.copy(s.position); c.position.y += r * 0.22; c.scale.y = 0.4; g.add(c);
  }
  shadows(g);
  return g;
}

// ---------- props ----------
export function lantern({ lit = true } = {}) {
  const g = new THREE.Group();
  const tin = new THREE.MeshStandardMaterial({ color: 0x2a2724, roughness: 0.45, metalness: 0.8 });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.075, 0.03, 16), tin); g.add(base);
  const top = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.07, 16), tin); top.position.y = 0.22; g.add(top);
  const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.062, 0.18, 16, 1, true), new THREE.MeshPhysicalMaterial({
    color: 0xfff0d0, roughness: 0.15, transparent: true, opacity: 0.35, emissive: new THREE.Color(1, 0.6, 0.25), emissiveIntensity: lit ? 0.9 : 0, side: THREE.DoubleSide }));
  glass.position.y = 0.11; g.add(glass);
  for (let i = 0; i < 4; i++) { const bar = box(0.008, 0.18, 0.008, tin); const a = i * Math.PI / 2 + 0.4; bar.position.set(Math.cos(a) * 0.065, 0.11, Math.sin(a) * 0.065); g.add(bar); }
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.005, 6, 16, Math.PI), tin); handle.position.y = 0.27; g.add(handle);
  const candle = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.06, 10), mats.candleWax()); candle.position.y = 0.06; g.add(candle);
  const flame = new THREE.Mesh(new THREE.SphereGeometry(0.012, 10, 8), mats.flame()); flame.scale.set(0.7, 1.8, 0.7); flame.position.y = 0.115; g.add(flame);
  flame.visible = lit;
  g.userData.flame = flame;
  g.userData.handleTop = new THREE.Vector3(0, 0.32, 0);
  if (lit) {
    const light = new THREE.PointLight(0xffa04a, 2.2, 9, 1.6);
    light.position.y = 0.12; g.add(light);
    g.userData.light = light;
  }
  shadows(g, true, false);
  glass.castShadow = false;
  return g;
}

export function barrel(seed = 5) {
  const g = new THREE.Group();
  const prof = [];
  for (let i = 0; i <= 10; i++) { const y = i / 10; prof.push(new THREE.Vector2(0.28 + Math.sin(y * Math.PI) * 0.05, y * 0.85)); }
  const b = new THREE.Mesh(new THREE.LatheGeometry(prof, 20), mats.wood(seed, [0.25, 0.18, 0.12])); g.add(b);
  for (const y of [0.12, 0.73]) { const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.31, 0.01, 6, 24), mats.iron()); hoop.rotation.x = Math.PI / 2; hoop.position.y = y; g.add(hoop); }
  const sn = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.29, 0.1, 20), mats.snowCap()); sn.position.y = 0.88; g.add(sn);
  shadows(g);
  return g;
}

export function woodpile(seed = 6) {
  const R = rng(seed);
  const geoms = [];
  for (let r = 0; r < 5; r++) for (let i = 0; i < 7 - r; i++) {
    const c = new THREE.CylinderGeometry(0.07 + R() * 0.03, 0.08, 0.7, 7);
    c.rotateX(Math.PI / 2); c.translate((i - (6 - r) / 2) * 0.17, 0.08 + r * 0.145, (R() - 0.5) * 0.1);
    geoms.push(c);
  }
  const m = new THREE.Mesh(mergeGeoms(geoms), mats.wood(seed, [0.33, 0.25, 0.17]));
  const g = new THREE.Group(); g.add(m);
  const sn = rbox(1.25, 0.12, 0.75, 0.05, mats.snowCap()); sn.position.y = 0.8; g.add(sn);
  shadows(g);
  return g;
}

// chimney smoke: a column of soft billboards rising and drifting (deterministic in t)
export function chimneySmoke(count = 14, color = 0x6c7686) {
  const g = new THREE.Group();
  const tex = noiseTexture();
  const mats_ = [];
  for (let i = 0; i < count; i++) {
    const mat = new THREE.ShaderMaterial({
      uniforms: { uNoise: { value: tex }, uColor: { value: new THREE.Color(color) }, uA: { value: 0 }, uSeed: { value: i * 1.37 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: `uniform sampler2D uNoise; uniform vec3 uColor; uniform float uA, uSeed; varying vec2 vUv;
        void main(){ float r = length(vUv - 0.5) * 2.0; float n = texture2D(uNoise, vUv * 0.6 + uSeed).r;
          float a = smoothstep(1.0, 0.2, r + (n - 0.5) * 0.6) * uA; gl_FragColor = vec4(uColor, a);
          #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false,
    });
    mats_.push(mat);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
    m.onBeforeRender = (r, s, cam) => { m.quaternion.copy(cam.quaternion); m.updateMatrixWorld(); };
    g.add(m);
  }
  g.userData.set = (t) => {
    g.children.forEach((m, i) => {
      const life = 6, ph = ((t / life + i / count) % 1);
      m.position.set(ph * 1.6 + Math.sin(t * 0.7 + i) * 0.1, ph * 3.5, Math.sin(i * 2.1) * 0.15);
      const s = 0.4 + ph * 1.8; m.scale.set(s, s, s);
      mats_[i].uniforms.uA.value = Math.sin(ph * Math.PI) * 0.22;
    });
  };
  return g;
}
