// Animals for the "natural explanations": a European badger (Richard Owen's suggestion in 1855)
// and a wood mouse (hopping rodents, Thomas Fox, 1855). Fur is shell-rendered: stacked, alpha-cut
// copies of the body that make a soft pelt.
import * as THREE from 'three';
import { vnoise, smooth, clamp, lerp, shadows, rng } from './util.js';
import { noiseTexture } from './textures.js';

function furTexture() {
  const S = 256, d = new Uint8Array(S * S * 4);
  for (let i = 0; i < S * S; i++) {
    const x = i % S, y = (i / S) | 0;
    const v = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
    const h = v - Math.floor(v);
    const strand = vnoise(x * 0.9, y * 0.25) * 0.4 + h * 0.6;
    d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = strand * 255; d[i * 4 + 3] = 255; // alphaMap reads green
  }
  const t = new THREE.DataTexture(d, S, S, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true;
  t.magFilter = THREE.NearestFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
  return t;
}
let FUR = null;

// geometry from a body function: (u around, v along) -> radius; returns a lathe-like tube with vertex colours
function bodyGeometry(len, radiusFn, colorFn, segU = 40, segV = 60) {
  const g = new THREE.CylinderGeometry(1, 1, 1, segU, segV, false);
  g.rotateX(Math.PI / 2); // along z
  const p = g.attributes.position;
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const v = z + 0.5;               // 0 tail .. 1 nose
    const a = Math.atan2(y, x);       // around
    const [rx, ry, oy] = radiusFn(v, a);
    const nx = Math.cos(a), ny = Math.sin(a);
    p.setXYZ(i, nx * rx, ny * ry + oy, (v - 0.5) * len);
    const c = colorFn(v, a);
    col.set(c, i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

function furShells(geo, { layers = 10, length = 0.02, repeat = 8, base = 0.35 } = {}) {
  FUR ||= furTexture();
  const group = new THREE.Group();
  const skin = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, color: new THREE.Color(base, base, base) }));
  skin.castShadow = true; skin.receiveShadow = true; group.add(skin);
  const nrm = geo.attributes.normal, pos = geo.attributes.position;
  for (let k = 1; k <= layers; k++) {
    const f = k / layers;
    const g2 = geo.clone();
    const p2 = g2.attributes.position;
    for (let i = 0; i < p2.count; i++) {
      p2.setXYZ(i, pos.getX(i) + nrm.getX(i) * length * f, pos.getY(i) + nrm.getY(i) * length * f - length * f * f * 0.3, pos.getZ(i) + nrm.getZ(i) * length * f);
    }
    const shade = lerp(0.45, 1.05, f);
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, alphaMap: FUR, alphaTest: lerp(0.15, 0.85, f), color: new THREE.Color(shade, shade, shade), side: THREE.DoubleSide });
    m.alphaMap = FUR.clone(); m.alphaMap.repeat.set(repeat, repeat * 2); m.alphaMap.needsUpdate = true;
    const mesh = new THREE.Mesh(g2, m);
    mesh.castShadow = k < 3; mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

const leg = (r, len, mat) => { const g = new THREE.CapsuleGeometry(r, len, 4, 10); g.translate(0, -len / 2, 0); const m = new THREE.Mesh(g, mat); m.castShadow = true; return m; };

