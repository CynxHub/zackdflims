// Villagers of 1855: a sculpted head (eyes, lids, brows, lips, ears) with expression morphs
// (jaw open, inner brows raised in fear, brows knitted in confusion, frown), a jointed body and
// period clothing: greatcoats and smock frocks, felt hats, knitted mufflers, shawls, linen caps,
// long skirts. Faces carry cold-reddened cheeks and noses; men carry sideburns or beards.
import * as THREE from 'three';
import { mats, cloth, skin as skinMat, hair as hairMat, eye as eyeMat, leather } from './materials.js';
import { clamp, smooth, lerp, vnoise, fbm, hash2, shadows } from './util.js';

const G = (x, y, sx, sy) => Math.exp(-((x / sx) ** 2 + (y / sy) ** 2));

// ---------------------------------------------------------------- head sculpt
// p is a point on the base ellipsoid; returns the sculpted position for expression e.
function sculpt(n, P, e) {
  const ax = 0.074 * P.wide, ay = 0.114, az = 0.097;
  let x = n.x * ax, y = n.y * ay, z = n.z * az;
  const front = smooth((n.z + 0.1) / 0.5);
  // jaw & chin narrower; back of the lower head tucks into the neck
  const low = smooth(-y / ay);
  x *= 1 - (0.3 - 0.08 * P.jaw) * low * smooth((n.z + 0.3) / 0.8);
  if (z < 0) z *= 1 - 0.38 * low * smooth(-n.z / 0.6);
  // occipital bulge, cranium slightly taller at the back
  if (y > 0) { z *= 1 + 0.06 * smooth(y / ay) * smooth(-n.z / 0.5); y *= 1 + 0.03 * smooth(-n.z / 0.6); }
  // flatten the face plane
  if (z > 0) z = lerp(z, z * 0.9, smooth(z / az));
  const fx = x, fy = y;
  let dz = 0, dy = 0, dx = 0;
  // forehead recedes above the brow
  dz -= 0.01 * smooth((fy - 0.035) / 0.07) * front;
  // temples
  dx -= Math.sign(fx) * 0.004 * G(Math.abs(fx) - 0.06, fy - 0.03, 0.015, 0.025);
  // eye sockets and brow ridge
  for (const s of [-1, 1]) {
    dz -= 0.012 * G(fx - s * 0.031, fy - 0.016, 0.017, 0.011) * front;
    dz += (0.005 + 0.002 * P.brow) * G(fx - s * 0.032, fy - 0.035, 0.024, 0.0075) * front;
    dz += 0.004 * G(fx - s * 0.048, fy + 0.006, 0.016, 0.012) * front; // cheekbone
    dx += s * 0.003 * G(fx - s * 0.05, fy + 0.004, 0.02, 0.016);
    // cheeks hollow a little with age
    dz -= 0.004 * P.age * G(fx - s * 0.045, fy + 0.035, 0.015, 0.02) * front;
    // nasolabial fold
    const fl = G(fx - s * (0.02 + (-fy - 0.03) * 0.35), fy + 0.045, 0.003, 0.018) * front;
    dz -= (0.0012 + 0.0025 * P.age) * fl;
  }
  // nose: bridge -> tip, alae
  const nt = clamp((0.022 - fy) / 0.054);               // 0 at bridge top, 1 at tip
  const nW = lerp(0.0075, 0.012, nt) * P.noseW;
  const ridge = G(fx, 0, nW, 1) * smooth((0.026 - fy) / 0.01) * smooth((fy + 0.042) / 0.006);
  dz += ridge * lerp(0.006, 0.027 * P.nose, nt ** 1.3) * front;
  for (const s of [-1, 1]) dz += 0.008 * G(fx - s * 0.0135, fy + 0.034, 0.007, 0.0065) * front; // alae
  dz -= 0.004 * G(fx, fy + 0.043, 0.006, 0.003) * front;  // columella notch
  // philtrum
  dz -= 0.0015 * G(fx, fy + 0.049, 0.0035, 0.004) * front;
  // lips
  const mW = 0.025 * P.mouthW;
  const lipMask = smooth((mW - Math.abs(fx)) / 0.008);
  dz += (0.0055 * P.lips) * G(fx, fy + 0.0535, mW * 0.95, 0.004) * lipMask * front;
  dz += (0.0065 * P.lips) * G(fx, fy + 0.0645, mW * 0.85, 0.005) * lipMask * front;
  // mouth corners pulled down by a frown
  const corner = (G(fx - mW, fy + 0.058, 0.007, 0.007) + G(fx + mW, fy + 0.058, 0.007, 0.007));
  dy -= 0.0035 * e.frown * corner;
  // chin and jaw line
  dz += 0.008 * G(fx, fy + 0.094, 0.018, 0.012) * front;
  dz += 0.004 * G(fx, fy + 0.08, 0.03, 0.01) * front * P.jaw;
  // brow expressions: inner brows up (fear) / knitted down (confusion)
  const inner = G(Math.abs(fx) - 0.014, fy - 0.036, 0.014, 0.013) * front;
  const fore = G(fx, fy - 0.065, 0.05, 0.02) * front;
  dy += 0.0055 * e.browUp * inner + 0.0025 * e.browUp * fore;
  dz += 0.0007 * e.browUp * Math.sin(fy * 520) * G(fx, fy - 0.07, 0.04, 0.016) * front; // forehead wrinkles
  dy -= 0.0035 * e.browDown * inner;
  dx -= Math.sign(fx) * 0.002 * e.browDown * inner;
  dz -= 0.0012 * e.browDown * G(Math.abs(fx) - 0.006, fy - 0.03, 0.0025, 0.01) * front; // glabella creases
  x = fx + dx; y = fy + dy; z += dz;
  // mouth line: a crease that becomes the opening when the jaw drops
  const crease = G(fx, fy + 0.058, mW * 0.92, 0.0022) * lipMask * front;
  z -= crease * (0.003 + 0.012 * e.jaw);
  // jaw rotation about the hinge (in front of the ears)
  if (e.jaw > 0) {
    const w = smooth((-0.0585 - fy) / 0.004) * smooth((n.z + 0.45) / 0.5);
    const a = -0.2 * e.jaw * w;
    const hy = 0.0, hz = -0.012;
    const yy = y - hy, zz = z - hz;
    y = hy + yy * Math.cos(a) - zz * Math.sin(a);
    z = hz + yy * Math.sin(a) + zz * Math.cos(a);
    // upper lip lifts slightly
    y += 0.002 * e.jaw * smooth((fy + 0.058) / 0.004) * G(fx, fy + 0.053, mW, 0.006);
  }
  return [x, y, z];
}

