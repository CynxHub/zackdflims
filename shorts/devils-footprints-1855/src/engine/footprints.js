// The hoof-shaped prints. Reports in February 1855 described them as roughly 4 inches long,
// shaped like a small hoof or donkey's shoe, set in a single line about 8 inches apart.
// Each print is a small patch of real displaced geometry that sits flush with the snow surface,
// so moonlight and lanterns cast true shadows into it.
import * as THREE from 'three';
import { mats } from './materials.js';
import { hash2, vnoise, clamp, smooth, lerp } from './util.js';

const INCH = 0.0254;
export const PRINT_LEN = 4 * INCH;        // ~10 cm
export const PRINT_WID = 2.75 * INCH;     // ~7 cm
export const STRIDE = 8.5 * INCH;         // ~21.6 cm

// depth of the hoof depression at local (x across, z along; z>0 = toe) in metres (positive = down)
function hoofDepth(x, z, seed = 0) {
  const a = PRINT_WID / 2, b = PRINT_LEN / 2;
  // toe (z>0) is rounder and broader, the heel narrower
  const ez = (z - 0.003) / b;
  const ex = x / (a * (ez > 0 ? 1.0 : 0.88 + 0.12 * (1 + ez)));
  const r = Math.hypot(ex, ez);
  const wall = smooth((1.0 - r) / 0.16);                    // steep snow walls
  const shoe = Math.exp(-(((r - 0.8) / 0.13) ** 2)) * 0.35;  // deeper band just inside the rim
  // cleft at the heel: a V notch
  const notch = smooth(((-ez - 0.35) * 0.55 - Math.abs(ex)) / 0.06);
  const n = vnoise(x * 700 + seed * 13, z * 700 + seed * 7) * 0.3 + vnoise(x * 2200 + seed, z * 2200) * 0.15;
  const d = clamp(wall * (0.72 + shoe + n * 0.25) * (1 - notch));
  const depth = 0.032 * d;
  const rim = Math.exp(-(((r - 1.12) / 0.14) ** 2)) * 0.0025 * (0.6 + n);
  return depth - rim * smooth((1.8 - r) / 0.5);
}

const geoCache = new Map();
export function printGeometry(res = 48, seed = 0, size = 0.26) {
  const key = res + ':' + seed + ':' + size;
  if (geoCache.has(key)) return geoCache.get(key);
  const g = new THREE.PlaneGeometry(size, size * 1.15, res, Math.round(res * 1.15));
  g.rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = -p.getZ(i);
    const edge = smooth(Math.min(size / 2 - Math.abs(x), size * 0.575 - Math.abs(z)) / 0.03);
    const d = hoofDepth(x, z, seed) * edge;
    p.setY(i, -d);
    // baked cavity darkening (snow in a deep print is shaded blue-grey)
    // light is scattered out of the walls of a snow hollow, so the floor reads cold blue-grey
    const k = smooth(clamp(d / 0.026));
    col[i * 3] = lerp(1, 0.34, k); col[i * 3 + 1] = lerp(1, 0.44, k); col[i * 3 + 2] = lerp(1, 0.64, k);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  geoCache.set(key, g);
  return g;
}

let printMat = null;
// The prints are dents below a ground mesh that is flat at their location, so the ground would hide
// them. Each print fragment therefore writes the depth of the snow surface plane it belongs to
// (pulled very slightly toward the camera): the dent shows through the ground, while anything really
// in front of it still hides it.
export function printMaterial() {
  if (printMat) return printMat;
  const base = mats.snowGround();
  printMat = base.clone();
  printMat.vertexColors = true;
  printMat.onBeforeCompile = (sh, r) => {
    base.onBeforeCompile(sh, r);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPlP; varying vec3 vPlN;')
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        mat4 plM = modelMatrix;
        #ifdef USE_INSTANCING
          plM = modelMatrix * instanceMatrix;
        #endif
        vPlP = (plM * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        vPlN = normalize(mat3(plM) * vec3(0.0, 1.0, 0.0));`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPlP; varying vec3 vPlN; uniform mat4 projectionMatrix;')
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>
        {
          vec3 rd = normalize(vSnW - cameraPosition);
          float den = dot(rd, vPlN);
          float tp = dot(vPlP - cameraPosition, vPlN) / (abs(den) < 1e-4 ? -1e-4 : den);
          vec3 hit = cameraPosition + rd * (tp * 0.996 - 0.004);
          vec4 clip = projectionMatrix * viewMatrix * vec4(hit, 1.0);
          float dPl = clamp(clip.z / clip.w * 0.5 + 0.5, 0.0, 1.0);
          gl_FragDepth = min(gl_FragCoord.z, dPl);
        }`);
  };
  printMat.customProgramCacheKey = () => base.customProgramCacheKey() + 'print';
  return printMat;
}