// Guard hairs: thin tapered blades scattered over a surface (seeded, so every render process
// grows the same pelt). Each blade leans back along the body and droops a little.
function strands(geo, { count, len, width, seed = 7, back = [0, 0, -1], lean = 0.65, droop = 0.25, tint = (c, r) => c }) {
  const R = rng(seed);
  const pos = geo.attributes.position, nrm = geo.attributes.normal, col = geo.attributes.color, idx = geo.index;
  const tris = idx ? idx.count / 3 : pos.count / 3;
  const vi = (k) => (idx ? idx.getX(k) : k);
  const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), area = new Float32Array(tris);
  let total = 0;
  for (let t = 0; t < tris; t++) {
    A.fromBufferAttribute(pos, vi(t * 3)); B.fromBufferAttribute(pos, vi(t * 3 + 1)); C.fromBufferAttribute(pos, vi(t * 3 + 2));
    total += B.clone().sub(A).cross(C.clone().sub(A)).length() * 0.5; area[t] = total;
  }
  // blade: tapered, bent in two segments, lying in the local x-y plane
  const blade = new THREE.BufferGeometry();
  blade.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, -0.3, 0.55, 0.0, 0.3, 0.55, 0.0, 0, 1, 0], 3));
  blade.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
  blade.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4]);
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.85, side: THREE.DoubleSide });
  const im = new THREE.InstancedMesh(blade, mat, count);
  const m = new THREE.Matrix4(), P = new THREE.Vector3(), N = new THREE.Vector3(), D = new THREE.Vector3(), X = new THREE.Vector3();
  const BK = new THREE.Vector3(...back), DN = new THREE.Vector3(0, -1, 0), c = new THREE.Color();
  const n0 = new THREE.Vector3(), n1 = new THREE.Vector3(), n2 = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    const r = R() * total; let lo = 0, hi = tris - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (area[mid] < r) lo = mid + 1; else hi = mid; }
    let u = R(), v = R(); if (u + v > 1) { u = 1 - u; v = 1 - v; } const w0 = 1 - u - v;
    const i0 = vi(lo * 3), i1 = vi(lo * 3 + 1), i2 = vi(lo * 3 + 2);
    A.fromBufferAttribute(pos, i0); B.fromBufferAttribute(pos, i1); C.fromBufferAttribute(pos, i2);
    P.set(0, 0, 0).addScaledVector(A, w0).addScaledVector(B, u).addScaledVector(C, v);
    n0.fromBufferAttribute(nrm, i0); n1.fromBufferAttribute(nrm, i1); n2.fromBufferAttribute(nrm, i2);
    N.set(0, 0, 0).addScaledVector(n0, w0).addScaledVector(n1, u).addScaledVector(n2, v).normalize();
    const l = len * (0.6 + R() * 0.7);
    D.copy(N).multiplyScalar(1 - lean).addScaledVector(BK, lean).addScaledVector(DN, droop)
      .add(X.set(R() - 0.5, R() - 0.5, R() - 0.5).multiplyScalar(0.5)).normalize();
    X.crossVectors(D, N); if (X.lengthSq() < 1e-6) X.set(1, 0, 0); X.normalize();
    m.makeBasis(X.multiplyScalar(width * (0.7 + R() * 0.6)), D.multiplyScalar(l), N);
    m.setPosition(P);
    im.setMatrixAt(i, m);
    if (!col) c.setRGB(1, 1, 1); else c.setRGB(col.getX(i0) * w0 + col.getX(i1) * u + col.getX(i2) * v, col.getY(i0) * w0 + col.getY(i1) * u + col.getY(i2) * v, col.getZ(i0) * w0 + col.getZ(i1) * u + col.getZ(i2) * v);
    im.setColorAt(i, tint(c, R));
  }
  im.instanceMatrix.needsUpdate = true; im.instanceColor.needsUpdate = true;
  im.castShadow = true; im.receiveShadow = true; im.frustumCulled = false;
  return im;
}

const skinMesh = (geo, base = 1, rough = 0.95) => {
  const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: rough, color: new THREE.Color(base, base, base) }));
  m.castShadow = true; m.receiveShadow = true; return m;
};