const headGeoCache = new Map();
function headGeometry(P) {
  const key = JSON.stringify(P);
  if (headGeoCache.has(key)) return headGeoCache.get(key);
  const W = 200, H = 170;
  const g = new THREE.SphereGeometry(1, W, H);
  // rotate so the sphere's pole axis is y (default); we want dense rings around the face, so keep
  const pos = g.attributes.position;
  const base = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) base.set([pos.getX(i), pos.getY(i), pos.getZ(i)], i * 3);
  const n = new THREE.Vector3();
  const build = (e) => {
    const arr = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      n.set(base[i * 3], base[i * 3 + 1], base[i * 3 + 2]);
      const p = sculpt(n, P, e);
      arr[i * 3] = p[0]; arr[i * 3 + 1] = p[1]; arr[i * 3 + 2] = p[2];
    }
    return arr;
  };
  const E0 = { jaw: 0, browUp: 0, browDown: 0, frown: 0 };
  const neutral = build(E0);
  pos.array.set(neutral);
  g.computeVertexNormals();
  const morphs = [];
  const normals = [];
  for (const k of ['jaw', 'browUp', 'browDown', 'frown']) {
    const t = build({ ...E0, [k]: 1 });
    const d = new Float32Array(t.length);
    for (let i = 0; i < t.length; i++) d[i] = t[i] - neutral[i];
    morphs.push(new THREE.BufferAttribute(d, 3));
    const tg = new THREE.BufferGeometry(); tg.setAttribute('position', new THREE.BufferAttribute(t, 3)); tg.setIndex(g.index); tg.computeVertexNormals();
    const nn = tg.attributes.normal.array, n0 = g.attributes.normal.array;
    const dn = new Float32Array(nn.length);
    for (let i = 0; i < nn.length; i++) dn[i] = nn[i] - n0[i];
    normals.push(new THREE.BufferAttribute(dn, 3));
  }
  g.morphAttributes.position = morphs;
  g.morphAttributes.normal = normals;
  g.morphTargetsRelative = true;
  // vertex colours: lips, cold-reddened cheeks/nose/ears, eyebrows, stubble, mouth interior
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const nx = base[i * 3], ny = base[i * 3 + 1], nz = base[i * 3 + 2];
    const x = nx * 0.074 * P.wide, y = ny * 0.114;
    const front = smooth((nz + 0.1) / 0.5);
    let r = 1, gg = 1, b = 1;
    const mW = 0.025 * P.mouthW;
    const lip = (G(x, y + 0.0535, mW * 0.9, 0.0045) + G(x, y + 0.0645, mW * 0.8, 0.0055)) * front * smooth((mW + 0.004 - Math.abs(x)) / 0.006);
    r -= 0.05 * lip; gg -= 0.3 * lip; b -= 0.25 * lip;
    const cold = (G(x - 0.045, y + 0.02, 0.022, 0.02) + G(x + 0.045, y + 0.02, 0.022, 0.02) + G(x, y + 0.025, 0.012, 0.012) * 1.2) * front * P.cold;
    gg -= 0.22 * cold; b -= 0.2 * cold;
    // eyebrows
    let brow = 0;
    for (const s of [-1, 1]) {
      const bx = (x - s * 0.031) / 0.021;
      const curve = 0.038 + 0.004 * (1 - bx * bx) - 0.002 * s * bx;
      brow = Math.max(brow, smooth((1 - Math.abs(bx)) / 0.3) * G(0, y - curve, 1, 0.0034 * P.browThick));
    }
    brow *= front * (0.6 + 0.4 * vnoise(x * 900, y * 900));
    const hc = P.hairColor;
    r = lerp(r, hc[0] * 1.2, brow * 0.85); gg = lerp(gg, hc[1] * 1.2, brow * 0.85); b = lerp(b, hc[2] * 1.2, brow * 0.85);
    // stubble shadow
    const beardZone = smooth((-y - 0.045) / 0.02) * smooth((n => n)(nz + 0.2) / 0.4) * (1 - lip);
    const st = beardZone * P.stubble * (0.7 + 0.3 * vnoise(x * 1500, y * 1500));
    r -= 0.18 * st; gg -= 0.16 * st; b -= 0.1 * st;
    // mouth interior: dark where the crease opens
    const crease = G(x, y + 0.058, mW * 0.9, 0.0028) * front;
    r = lerp(r, 0.12, crease * 0.9); gg = lerp(gg, 0.04, crease * 0.9); b = lerp(b, 0.04, crease * 0.9);
    col[i * 3] = clamp(r); col[i * 3 + 1] = clamp(gg); col[i * 3 + 2] = clamp(b);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  headGeoCache.set(key, g);
  return g;
}

