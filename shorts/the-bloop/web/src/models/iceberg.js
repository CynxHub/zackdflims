// A tabular Antarctic iceberg: a flat-topped slab of shelf ice, ~85-90% of it below the waterline.
// Built as a subdivided box, rounded, then eroded with noise (lumpy flanks, a wave-cut notch at the waterline,
// a keel that is narrower and rougher than the top). Melt scallops, firn layering and the blue glow of dense
// glacier ice are done in the shader. A crack can run down the front face and a slab can calve away: vertices
// on the slab side carry aSlab = 1 and hinge outward in the vertex shader; triangles that straddle the
// crack stretch across the opening and are shaded as the dark fracture.
import * as THREE from 'three';
import { uw } from '../lib/water.js';
import { NOISE } from '../lib/glsl.js';

// small 3D value noise for CPU-side displacement
function hash(x, y, z) {
  let h = (x * 374761393 + y * 668265263 + z * 1274126177) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
function vnoise(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const s = t => t * t * (3 - 2 * t);
  const u = s(xf), v = s(yf), w = s(zf);
  let r = 0;
  for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) for (let c = 0; c < 2; c++) {
    r += hash(xi + a, yi + b, zi + c) * (a ? u : 1 - u) * (b ? v : 1 - v) * (c ? w : 1 - w);
  }
  return r * 2 - 1;
}
function fbm(x, y, z, oct = 5) {
  let a = 0.5, s = 0;
  for (let i = 0; i < oct; i++) { s += a * vnoise(x, y, z); x = x * 2.03 + 7.1; y = y * 2.03 + 1.3; z = z * 2.03 + 3.7; a *= 0.5; }
  return s;
}

// crack path across the front face, in face coordinates: x as a function of y (shared by CPU and GPU)
export const CRACK = { x0: 30, yTop: 28, yBot: -175, slabT: 48 };
export function crackX(y) {
  return CRACK.x0 + 14 * Math.sin(y * 0.021 + 1.3) + 6 * vnoise(y * 0.06, 3.1, 0.7) + 2.2 * vnoise(y * 0.25, 8.3, 1.9);
}