export function makeBadger() {
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body);
  body.position.y = 0.15;
  // body: low and broad, widest over the hips, tapering forward into a thick neck
  const BODY_LEN = 0.66;
  const geo = bodyGeometry(BODY_LEN, (v, a) => {
    const s = Math.sin(clamp(v) * Math.PI);
    const hips = 1 + 0.16 * Math.exp(-(((v - 0.28) / 0.22) ** 2));
    const neck = v > 0.62 ? lerp(1, 0.62, smooth((v - 0.62) / 0.38)) : 1;
    const flat = Math.sin(a) > 0 ? 0.88 : 1;           // flatter back than belly
    const rx = 0.028 + 0.112 * Math.pow(s, 0.5) * hips * neck;
    const ry = (0.024 + 0.08 * Math.pow(s, 0.55) * hips * (v > 0.62 ? lerp(1, 0.75, (v - 0.62) / 0.38) : 1)) * flat;
    return [rx, ry, v > 0.6 ? -(v - 0.6) * 0.05 : 0];
  }, (v, a) => {
    const under = smooth((-Math.sin(a) - 0.05) / 0.45);
    const g = 0.42 + vnoise(v * 30, a * 5) * 0.12;
    const c = lerp(g, 0.05, under);
    return [c, c * 0.97, c * 0.93];
  }, 48, 64);
  body.add(skinMesh(geo, 0.55));
  body.add(strands(geo, {
    count: 24000, len: 0.03, width: 0.003, seed: 11, lean: 0.86, droop: 0.22,
    // grizzled: pale tips on dark-banded guard hairs over the back, black below
    tint: (c, R) => { const k = c.r > 0.2 ? (R() < 0.5 ? 1.45 : 0.6) : 0.8; return c.multiplyScalar(k * (0.85 + R() * 0.3)); },
  }));
  // head: a long wedge. White, with a black stripe from the nose over each eye to the ear
  const head = new THREE.Group(); head.position.set(0, -0.03, BODY_LEN / 2 - 0.05); body.add(head);
  const HL = 0.21;
  const hgeo = bodyGeometry(HL, (v, a) => {
    const t = Math.pow(v, 0.85);
    const rx = lerp(0.068, 0.017, t), ry = lerp(0.058, 0.015, t) * (Math.sin(a) > 0 ? 0.9 : 1);
    const round = v < 0.12 ? Math.sqrt(clamp(v / 0.12)) * 0.25 + 0.75 : 1;   // round off the back of the skull
    return [rx * round, ry * round, -v * 0.028];
  }, (v, a) => {
    const fromTop = Math.acos(clamp(Math.sin(a), -1, 1));               // 0 top .. pi underneath
    const centre = lerp(0.95, 1.08, v), half = lerp(0.36, 0.2, v);     // stripe narrows towards the nose
    const stripe = smooth((half - Math.abs(fromTop - centre)) / 0.08);
    const chin = smooth((fromTop - 2.15) / 0.25);
    const c = Math.max(lerp(0.92, 0.05, stripe), 0) * (1 - chin * 0.85);
    const nose = smooth((v - 0.9) / 0.08);
    const k = lerp(c, 0.12, nose);
    return [k, k, k * 0.96];
  }, 40, 28);
  hgeo.translate(0, 0, HL / 2);
  head.add(skinMesh(hgeo, 0.9, 0.9));
  head.add(strands(hgeo, { count: 4500, len: 0.014, width: 0.0022, seed: 23, lean: 0.8, droop: 0.05, tint: (c, R) => c.multiplyScalar(0.9 + R() * 0.2) }));
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.019, 14, 10), new THREE.MeshPhysicalMaterial({ color: 0x0b0a0a, roughness: 0.35, clearcoat: 0.6 }));
  nose.scale.set(1.15, 0.8, 0.8); nose.position.set(0, -0.026, HL - 0.004); head.add(nose);
  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.0075, 10, 8), new THREE.MeshPhysicalMaterial({ color: 0x030303, roughness: 0.08, clearcoat: 1 }));
    eye.position.set(s * 0.036, 0.004, 0.105); head.add(eye);
    const ear = new THREE.Group(); ear.position.set(s * 0.058, 0.026, 0.012); ear.rotation.set(-0.2, s * 1.0, s * -0.6); head.add(ear);
    const rim = new THREE.Mesh(new THREE.SphereGeometry(0.016, 12, 8), new THREE.MeshStandardMaterial({ color: 0xb8b4aa, roughness: 0.95 }));
    rim.scale.set(1, 0.75, 0.32); ear.add(rim);
    const inner = new THREE.Mesh(new THREE.SphereGeometry(0.012, 12, 8), new THREE.MeshStandardMaterial({ color: 0x2a2826, roughness: 0.95 }));
    inner.scale.set(1, 0.72, 0.3); inner.position.set(0, -0.002, 0.004); ear.add(inner);
  }
  // legs: short, thick and black; long claws on the forefeet
  const legM = new THREE.MeshStandardMaterial({ color: 0x0b0b0b, roughness: 0.9 });
  const clawM = new THREE.MeshStandardMaterial({ color: 0x8c8474, roughness: 0.5 });
  const legs = {};
  for (const [name, x, z, front] of [['fl', 0.085, 0.2, 1], ['fr', -0.085, 0.2, 1], ['bl', 0.095, -0.2, 0], ['br', -0.095, -0.2, 0]]) {
    const hip = new THREE.Group(); hip.position.set(x, -0.03, z); body.add(hip);
    const lg = new THREE.CapsuleGeometry(0.036, 0.08, 4, 12); lg.translate(0, -0.04, 0);
    const lm = new THREE.Mesh(lg, legM); lm.castShadow = true; hip.add(lm);
    hip.add(strands(lg, { count: 900, len: 0.016, width: 0.003, seed: 40 + x * 100 + z * 10, lean: 0.2, droop: 0.6, back: [0, -1, -0.3], tint: (c) => c.setRGB(0.05, 0.05, 0.05) }));
    const paw = new THREE.Mesh(new THREE.SphereGeometry(0.036, 12, 8), legM); paw.scale.set(1.05, 0.5, 1.45); paw.position.set(0, -0.118, 0.02); hip.add(paw);
    if (front) for (let k = -2; k <= 2; k++) {
      const claw = new THREE.Mesh(new THREE.ConeGeometry(0.0045, 0.03, 6), clawM);
      claw.rotation.x = Math.PI / 2 + 0.5; claw.position.set(k * 0.011, -0.126, 0.068); hip.add(claw);
    }
    legs[name] = hip;
  }
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.032, 0.11, 10), new THREE.MeshStandardMaterial({ color: 0x77736d, roughness: 1 }));
  tail.rotation.x = -Math.PI / 2 - 0.45; tail.position.set(0, 0.035, -BODY_LEN / 2 - 0.02); body.add(tail);
  shadows(root, true, true);
  return {
    root,
    // walking: phase in cycles
    walk(phase, t) {
      const s = (o) => Math.sin((phase + o) * Math.PI * 2);
      legs.fl.rotation.x = s(0) * 0.5; legs.br.rotation.x = s(0) * 0.5;
      legs.fr.rotation.x = s(0.5) * 0.5; legs.bl.rotation.x = s(0.5) * 0.5;
      body.position.y = 0.15 + Math.abs(s(0)) * 0.01;
      body.rotation.z = s(0) * 0.04;
      head.rotation.y = Math.sin(t * 1.3) * 0.15; head.rotation.x = 0.12 + Math.sin(t * 2.1) * 0.08; // nose down, sniffing
    },
  };
}