// hair / beard shells: the head surface pushed outward, cut by a mask (alpha-tested)
function shellGeometry(P, maskFn, offset, layer) {
  const W = 120, H = 100;
  const g = new THREE.SphereGeometry(1, W, H);
  const pos = g.attributes.position;
  const n = new THREE.Vector3();
  const col = new Float32Array(pos.count * 4);
  for (let i = 0; i < pos.count; i++) {
    n.set(pos.getX(i), pos.getY(i), pos.getZ(i));
    const p = sculpt(n, P, { jaw: 0, browUp: 0, browDown: 0, frown: 0 });
    const k = 1 + offset / Math.hypot(...p);
    const m = maskFn(n, p);
    const noise = vnoise(n.x * 60 + layer * 5, n.y * 60) * 0.5 + vnoise(n.x * 220, n.y * 220 + layer) * 0.5;
    const a = m - layer * 0.18 + (noise - 0.5) * 0.5;
    pos.setXYZ(i, p[0] * k, p[1] * k - offset * 0.2 * smooth(-n.y), p[2] * k);
    col.set([1, 1, 1, a > 0.35 ? 1 : 0], i * 4);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 4));
  g.computeVertexNormals();
  return g;
}

function ear(skinM) {
  const g = new THREE.Group();
  const outer = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.0065, 10, 24, Math.PI * 1.6), skinM);
  outer.rotation.z = -Math.PI * 0.55; outer.scale.set(0.75, 1.15, 0.7);
  g.add(outer);
  const bowl = new THREE.Mesh(new THREE.SphereGeometry(0.018, 16, 12), skinM);
  bowl.scale.set(0.5, 1.05, 0.35); bowl.position.set(0, -0.002, -0.004); g.add(bowl);
  const lobe = new THREE.Mesh(new THREE.SphereGeometry(0.007, 10, 8), skinM); lobe.position.set(0.002, -0.026, 0.001); g.add(lobe);
  return g;
}