export function makeIceberg({ W = 620, H = 270, D = 420, top = 30 } = {}) {
  const g = new THREE.BoxGeometry(W, H, D, 180, 90, 130);
  const pos = g.attributes.position;
  const R = 26;
  const hw = W / 2, hh = H / 2, hd = D / 2;
  const slab = new Float32Array(pos.count);
  const face = new Float32Array(pos.count * 2);
  const p = new THREE.Vector3(), q = new THREE.Vector3(), n = new THREE.Vector3();
  const zf = hd;   // front face (toward +z)
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    // shift so the top sits at `top`
    p.y += top - hh;
    // narrower, rounder keel: pull the lower part inward
    const depthK = Math.max(0, -(p.y - top) / H);           // 0 at top .. 1 at bottom
    const pinch = 1 - 0.16 * depthK ** 1.6;
    // rounded box
    q.set(THREE.MathUtils.clamp(p.x, -(hw - R), hw - R), THREE.MathUtils.clamp(p.y, top - H + R, top - R), THREE.MathUtils.clamp(p.z, -(hd - R), hd - R));
    n.subVectors(p, q);
    const nl = n.length() || 1; n.divideScalar(nl);
    const rr = R * (1 + 0.6 * depthK);
    p.copy(q).addScaledVector(n, Math.min(nl, rr));
    p.x *= pinch; p.z *= pinch;
    // erosion: big lumps, medium knobs, smoother above the waterline
    const big = fbm(p.x / 140, p.y / 110, p.z / 140, 3);
    const mid = fbm(p.x / 34 + 5, p.y / 26, p.z / 34, 4);
    let disp = big * 26 * (0.4 + depthK) + mid * 6.5 * (0.5 + depthK);
    // wave-cut notch just below the waterline
    disp -= 7 * Math.exp(-(((p.y + 3) / 5) ** 2));
    // the top stays flat-ish
    if (n.y > 0.7) disp *= 0.15;
    p.addScaledVector(n, disp);
    pos.setXYZ(i, p.x, p.y, p.z);
    // slab membership: front part, right of the crack, from the top down to the hinge
    const isSlab = p.z > zf - CRACK.slabT - 20 && p.x > crackX(p.y) && p.y > CRACK.yBot - 10 ? 1 : 0;
    slab[i] = isSlab;
    face[i * 2] = p.x; face[i * 2 + 1] = p.y;
  }
  g.computeVertexNormals();
  g.setAttribute('aSlab', new THREE.BufferAttribute(slab, 1));
  g.setAttribute('aFace', new THREE.BufferAttribute(face, 2));

  const iceU = {
    uCrack: { value: 0 },        // 0..1 crack propagation (top -> bottom)
    uOpen: { value: 0 },         // slab tilt, radians
    uDrop: { value: 0 },         // slab sinking, m
    uPivot: { value: new THREE.Vector3(0, CRACK.yBot, zf - CRACK.slabT) },
    uGlow: { value: 1 },
    uCrackY: { value: new THREE.Vector2(CRACK.yTop, CRACK.yBot) },
    uCrackX: { value: CRACK.x0 },
  };
  const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color('#d9eef5'), roughness: 0.62, metalness: 0, envMapIntensity: 0.6 });
  uw(mat, {
    extra: {
      key: 'ice',
      uniforms: iceU,
      vertexHead: /* glsl */`attribute float aSlab; attribute vec2 aFace; varying float vSlab; varying vec2 vFace; varying vec3 vObj;
        uniform float uOpen, uDrop; uniform vec3 uPivot;
        vec3 slabMove(vec3 p){
          vec3 d = p - uPivot; float c = cos(uOpen), s = sin(uOpen);
          d = vec3(d.x, d.y * c - d.z * s, d.y * s + d.z * c);
          return uPivot + d + vec3(0.0, -uDrop, uDrop * 0.25);
        }`,
      vertexBegin: `vSlab = aSlab; vFace = aFace; vObj = position; if (aSlab > 0.5) transformed = slabMove(transformed);`,
      vertexNormal: `if (aSlab > 0.5) { float c = cos(uOpen), s = sin(uOpen); objectNormal = vec3(objectNormal.x, objectNormal.y * c - objectNormal.z * s, objectNormal.y * s + objectNormal.z * c); }`,
      fragmentHead: NOISE + /* glsl */`
        varying float vSlab; varying vec2 vFace; varying vec3 vObj;
        uniform float uCrack, uOpen, uGlow, uCrackX; uniform vec2 uCrackY;
        float vn1(float y, float s){ return snoise(vec3(y * s, 3.1, 0.7)); }
        float crackXg(float y){ return uCrackX + 14.0 * sin(y * 0.021 + 1.3) + 6.0 * vn1(y, 0.06) + 2.2 * snoise(vec3(y * 0.25, 8.3, 1.9)); }
        float scallop(vec3 p){
          vec2 w = worley(p * 0.3);
          vec2 w2 = worley(p * 1.1 + 4.0);
          return -(w.x * w.x) * 2.2 - w2.x * w2.x * 0.35;
        }
        float crackMask(){
          // distance to the (revealed part of the) crack on the front face
          float yRev = mix(uCrackY.x, uCrackY.y, uCrack);
          float cx = crackXg(vFace.y);
          float d = abs(vFace.x - cx);
          float on = step(yRev, vFace.y) * step(vFace.y, uCrackY.x + 2.0) * step(${(420 / 2 - 90).toFixed(1)}, vObj.z);
          // a few short side branches
          float br = abs(vFace.x - cx - 9.0 * fract(sin(floor(vFace.y / 23.0) * 17.3) * 431.0) * sign(sin(floor(vFace.y / 23.0) * 5.1)) * smoothstep(0.0, 23.0, mod(vFace.y, 23.0)));
          float bm = smoothstep(1.2, 0.2, br) * step(0.55, fract(sin(floor(vFace.y / 23.0) * 9.7) * 233.0)) * 0.6;
          return on * max(smoothstep(1.4, 0.15, d), bm);
        }`,
      fragmentNormal: /* glsl */`{
          float h = (scallop(vObj) * 0.6 + snoise(vObj * vec3(0.04, 0.9, 0.04)) * 0.2) * smoothstep(320.0, 60.0, length(vViewPosition));
          vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition);
          float dhx = dFdx(h), dhy = dFdy(h);
          vec3 r1 = cross(dpy, normal), r2 = cross(normal, dpx);
          float det = dot(dpx, r1);
          vec3 grad = sign(det) * (dhx * r1 + dhy * r2);
          normal = normalize(abs(det) * normal - grad);
        }`,
      fragmentMap: /* glsl */`
          // firn layering, older bluer ice toward the keel, a few dirty bands of marine sediment
          float yy = vObj.y;
          float band = 0.5 + 0.5 * snoise(vec3(yy * 0.12, vObj.x * 0.004, vObj.z * 0.004));
          float dk = clamp(-yy / 240.0, 0.0, 1.0);
          vec3 iceCol = mix(vec3(0.86, 0.94, 0.97), vec3(0.42, 0.72, 0.86), dk * 0.85);
          iceCol *= 0.9 + 0.12 * band;
          iceCol = mix(iceCol, vec3(0.45, 0.5, 0.48), smoothstep(0.82, 0.95, snoise(vec3(yy * 0.05, 1.0, vObj.x * 0.002))) * 0.35 * dk);
          diffuseColor.rgb *= iceCol;`,
      fragmentEmissive: /* glsl */`{
          // light that has travelled through the ice: dense glacier ice glows blue-turquoise
          float dk = clamp(-vObj.y / 240.0, 0.0, 1.0);
          vec3 vdir = normalize(vViewPosition);
          float facing = clamp(dot(normal, vdir), 0.0, 1.0);
          totalEmissiveRadiance += vec3(0.02, 0.24, 0.34) * (0.35 + 0.65 * (1.0 - facing)) * exp(-dk * 2.6) * 0.32 * uGlow;
          // the fracture
          float cm = crackMask();
          float gap = smoothstep(0.02, 0.2, vSlab) * smoothstep(0.98, 0.8, vSlab) * step(0.001, uOpen);
          diffuseColor.rgb *= 1.0 - 0.92 * max(cm * smoothstep(0.0, 0.4, uCrack), gap);
          totalEmissiveRadiance += vec3(0.45, 0.8, 1.0) * cm * (1.0 - gap) * 0.25 * uGlow;
        }`,
    },
  });
  mat.side = THREE.FrontSide;
  const mesh = new THREE.Mesh(g, mat);
  mesh.userData.u = iceU;
  mesh.userData.front = zf;
  return mesh;
}