export function makeMouse() {
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body); body.position.y = 0.03;
  const geo = bodyGeometry(0.095, (v, a) => {
    const s = Math.sin(clamp(v) * Math.PI);
    return [0.006 + 0.026 * Math.pow(s, 0.6) * (v > 0.7 ? lerp(1, 0.4, (v - 0.7) / 0.3) : 1), 0.006 + 0.024 * Math.pow(s, 0.6), 0];
  }, (v, a) => {
    const belly = smooth((-Math.sin(a) - 0.1) / 0.4);
    return [lerp(0.42, 0.85, belly), lerp(0.3, 0.82, belly), lerp(0.2, 0.75, belly)];
  });
  body.add(furShells(geo, { layers: 7, length: 0.004, repeat: 14 }));
  for (const s of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.009, 12, 8), new THREE.MeshStandardMaterial({ color: 0x9a7a66, roughness: 0.7 })); ear.scale.set(1, 1.1, 0.35); ear.position.set(s * 0.013, 0.022, 0.025); body.add(ear);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.0045, 10, 8), new THREE.MeshPhysicalMaterial({ color: 0x020202, roughness: 0.05, clearcoat: 1 })); eye.position.set(s * 0.012, 0.01, 0.038); body.add(eye);
  }
  const tailG = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, -0.045), new THREE.Vector3(0, -0.01, -0.08), new THREE.Vector3(0.01, -0.02, -0.12), new THREE.Vector3(0.02, -0.025, -0.14)]), 20, 0.0018, 6);
  body.add(new THREE.Mesh(tailG, new THREE.MeshStandardMaterial({ color: 0x6e5444, roughness: 0.8 })));
  const feet = [];
  for (const [x, z, big] of [[0.012, 0.03, 0], [-0.012, 0.03, 0], [0.015, -0.03, 1], [-0.015, -0.03, 1]]) {
    const f = new THREE.Mesh(new THREE.SphereGeometry(big ? 0.007 : 0.005, 8, 6), new THREE.MeshStandardMaterial({ color: 0xb09080 })); f.scale.set(1, 0.5, big ? 2.2 : 1.4); f.position.set(x, -0.02, z); body.add(f); feet.push(f);
  }
  shadows(root, true, true);
  return {
    root,
    // hop: progress 0..1 within one hop
    hop(k) {
      const h = Math.sin(clamp(k) * Math.PI);
      body.position.y = 0.03 + h * 0.06;
      body.rotation.x = -Math.cos(clamp(k) * Math.PI) * 0.4;
    },
  };
}

// iron hoof-shaped stamp on a handle (for the hoax theory)
export function hoofStamp() {
  const g = new THREE.Group();
  const iron = new THREE.MeshStandardMaterial({ color: 0x2a2a2c, roughness: 0.5, metalness: 0.8 });
  const shoe = new THREE.Mesh(new THREE.TorusGeometry(0.04, 0.009, 8, 20, Math.PI * 1.6), iron);
  shoe.rotation.x = Math.PI / 2; shoe.rotation.z = Math.PI * 0.7; g.add(shoe);
  const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.01, 20), iron); plate.position.y = 0.01; g.add(plate);
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.016, 1.0, 10), new THREE.MeshStandardMaterial({ color: 0x3a2a1c, roughness: 0.8 }));
  handle.position.y = 0.5; g.add(handle);
  shadows(g);
  return g;
}