// ---------------------------------------------------------------- head assembly
export function makeHead(P) {
  const head = new THREE.Group();
  const sm = skinMat(P.skin, P.seed, P.age);
  const skinV = sm.clone();
  skinV.vertexColors = true;
  const geo = headGeometry(P.shape);
  const mesh = new THREE.Mesh(geo, skinV);
  mesh.castShadow = true; mesh.receiveShadow = true;
  head.add(mesh);
  // eyes
  const eyes = [], lids = [], lowLids = [];
  const eM = eyeMat(P.iris);
  for (const s of [-1, 1]) {
    const socket = new THREE.Group();
    socket.position.set(s * 0.031 * P.shape.wide, 0.0165, 0.0672);
    head.add(socket);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.0117, 32, 24), eM);
    ball.rotation.x = Math.PI / 2; // texture pole (v=0) faces +z
    const eyeG = new THREE.Group(); eyeG.add(ball); socket.add(eyeG);
    eyes.push(eyeG);
    const lidGeo = new THREE.SphereGeometry(0.0131, 28, 14, 0, Math.PI * 2, 0, Math.PI * 0.5);
    const up = new THREE.Mesh(lidGeo, sm); socket.add(up); lids.push(up);
    const low = new THREE.Mesh(lidGeo, sm); low.rotation.z = Math.PI; socket.add(low); lowLids.push(low);
    // lash line
    const lash = new THREE.Mesh(new THREE.TorusGeometry(0.0131, 0.0007, 4, 24, Math.PI), new THREE.MeshStandardMaterial({ color: 0x120c08, roughness: 0.8 }));
    lash.rotation.y = Math.PI / 2; up.add(lash);
  }
  // ears
  for (const s of [-1, 1]) {
    const e = ear(sm);
    e.position.set(s * 0.073 * P.shape.wide, 0.004, -0.008);
    e.rotation.y = s * (Math.PI / 2 - 0.3); e.scale.x = s; // ear faces outward, turned a little forward
    head.add(e);
  }
  // hair cap and facial hair
  const hm = hairMat(P.hairHex);
  const hmA = hm.clone(); hmA.vertexColors = true; hmA.alphaTest = 0.5; hmA.side = THREE.DoubleSide;
  if (P.hair !== 'none') {
    const hairline = (n, p) => {
      const top = smooth((p[1] - (0.045 - 0.02 * Math.max(0, n.z))) / 0.012) * (n.z > 0.45 ? smooth((p[1] - 0.078 - (P.recede || 0) * 0.012) / 0.01) : 1);
      const sides = smooth((p[1] + 0.02) / 0.02) * smooth((-n.z + 0.35) / 0.15);
      const nape = smooth((-n.z) / 0.3) * smooth((p[1] + 0.06) / 0.02);
      const ears = 1 - G(Math.abs(p[0]) - 0.072, p[1], 0.015, 0.025);
      return clamp(Math.max(top, sides * 0.95, nape) * ears) * (P.hair === 'long' ? 1.2 : 1);
    };
    for (let l = 0; l < 3; l++) {
      const shell = new THREE.Mesh(shellGeometry(P.shape, hairline, 0.003 + l * 0.0035, l), hmA);
      shell.castShadow = true; head.add(shell);
    }
  }
  if (P.beard && P.beard !== 'none') {
    const beardMask = (n, p) => {
      const y = p[1], x = p[0];
      const front = smooth((n.z + 0.3) / 0.4);
      if (P.beard === 'chops') { // mutton chops: sideburns to the jaw, chin bare
        return smooth((0.03 - y) / 0.01) * smooth((y + 0.085) / 0.01) * smooth((Math.abs(x) - 0.035) / 0.01) * front * smooth((n.z + 0.5) / 0.3) * (1 - smooth((n.z - 0.2) / 0.3) * smooth((0.06 - Math.abs(x)) / 0.02));
      }
      if (P.beard === 'fringe') { // chin-curtain beard under the jaw, upper lip shaved
        return smooth((-0.055 - y) / 0.008) * front + smooth((0.02 - y) / 0.01) * smooth((Math.abs(x) - 0.055) / 0.01) * front * smooth((n.z + 0.4) / 0.3);
      }
      return smooth((-0.04 - y) / 0.01) * front; // full beard
    };
    for (let l = 0; l < 3; l++) {
      const shell = new THREE.Mesh(shellGeometry(P.shape, beardMask, 0.0025 + l * 0.004, l), hmA);
      shell.castShadow = true; head.add(shell);
    }
  }
  const api = {
    group: head, mesh,
    eyes, lids, lowLids,
    // expression: {jaw, browUp, browDown, frown, open (lids 0 closed..1 normal..1.4 wide), lookX, lookY}
    set(ex = {}) {
      const inf = mesh.morphTargetInfluences;
      inf[0] = ex.jaw || 0; inf[1] = ex.browUp || 0; inf[2] = ex.browDown || 0; inf[3] = ex.frown || 0;
      const open = ex.open ?? 1;
      // upper lid: rotated so its edge sits just above the iris when open=1
      const upA = lerp(1.95, 1.08, clamp(open / 1.0)) - clamp(open - 1, 0, 0.6) * 0.45;
      const lowA = lerp(1.75, 1.95, clamp(open)) + clamp(open - 1, 0, 0.6) * 0.3;
      lids.forEach((l) => { l.rotation.set(upA - Math.PI / 2, 0, 0); });
      lowLids.forEach((l) => { l.rotation.set(-(lowA - Math.PI / 2), 0, Math.PI); });
      const lx = ex.lookX || 0, ly = ex.lookY || 0;
      eyes.forEach((e) => { e.rotation.set(-ly, lx, 0); });
    },
  };
  api.set({});
  return api;
}

// ---------------------------------------------------------------- body
const segment = (r0, r1, len, mat, radial = 16) => {
  const g = new THREE.CylinderGeometry(r1, r0, len, radial, 4);
  g.translate(0, -len / 2, 0);
  const m = new THREE.Mesh(g, mat);
  m.castShadow = true; m.receiveShadow = true;
  return m;
};
const ball = (r, mat, sx = 1, sy = 1, sz = 1) => { const m = new THREE.Mesh(new THREE.SphereGeometry(r, 20, 14), mat); m.scale.set(sx, sy, sz); m.castShadow = m.receiveShadow = true; return m; };