// A trail: points along a polyline [[x,y,z],...]; prints every STRIDE, single file, with tiny
// irregularities. Returns an InstancedMesh. `surface(x,z)` gives the snow height (default from path y).
export function makeTrail(path, { res = 28, seed = 1, jitter = 0.012, yaw = 0, count = null, startOffset = 0, surfaceNormal = null } = {}) {
  const pts = path.map((p) => new THREE.Vector3(...p));
  const segs = [];
  let total = 0;
  for (let i = 0; i < pts.length - 1; i++) { const L = pts[i].distanceTo(pts[i + 1]); segs.push(L); total += L; }
  const n = count ?? Math.floor((total - startOffset) / STRIDE) + 1;
  const geo = printGeometry(res, seed);
  const mesh = new THREE.InstancedMesh(geo, printMaterial(), n);
  mesh.receiveShadow = true; mesh.castShadow = false;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1);
  const up = new THREE.Vector3(0, 1, 0);
  const placed = [];
  for (let k = 0; k < n; k++) {
    let d = startOffset + k * STRIDE, i = 0;
    while (i < segs.length - 1 && d > segs[i]) { d -= segs[i]; i++; }
    const a = pts[i], b = pts[i + 1];
    const t = clamp(d / segs[i]);
    const pos = a.clone().lerp(b, t);
    const dir = b.clone().sub(a).normalize();
    const side = (hash2(k, seed) - 0.5) * 2 * jitter;
    const perp = new THREE.Vector3(-dir.z, 0, dir.x).normalize();
    pos.addScaledVector(perp, side);
    const heading = Math.atan2(dir.x, dir.z) + (hash2(k + 9, seed) - 0.5) * 0.12 + yaw;
    q.setFromAxisAngle(up, heading);
    if (surfaceNormal) {
      const nq = new THREE.Quaternion().setFromUnitVectors(up, surfaceNormal);
      q.premultiply(nq);
    }
    m.compose(pos, q, s);
    mesh.setMatrixAt(k, m);
    placed.push({ pos: pos.clone(), heading });
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.userData.prints = placed;
  mesh.frustumCulled = false;
  return mesh;
}

// the single hero print for close-ups (dense mesh, crumbs of snow around it)
export function heroPrint(seed = 3) {
  const g = new THREE.Group();
  const geo = printGeometry(220, seed, 0.3);
  const mesh = new THREE.Mesh(geo, printMaterial());
  mesh.receiveShadow = true; mesh.castShadow = true;
  g.add(mesh);
  return g;
}

// ordinary animal tracks for the "natural explanations" scene (paired hops, small pads)
export function padPrint(scale = 0.03, seed = 0) {
  const key = 'pad' + scale + seed;
  if (geoCache.has(key)) return geoCache.get(key);
  const size = scale * 3, res = 40;
  const g = new THREE.PlaneGeometry(size, size, res, res);
  g.rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) / scale, z = -p.getZ(i) / scale;
    let d = Math.exp(-(x * x + (z + 0.1) ** 2) / 0.12) * 1.0;
    for (let k = 0; k < 4; k++) { const ax = (k - 1.5) * 0.42, az = 0.62 - Math.abs(k - 1.5) * 0.12; d = Math.max(d, Math.exp(-((x - ax) ** 2 + (z - az) ** 2) / 0.02)); }
    const edge = smooth(Math.min(size / 2 - Math.abs(p.getX(i)), size / 2 - Math.abs(p.getZ(i))) / (size * 0.15));
    const depth = d * scale * 0.5 * edge;
    p.setY(i, -depth);
    const ao = 1 - clamp(d) * 0.3;
    col[i * 3] = col[i * 3 + 1] = ao * 0.98; col[i * 3 + 2] = ao;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  geoCache.set(key, g);
  return g;
}