// irregular ice fragments (instanced), for the fracture
export function iceShards(count, spawn, seed = 3) {
  const geo = new THREE.IcosahedronGeometry(1, 0);
  const pp = geo.attributes.position;
  for (let i = 0; i < pp.count; i++) {
    const x = pp.getX(i), y = pp.getY(i), z = pp.getZ(i);
    const k = 0.6 + 0.8 * hash(Math.round(x * 10) + seed, Math.round(y * 10), Math.round(z * 10));
    pp.setXYZ(i, x * k * 1.4, y * k * 0.7, z * k);
  }
  geo.computeVertexNormals();
  const mat = uw(new THREE.MeshStandardMaterial({ color: '#cfe9f4', roughness: 0.35, emissive: '#0b3a4a', emissiveIntensity: 0.6, flatShading: true }), { extra: { key: 'shard' } });
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  const data = [];
  for (let i = 0; i < count; i++) data.push(spawn(i));
  const m4 = new THREE.Matrix4(), qq = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), pv = new THREE.Vector3();
  mesh.userData.update = (t) => {
    for (let i = 0; i < count; i++) {
      const d = data[i];
      const a = Math.max(0, t - d.t0);
      const vis = t >= d.t0 ? 1 : 0;
      const drag = 1.6;
      const f = (1 - Math.exp(-drag * a)) / drag;
      pv.set(d.p[0] + d.v[0] * f, d.p[1] + d.v[1] * f - d.sink * a * a * 0.5, d.p[2] + d.v[2] * f);
      e.set(d.r[0] + d.w[0] * a, d.r[1] + d.w[1] * a, d.r[2] + d.w[2] * a);
      qq.setFromEuler(e);
      s.setScalar(d.size * vis + 1e-4);
      m4.compose(pv, qq, s);
      mesh.setMatrixAt(i, m4);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };
  mesh.frustumCulled = false;
  return mesh;
}