// lathe garment from a profile [[radius, y], ...] with fabric folds; sx/sz scale to an oval
function garment(profile, mat, { folds = 0, foldAmp = 0, sx = 1, sz = 0.8, segs = 48, open = 0, seed = 1 } = {}) {
  const pts = profile.map(([r, y]) => new THREE.Vector2(r, y));
  const g = new THREE.LatheGeometry(pts, segs, open ? Math.PI / 2 + open / 2 : 0, Math.PI * 2 - open);
  const p = g.attributes.position;
  const yMin = Math.min(...profile.map((q) => q[1])), yMax = Math.max(...profile.map((q) => q[1]));
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const a = Math.atan2(z, x);
    const down = 1 - (y - yMin) / (yMax - yMin || 1);
    const f = folds ? Math.sin(a * folds + vnoise(a * 3 + seed, y * 2) * 2.5) * foldAmp * down * down : 0;
    const r = Math.hypot(x, z) + f;
    p.setX(i, Math.cos(a) * r * sx); p.setZ(i, Math.sin(a) * r * sz);
  }
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat);
  m.material.side = THREE.DoubleSide;
  m.castShadow = true; m.receiveShadow = true;
  return m;
}

function hand(mat, { glove = false } = {}) {
  const g = new THREE.Group();
  const palm = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.085, 0.028, 2, 2, 2), mat);
  palm.geometry.translate(0, -0.042, 0);
  palm.castShadow = true; g.add(palm);
  const fingers = [];
  for (let i = 0; i < 4; i++) {
    const f = new THREE.Group();
    f.position.set(-0.027 + i * 0.018, -0.085, 0);
    let parent = f;
    const L = [0.03, 0.022, 0.018].map((l) => l * (i === 0 || i === 3 ? 0.85 : 1));
    const segs = [];
    L.forEach((l, k) => {
      const s = new THREE.Group();
      s.position.y = k === 0 ? 0 : -L[k - 1];
      const c = new THREE.Mesh(new THREE.CapsuleGeometry(0.0078 - k * 0.0008, l - 0.008, 4, 8), mat);
      c.position.y = -l / 2; c.castShadow = true; s.add(c);
      parent.add(s); parent = s; segs.push(s);
    });
    g.add(f); fingers.push(segs);
  }
  const thumb = new THREE.Group(); thumb.position.set(-0.038, -0.03, 0.012); thumb.rotation.set(0.4, 0, 0.6);
  const tc = new THREE.Mesh(new THREE.CapsuleGeometry(0.0095, 0.035, 4, 8), mat); tc.position.y = -0.025; thumb.add(tc);
  g.add(thumb);
  g.userData.curl = (c) => fingers.forEach((segs) => segs.forEach((s, k) => (s.rotation.x = c * (k === 0 ? 1.1 : 1.3))));
  g.userData.thumb = thumb;
  return g;
}

// joint layout (metres) for an adult of height H
function skeleton(H) {
  const k = H / 1.72;
  return {
    pelvis: 0.98 * k, spine: 0.1 * k, chest: 0.24 * k, neck: 0.24 * k, head: 0.09 * k,
    shoulderX: 0.185 * k, shoulderY: 0.2 * k, upper: 0.29 * k, fore: 0.26 * k,
    hipX: 0.095 * k, thigh: 0.45 * k, shin: 0.44 * k, k,
  };
}

const DEFAULT_PERSON = {
  sex: 'm', height: 1.72, age: 0.4, seed: 1,
  skin: [0.8, 0.62, 0.52], iris: [0.33, 0.25, 0.17], hairHex: 0x3a2a1e, hairColor: [0.23, 0.16, 0.11],
  hair: 'short', beard: 'none', stubble: 0.5, cold: 0.6,
  shape: { wide: 1, jaw: 1, brow: 1, nose: 1, noseW: 1, lips: 1, mouthW: 1, browThick: 1, age: 0.4, cold: 0.6, stubble: 0.5, hairColor: [0.23, 0.16, 0.11] },
  coat: 0x3b2f26, trousers: 0x2a2622, hat: 'wideawake', hatColor: 0x1d1a18, scarf: 0x6b2a22, smock: false,
  dress: 0x2b2a30, shawl: 0x5a2a24, cap: true, apron: false, bonnet: false, gloves: false,
};

export function makePerson(opts = {}) {
  const P = { ...DEFAULT_PERSON, ...opts };
  P.shape = { ...DEFAULT_PERSON.shape, ...(opts.shape || {}), age: P.age, cold: P.cold, stubble: P.sex === 'm' ? P.stubble : 0, hairColor: P.hairColor };
  const S = skeleton(P.height);
  const root = new THREE.Group();
  const j = {};
  const J = (name, parent, x, y, z) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); j[name] = g; return g; };
  const pelvis = J('pelvis', root, 0, S.pelvis, 0);
  const spine = J('spine', pelvis, 0, S.spine, 0);
  const chest = J('chest', spine, 0, S.chest, 0);
  const neck = J('neck', chest, 0, S.neck, 0);
  const headJ = J('head', neck, 0, S.head, 0);
  for (const s of ['l', 'r']) {
    const sx = s === 'l' ? 1 : -1;
    const sh = J(s + 'Sh', chest, sx * S.shoulderX, S.shoulderY, -0.01);
    const el = J(s + 'El', sh, 0, -S.upper, 0);
    J(s + 'Wr', el, 0, -S.fore, 0);
    const hip = J(s + 'Hip', pelvis, sx * S.hipX, -0.04, 0);
    const kn = J(s + 'Kn', hip, 0, -S.thigh, 0);
    J(s + 'An', kn, 0, -S.shin, 0);
  }
  const male = P.sex === 'm';
  const coatC = P.smock ? 0xb8ad94 : P.coat;
  const coatM = cloth(coatC, 'wool', 0.95, 0.5);
  const trouserM = cloth(P.trousers, 'wool', 0.95);
  const skinM = skinMat(P.skin, P.seed, P.age);
  const bootM = leather(0x17110c);
  const gloveM = P.gloves ? cloth(0x2a2420, 'knit', 1) : skinM;

  // head
  const head = makeHead(P);
  head.group.position.y = 0.075 * S.k;
  head.group.scale.setScalar(S.k * (male ? 1 : 0.95));
  headJ.add(head.group);
  // neck
  const neckM = segment(0.05 * S.k, 0.045 * S.k, 0.16 * S.k, skinM); neckM.position.y = 0.13 * S.k; neck.add(neckM);

  // torso
  if (male) {
    const torsoProf = [[0.15, -0.36], [0.17, -0.25], [0.175, -0.1], [0.19, 0.06], [0.2, 0.16], [0.17, 0.24], [0.1, 0.27], [0.065, 0.29]].map(([r, y]) => [r * S.k, y * S.k]);
    const torso = garment(torsoProf, coatM, { sx: 1.12, sz: 0.74 });
    torso.position.y = S.chest * 0.05; chest.add(torso);
    // coat skirts / smock to the knee, flared, with folds
    const skirtProf = (P.smock ? [[0.17, 0.12], [0.2, -0.05], [0.25, -0.3], [0.3, -0.55]] : [[0.17, 0.12], [0.19, -0.05], [0.23, -0.3], [0.27, -0.56]]).map(([r, y]) => [r * S.k, y * S.k]);
    const skirt = garment(skirtProf, coatM, { folds: 9, foldAmp: 0.012, sx: 1.08, sz: 0.82, open: P.smock ? 0 : 0.35, seed: P.seed });
    skirt.rotation.y = 0; pelvis.add(skirt);
    j.skirt = skirt;
    if (P.smock) { // smocking panel and collar
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(0.2 * S.k, 0.22 * S.k, 1, 12), cloth(0xa69a80, 'knit', 1));
      panel.position.set(0, 0.06 * S.k, 0.155 * S.k); chest.add(panel);
    } else {
      // lapels and buttons
      for (const s of [-1, 1]) {
        const lap = new THREE.Mesh(new THREE.BoxGeometry(0.07 * S.k, 0.2 * S.k, 0.012), coatM);
        lap.position.set(s * 0.06 * S.k, 0.1 * S.k, 0.142 * S.k); lap.rotation.set(-0.12, 0, s * 0.35); chest.add(lap);
      }
      for (let b = 0; b < 4; b++) { const bt = ball(0.008, mats.iron()); bt.position.set(0.035, (-0.02 - b * 0.08) * S.k, 0.138 * S.k); chest.add(bt); }
    }
    // collar turned up against the cold
    const collar = garment([[0.085, 0.0], [0.09, 0.06], [0.095, 0.1]].map(([r, y]) => [r * S.k, y * S.k]), coatM, { sx: 1.05, sz: 0.95, open: 0.8 });
    collar.position.y = 0.23 * S.k; collar.rotation.y = Math.PI; chest.add(collar);
  } else {
    const bodice = garment([[0.14, -0.3], [0.13, -0.15], [0.165, 0.04], [0.17, 0.14], [0.14, 0.22], [0.07, 0.27]].map(([r, y]) => [r * S.k, y * S.k]), cloth(P.dress, 'wool', 0.9), { sx: 1.08, sz: 0.76 });
    chest.add(bodice);
    // full skirt to the ground (attached to the pelvis; it sways rather than bending with the legs)
    const sp = [[0.15, 0.12], [0.2, -0.02], [0.3, -0.35], [0.38, -0.7], [0.44, -0.96]].map(([r, y]) => [r * S.k, y * S.k]);
    const skirt = garment(sp, cloth(P.dress, 'wool', 0.95, 0.3), { folds: 14, foldAmp: 0.018, sx: 1.0, sz: 0.88, seed: P.seed });
    pelvis.add(skirt); j.skirt = skirt;
    if (P.apron) {
      const ap = garment([[0.16, 0.1], [0.24, -0.3], [0.33, -0.8]].map(([r, y]) => [r * S.k, y * S.k]), cloth(0xcfc7b4, 'wool', 0.9), { open: Math.PI * 1.15, sx: 1.04, sz: 0.93, folds: 6, foldAmp: 0.008 });
      ap.rotation.y = Math.PI; pelvis.add(ap);
    }
    // shawl over the shoulders and upper arms, pinned at the breast
    const shawl = garment([[0.075, 0.25], [0.15, 0.2], [0.25, 0.08], [0.27, -0.06], [0.25, -0.22]].map(([r, y]) => [r * S.k, y * S.k]), cloth(P.shawl, 'knit', 1), { folds: 11, foldAmp: 0.01, sx: 1.12, sz: 0.85, open: 0.5, seed: P.seed + 3 });
    shawl.rotation.y = Math.PI; chest.add(shawl);
    j.shawl = shawl;
  }
  // scarf / muffler
  if (P.scarf) {
    const sc = new THREE.Mesh(new THREE.TorusGeometry(0.062 * S.k, 0.026 * S.k, 10, 24), cloth(P.scarf, 'knit', 1));
    sc.rotation.x = Math.PI / 2 + 0.15; sc.scale.set(1, 1.15, 1); sc.position.set(0, 0.255 * S.k, 0.01); chest.add(sc);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.07 * S.k, 0.28 * S.k, 0.02), cloth(P.scarf, 'knit', 1));
    tail.position.set(0.05 * S.k, 0.1 * S.k, 0.145 * S.k); tail.rotation.z = -0.1; chest.add(tail);
  }
  // arms
  const sleeveM = male ? coatM : cloth(P.dress, 'wool', 0.9);
  for (const s of ['l', 'r']) {
    const shBall = ball(0.07 * S.k, sleeveM, 1, 0.9, 0.9); j[s + 'Sh'].add(shBall);
    const ua = segment(0.062 * S.k, 0.052 * S.k, S.upper, sleeveM); j[s + 'Sh'].add(ua);
    const elB = ball(0.05 * S.k, sleeveM); j[s + 'El'].add(elB);
    const fa = segment(0.05 * S.k, 0.046 * S.k, S.fore * 0.95, sleeveM); j[s + 'El'].add(fa);
    const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.044 * S.k, 0.01 * S.k, 6, 16), sleeveM); cuff.rotation.x = Math.PI / 2; cuff.position.y = -S.fore * 0.93; j[s + 'El'].add(cuff);
    const h = hand(gloveM); h.scale.setScalar(S.k * (male ? 1 : 0.9)); h.position.y = -0.005; j[s + 'Wr'].add(h);
    if (s === 'r') h.scale.x *= -1;
    j[s + 'Hand'] = h;
  }
  // legs (men; women's legs are under the skirt)
  for (const s of ['l', 'r']) {
    if (male) {
      const th = segment(0.082 * S.k, 0.062 * S.k, S.thigh, trouserM); j[s + 'Hip'].add(th);
      const knB = ball(0.06 * S.k, trouserM); j[s + 'Kn'].add(knB);
      const sh = segment(0.06 * S.k, 0.052 * S.k, S.shin, trouserM); j[s + 'Kn'].add(sh);
    }
    const boot = new THREE.Group();
    const upper = segment(0.055 * S.k, 0.05 * S.k, 0.12 * S.k, bootM); upper.position.y = 0.1 * S.k; boot.add(upper);
    const foot = new THREE.Mesh(new THREE.CapsuleGeometry(0.045 * S.k, 0.16 * S.k, 4, 10), bootM);
    foot.rotation.x = Math.PI / 2; foot.scale.set(1, 1, 0.75); foot.position.set(0, -0.04 * S.k, 0.06 * S.k); foot.castShadow = true; boot.add(foot);
    j[s + 'An'].add(boot);
  }
  // headwear
  const hatM = cloth(P.hatColor, 'wool', 0.85, 1);
  if (male && P.hat === 'wideawake') {
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.083, 0.092, 0.09, 28), hatM); crown.position.y = 0.14 * S.k; crown.scale.z = 1.12;
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.165, 0.008, 36), hatM); brim.position.y = 0.1 * S.k; brim.scale.z = 1.08;
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.0925, 0.0925, 0.018, 28), new THREE.MeshStandardMaterial({ color: 0x0b0b0b, roughness: 0.5 })); band.position.y = 0.11 * S.k; band.scale.z = 1.12;
    const hat = new THREE.Group(); hat.add(crown, brim, band); hat.rotation.x = -0.06; hat.position.z = -0.006;
    shadows(hat); head.group.add(hat);
  } else if (male && P.hat === 'top') {
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.083, 0.17, 28), hatM); crown.position.y = 0.185 * S.k; crown.scale.z = 1.12;
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.008, 36), hatM); brim.position.y = 0.1 * S.k; brim.scale.z = 1.15;
    const hat = new THREE.Group(); hat.add(crown, brim); shadows(hat); head.group.add(hat);
  } else if (male && P.hat === 'cap') {
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.095, 28, 14, 0, Math.PI * 2, 0, Math.PI * 0.42), hatM); cap.position.set(0, 0.06, 0.01); cap.scale.set(1.05, 0.8, 1.15);
    const peak = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.006, 24, 1, false, -Math.PI / 2, Math.PI), hatM); peak.position.set(0, 0.075, 0.075); peak.rotation.x = 0.15;
    const hat = new THREE.Group(); hat.add(cap, peak); shadows(hat); head.group.add(hat);
  } else if (!male && P.cap) {
    // white linen cap tied under the chin, with a frilled edge
    const linen = cloth(0xd9d2c3, 'wool', 0.9);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.1, 28, 18, 0, Math.PI * 2, 0, Math.PI * 0.62), linen); cap.position.set(0, 0.035, -0.012); cap.rotation.x = -0.5; cap.scale.set(1.02, 1.05, 1.1);
    const frill = new THREE.Mesh(new THREE.TorusGeometry(0.088, 0.008, 6, 36, Math.PI * 1.1), linen); frill.position.set(0, 0.02, 0.03); frill.rotation.set(-0.35, 0, -Math.PI * 0.05 + Math.PI * -0.0); frill.rotation.z = Math.PI * -0.05 - Math.PI * 0.0;
    frill.rotation.x = -1.2;
    const hat = new THREE.Group(); hat.add(cap, frill); shadows(hat); head.group.add(hat);
  }
  // shawl drawn over the head (hood) for women outdoors
  if (!male && P.hood) {
    // open at the front (+z): phi = PI/2 points along +z in SphereGeometry
    const hood = new THREE.Mesh(new THREE.SphereGeometry(0.118, 32, 18, Math.PI * 0.86, Math.PI * 1.28, 0, Math.PI * 0.7), cloth(P.shawl, 'knit', 1));
    hood.material.side = THREE.DoubleSide;
    hood.position.set(0, 0.025, -0.018); hood.scale.set(1.08, 1.12, 1.15); shadows(hood); head.group.add(hood);
  }
  shadows(root);
  root.traverse((o) => { if (o.isMesh && o.material && o.material.alphaTest) o.castShadow = true; });

  const person = {
    root, j, head, S, P,
    setPose(pose) {
      for (const k in pose) {
        if (k === 'drop') { j.pelvis.position.y = S.pelvis - pose.drop; continue; }
        if (!j[k]) continue;
        const v = pose[k];
        j[k].rotation.set(v[0] || 0, v[1] || 0, v[2] || 0);
      }
      if (pose.lCurl != null) j.lHand.userData.curl(pose.lCurl);
      if (pose.rCurl != null) j.rHand.userData.curl(pose.rCurl);
    },
    // breathing and weight shift, called every frame
    idle(t, amount = 1, seed = 0) {
      const b = Math.sin(t * 1.5 + seed) * 0.012 * amount;
      j.chest.rotation.x += b; j.neck.rotation.x -= b * 0.8;
      j.lSh.rotation.z += b * 0.4; j.rSh.rotation.z -= b * 0.4;
      j.pelvis.rotation.z += Math.sin(t * 0.4 + seed) * 0.01 * amount;
      if (j.skirt) j.skirt.rotation.y = Math.sin(t * 0.8 + seed) * 0.02;
    },
  };
  person.setPose(STAND);
  return person;
}

export const STAND = {
  pelvis: [0, 0, 0], spine: [0.02, 0, 0], chest: [0.02, 0, 0], neck: [0.05, 0, 0], head: [-0.03, 0, 0],
  lSh: [0.05, 0, 0.12], rSh: [0.05, 0, -0.12], lEl: [-0.15, 0, 0], rEl: [-0.15, 0, 0], lWr: [0, 0, 0], rWr: [0, 0, 0],
  lHip: [0, 0, 0.02], rHip: [0, 0, -0.02], lKn: [0.03, 0, 0], rKn: [0.03, 0, 0], lAn: [-0.03, 0, 0], rAn: [-0.03, 0, 0],
  drop: 0, lCurl: 0.4, rCurl: 0.4,
};

export function lerpPose(a, b, t) {
  const o = {};
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const va = a[k] ?? STAND[k], vb = b[k] ?? STAND[k];
    if (Array.isArray(va)) o[k] = va.map((x, i) => lerp(x, vb[i], t));
    else o[k] = lerp(va ?? 0, vb ?? 0, t);
  }
  return o;
}
export const withPose = (over) => ({ ...STAND, ...over });

// simple walk cycle: phase in cycles
export function walkPose(phase, amp = 1) {
  const a = Math.sin(phase * Math.PI * 2), c = Math.cos(phase * Math.PI * 2);
  return withPose({
    lHip: [-a * 0.42 * amp, 0, 0.02], rHip: [a * 0.42 * amp, 0, -0.02],
    lKn: [Math.max(0, c) * 0.7 * amp + 0.05, 0, 0], rKn: [Math.max(0, -c) * 0.7 * amp + 0.05, 0, 0],
    lAn: [a * 0.2 * amp, 0, 0], rAn: [-a * 0.2 * amp, 0, 0],
    lSh: [a * 0.3 * amp, 0, 0.12], rSh: [-a * 0.3 * amp, 0, -0.12],
    lEl: [-0.3, 0, 0], rEl: [-0.3, 0, 0],
    pelvis: [0, a * 0.06 * amp, 0], chest: [0.04, -a * 0.08 * amp, 0],
    drop: Math.abs(c) * 0.02 * amp,
  });
}
