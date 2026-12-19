// Runtime side of the characters: loads assets/characters/<id>.{json,bin} (made by tools/build_characters.mjs)
// into a skinned mesh with eyes, optional glasses, face morphs (jaw, brows, smile) and a pose API.
import * as THREE from 'three';

const TYPES = { skin: 0, hair: 1, knit: 2, woven: 3, cord: 4, tweed: 5, serge: 6, brushed: 7, leather: 8, metal: 9, felt: 10, teeth: 11, check: 12 };
const cache = new Map();

export async function loadCharacter(id, base = 'assets/characters/') {
  if (cache.has(id)) return cache.get(id);
  const p = (async () => {
    const [meta, bin] = await Promise.all([
      fetch(`${base}${id}.json`).then(r => r.json()),
      fetch(`${base}${id}.bin`).then(r => r.arrayBuffer()),
    ]);
    return new CharacterKind(meta, bin);
  })();
  cache.set(id, p);
  return p;
}

const toLin = c => Math.pow(c, 2.2);

class CharacterKind {
  constructor(meta, bin) {
    this.meta = meta;
    const view = (name, T) => { const b = meta.buffers[name]; return new T(bin, b.offset, b.length); };
    const pos = view('pos', Float32Array), nrm = view('nrm', Int8Array), col = view('col', Uint8Array);
    const si = view('si', Uint8Array), sw = view('sw', Uint8Array);
    const idx = meta.buffers.idx.type === 'Uint32Array' ? view('idx', Uint32Array) : view('idx', Uint16Array);
    const n = meta.vertices;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const N = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) N[i * 3 + a] = nrm[i * 4 + a] / 127;
    g.setAttribute('normal', new THREE.BufferAttribute(N, 3));
    const C = new Float32Array(n * 3), T = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      for (let a = 0; a < 3; a++) C[i * 3 + a] = toLin(col[i * 4 + a] / 255);
      T[i] = TYPES[meta.mats[col[i * 4 + 3]].type] ?? 3;
    }
    g.setAttribute('color', new THREE.BufferAttribute(C, 3));
    g.setAttribute('matType', new THREE.BufferAttribute(T, 1));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(Uint16Array.from(si), 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(Float32Array.from(sw, x => x / 255), 4));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    this.morphNames = buildMorphs(g, meta, T);
    g.computeBoundingSphere();
    g.boundingSphere.radius += 0.6; // posed limbs reach outside the bind-pose bounds
    this.geometry = g;
  }

  /** a new person of this kind: {root, mesh, bones, pose(), face(), look()} */
  create(opts = {}) {
    const meta = this.meta;
    const bones = {}, list = [];
    for (const [name, parent, p] of meta.bones) {
      const b = new THREE.Bone(); b.name = name;
      const pp = parent ? meta.bones.find(x => x[0] === parent)[2] : [0, 0, 0];
      b.position.set(p[0] - pp[0], p[1] - pp[1], p[2] - pp[2]);
      b.userData.rest = b.position.clone();
      bones[name] = b; list.push(b);
      if (parent) bones[parent].add(b);
    }
    const mat = opts.material || characterMaterial(opts);
    const mesh = new THREE.SkinnedMesh(this.geometry, mat);
    mesh.castShadow = opts.castShadow ?? true; mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    const root = new THREE.Group();
    root.add(bones.root); root.add(mesh);
    root.updateMatrixWorld(true);
    mesh.bind(new THREE.Skeleton(list));
    mesh.morphTargetInfluences = new Array(this.morphNames.length).fill(0);
    // eyes ride on the head bone
    const head = bones.head, hw = meta.bones.find(b => b[0] === 'head')[2];
    const eyes = opts.ghost ? [] : meta.eyes.map(e => {
      const m = makeEye(e.r, meta.eyeColor);
      m.position.set(e.c[0] - hw[0], e.c[1] - hw[1], e.c[2] - hw[2]);
      head.add(m); return m;
    });
    if (meta.glasses && !opts.ghost) head.add(makeGlasses(meta, hw));
    return new Person(root, mesh, bones, eyes, this.morphNames, meta);
  }
}

// ---------------- face morphs, computed from the head frame ----------------
function buildMorphs(g, meta, T) {
  const pos = g.attributes.position.array, n = pos.length / 3;
  const h = meta.head, u = h.unit;
  const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const targets = { jaw: new Float32Array(n * 3), brow: new Float32Array(n * 3), smile: new Float32Array(n * 3), frown: new Float32Array(n * 3) };
  const my = (h.mouthY - h.c[1]) / u;
  const hingeY = -0.12, hingeZ = -0.12, ang = 0.32;
  for (let i = 0; i < n; i++) {
    if (T[i] === 1 && pos[i * 3 + 1] > h.mouthY + 0.02) continue; // hair (a moustache below moves with the jaw)
    const hx = (pos[i * 3] - h.c[0]) / u, hy = (pos[i * 3 + 1] - h.c[1]) / u, hz = (pos[i * 3 + 2] - h.c[2]) / u;
    if (hy < -1.0 || hy > 0.6 || Math.abs(hx) > 0.5) continue;
    // jaw: rotate the lower face about the jaw hinge
    let w = sm(my + 0.006, my - 0.012, hy) * sm(-0.2, 0.02, hz) * (1 - sm(-0.55, -0.72, hy) * sm(0.1, -0.1, hz));
    w *= 1 - sm(0.27, 0.36, Math.abs(hx));
    if (w > 0) {
      const dy = hy - hingeY, dz = hz - hingeZ;
      const ny = dy * Math.cos(ang) - dz * Math.sin(ang), nz = dy * Math.sin(ang) + dz * Math.cos(ang);
      targets.jaw[i * 3 + 1] = (ny - dy) * w * u; targets.jaw[i * 3 + 2] = (nz - dz) * w * u;
    }
    // brows up
    const bw = (1 - sm(0.0, 0.17, Math.abs(hy - 0.12))) * sm(0.12, 0.25, hz) * (1 - sm(0.25, 0.33, Math.abs(hx)));
    targets.brow[i * 3 + 1] = 0.035 * bw * u;
    // frown: inner brows down and together
    const fw = (1 - sm(0.0, 0.12, Math.hypot(Math.abs(hx) - 0.08, hy - 0.1))) * sm(0.15, 0.25, hz);
    targets.frown[i * 3] = -Math.sign(hx) * 0.012 * fw * u; targets.frown[i * 3 + 1] = -0.022 * fw * u;
    // smile: mouth corners out and up
    for (const s of [-1, 1]) {
      const cw = (1 - sm(0.0, 0.09, Math.hypot(hx - s * 0.085, hy - my))) * sm(0.15, 0.3, hz);
      targets.smile[i * 3] += s * 0.02 * cw * u; targets.smile[i * 3 + 1] += 0.018 * cw * u; targets.smile[i * 3 + 2] -= 0.008 * cw * u;
    }
  }
  const names = Object.keys(targets);
  g.morphAttributes.position = names.map(k => new THREE.BufferAttribute(targets[k], 3));
  g.morphTargetsRelative = true;
  return names;
}

// ---------------- materials ----------------
const DETAIL = /* glsl */`
varying vec3 vBindPos; varying float vMatType;
float hh(vec3 p3){ p3 = fract(p3 * 0.1031); p3 += dot(p3, p3.zyx + 31.32); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(mix(hh(i), hh(i+vec3(1,0,0)), f.x), mix(hh(i+vec3(0,1,0)), hh(i+vec3(1,1,0)), f.x), f.y),
             mix(mix(hh(i+vec3(0,0,1)), hh(i+vec3(1,0,1)), f.x), mix(hh(i+vec3(0,1,1)), hh(i+vec3(1,1,1)), f.x), f.y), f.z); }
// fades a pattern of the given frequency (cycles per metre) out before it would alias
float aaFade(float freq){ float fw = length(fwidth(vBindPos)) * freq; return 1.0 - smoothstep(0.25, 0.7, fw); }
float gWrap = 0.0;
`;

export function characterMaterial({ ghost = false, tint = null } = {}) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0 });
  m.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float matType; varying vec3 vBindPos; varying float vMatType;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBindPos = position; vMatType = matType;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + DETAIL)
      .replace('float dotNL = saturate( dot( geometryNormal, directLight.direction ) );',
        'float dotNL = saturate( (dot( geometryNormal, directLight.direction ) + gWrap) / (1.0 + gWrap) );')
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        int mt = int(vMatType + 0.5);
        vec3 bp = vBindPos;
        float hgt = 0.0; float bumpAmt = 0.0; float fa;
        if (mt == 0) { // skin: pores, mottling, soft wrap lighting
          fa = aaFade(900.0);
          hgt = (vnoise(bp * 900.0) * 0.6 + vnoise(bp * 300.0) * 0.4) * fa; bumpAmt = 0.00006; gWrap = 0.4;
          diffuseColor.rgb *= 0.95 + 0.1 * vnoise(bp * 50.0);
          roughnessFactor = 0.52 + 0.1 * vnoise(bp * 400.0);
        } else if (mt == 1) { // hair: fine strands, broken highlights
          fa = aaFade(900.0);
          float s = sin((bp.x * 0.9 + bp.z * 0.6) * 900.0 + vnoise(bp * vec3(30.0, 4.0, 30.0)) * 8.0);
          hgt = (s * 0.5 + 0.5) * fa; bumpAmt = 0.00025;
          diffuseColor.rgb *= 0.8 + 0.35 * vnoise(bp * vec3(300.0, 20.0, 300.0)) * fa;
          roughnessFactor = 0.45 + 0.15 * (1.0 - hgt);
        } else if (mt == 2) { // knit: rows of V stitches (about 4 mm)
          fa = aaFade(260.0);
          float row = bp.y * 1500.0; float col = (bp.x + bp.z * 0.7) * 260.0;
          hgt = abs(sin(row + abs(fract(col) - 0.5) * 3.0)) * fa; bumpAmt = 0.0007; roughnessFactor = 0.95;
          diffuseColor.rgb *= 0.9 + 0.16 * hgt + 0.08 * vnoise(bp * 40.0);
        } else if (mt == 4) { // corduroy ribs
          fa = aaFade(250.0);
          hgt = (0.5 + 0.5 * sin((bp.x * 0.8 + bp.z) * 1570.0)) * fa; bumpAmt = 0.0005; roughnessFactor = 0.9;
          diffuseColor.rgb *= 0.88 + 0.2 * hgt;
        } else if (mt == 5) { // tweed: flecks
          fa = aaFade(500.0);
          float fl = vnoise(bp * 500.0); hgt = vnoise(bp * 1200.0) * fa; bumpAmt = 0.0002; roughnessFactor = 0.95;
          diffuseColor.rgb *= mix(1.0, 0.78 + 0.44 * fl, fa); diffuseColor.rgb += vec3(0.03, 0.022, 0.012) * step(0.8, vnoise(bp * 260.0));
        } else if (mt == 3 || mt == 6 || mt == 7) { // woven / serge / brushed
          fa = aaFade(1200.0);
          hgt = vnoise(bp * 1200.0) * fa; bumpAmt = 0.00008; roughnessFactor = mt == 6 ? 0.72 : 0.88;
          diffuseColor.rgb *= 0.94 + 0.1 * vnoise(bp * 70.0);
        } else if (mt == 8) { roughnessFactor = 0.34 + 0.18 * vnoise(bp * 200.0); }
        else if (mt == 9) { roughnessFactor = 0.25; }
        else if (mt == 10) { fa = aaFade(900.0); hgt = vnoise(bp * 900.0) * fa; bumpAmt = 0.0001; roughnessFactor = 0.95; }
        else if (mt == 11) { roughnessFactor = 0.3; }
        else if (mt == 12) { // the chequered hat band
          float ch = mod(floor(bp.x * 95.0 + bp.z * 95.0) + floor(bp.y * 95.0), 2.0);
          diffuseColor.rgb = mix(vec3(0.004), vec3(0.7), ch); roughnessFactor = 0.6;
        }
      `)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        if (bumpAmt > 0.0) { // bump from a height in metres (perturbNormalArb)
          vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
          vec2 dh = vec2(dFdx(hgt), dFdy(hgt)) * bumpAmt;
          vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
          float det = dot(sx, r1) * faceDirection;
          vec3 gr = sign(det) * (dh.x * r1 + dh.y * r2);
          normal = normalize(abs(det) * normal - gr);
        }`);
    if (ghost) {
      sh.uniforms.uGhost = m.userData.uGhost = { value: 0 };
      sh.uniforms.uGhostTime = m.userData.uGhostTime = { value: 0 };
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uGhost, uGhostTime;')
        .replace('#include <dithering_fragment>', `#include <dithering_fragment>
          float fres = pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 4.0);
          float drift = vnoise(vec3(vBindPos.x * 9.0, vBindPos.y * 6.0 - uGhostTime * 0.6, vBindPos.z * 9.0 + uGhostTime * 0.2));
          float wisps = smoothstep(0.3, 0.8, drift) * (0.7 + 0.3 * sin(vBindPos.y * 60.0 + uGhostTime * 2.0 + vBindPos.x * 20.0));
          float legs = smoothstep(0.35, 0.95, vBindPos.y);          // dissolves below the waist
          float body = (0.008 + 0.6 * fres) * (0.2 + 0.8 * wisps) * legs;
          vec3 gc = vec3(0.6, 0.75, 1.0) * body;
          gl_FragColor = vec4(gc * uGhost, 1.0);`);
    }
  };
  if (ghost) { m.transparent = true; m.blending = THREE.AdditiveBlending; m.depthWrite = false; }
  if (tint) m.color.setRGB(...tint);
  m.customProgramCacheKey = () => (ghost ? 'ghost' : 'person');
  return m;
}

function eyeTexture(color) {
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  // equirectangular: v = polar angle from the pupil. iris up to ~30 deg (11.5 mm), pupil ~10 deg
  const img = g.createImageData(S, S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const th = (y / S) * 180, ph = x / S * Math.PI * 2;
    let r, gg, b;
    if (th < 10) { r = gg = b = 8; }
    else if (th < 30) {
      const k = (th - 10) / 20;
      const fib = 0.75 + 0.25 * Math.sin(ph * 90 + Math.sin(ph * 13) * 3) * Math.sin(ph * 37);
      const ring = th > 27 ? 0.45 : 1;
      r = color[0] * 255 * fib * ring * (0.8 + 0.5 * k); gg = color[1] * 255 * fib * ring * (0.8 + 0.5 * k); b = color[2] * 255 * fib * ring * (0.8 + 0.5 * k);
      if (k < 0.25) { r *= 0.8; gg *= 0.8; b *= 0.8; }
    } else {
      const vein = Math.max(0, Math.sin(ph * 23 + th * 0.2) * Math.sin(ph * 7)) * Math.min(1, (th - 34) / 50) * 0.25;
      r = 228 - 10 * (th / 180) + vein * 60; gg = 218 - 40 * vein - 12 * (th / 180); b = 210 - 50 * vein - 12 * (th / 180);
    }
    const i = (y * S + x) * 4; img.data[i] = r; img.data[i + 1] = gg; img.data[i + 2] = b; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const eyeTexCache = new Map();
function makeEye(r, color) {
  const key = color.join(',');
  if (!eyeTexCache.has(key)) eyeTexCache.set(key, eyeTexture(color));
  const geo = new THREE.SphereGeometry(r, 32, 24);
  geo.rotateX(Math.PI / 2); // the texture's pole (the pupil) now faces +Z
  const m = new THREE.Mesh(geo, new THREE.MeshPhysicalMaterial({ map: eyeTexCache.get(key), roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.03 }));
  m.castShadow = false;
  const wrap = new THREE.Group(); wrap.add(m); wrap.userData.eye = m;
  return wrap;
}

function makeGlasses(meta, hw) {
  const h = meta.head, u = h.unit;
  const g = new THREE.Group();
  const frame = new THREE.MeshStandardMaterial({ color: 0x1a120c, roughness: 0.35, metalness: 0.1 });
  const lens = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.05, transmission: 0, transparent: true, opacity: 0.12, metalness: 0 });
  const ez = meta.eyes[0].c[2] + 0.017 + 0.004;
  for (const e of meta.eyes) {
    const shape = new THREE.Shape();
    const w = 0.026, hgt = 0.021, r = 0.008;
    shape.moveTo(-w + r, -hgt); shape.lineTo(w - r, -hgt); shape.quadraticCurveTo(w, -hgt, w, -hgt + r); shape.lineTo(w, hgt - r);
    shape.quadraticCurveTo(w, hgt, w - r, hgt); shape.lineTo(-w + r, hgt); shape.quadraticCurveTo(-w, hgt, -w, hgt - r); shape.lineTo(-w, -hgt + r);
    shape.quadraticCurveTo(-w, -hgt, -w + r, -hgt);
    const pts = shape.getSpacedPoints(48).map(p => new THREE.Vector3(p.x, p.y, 0));
    const curve = new THREE.CatmullRomCurve3(pts, true);
    const rim = new THREE.Mesh(new THREE.TubeGeometry(curve, 64, 0.0022, 6, true), frame);
    const ln = new THREE.Mesh(new THREE.ShapeGeometry(shape), lens);
    const x = e.c[0] - hw[0] + Math.sign(e.c[0]) * 0.004;
    for (const m of [rim, ln]) { m.position.set(x, e.c[1] - hw[1] + 0.002, ez - hw[2]); g.add(m); }
    // temple arm back to the ear
    const s = Math.sign(e.c[0]);
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.0018, 0.0018, 0.11, 6), frame);
    arm.rotation.x = Math.PI / 2; arm.position.set(x + s * 0.027, e.c[1] - hw[1] + 0.012, ez - hw[2] - 0.055); g.add(arm);
  }
  const bridge = new THREE.Mesh(new THREE.TorusGeometry(0.009, 0.002, 6, 12, Math.PI), frame);
  bridge.position.set(0, meta.eyes[0].c[1] - hw[1] + 0.012, ez - hw[2] + 0.002); g.add(bridge);
  void u;
  return g;
}

// ---------------- a person ----------------
const D = Math.PI / 180;
export class Person {
  constructor(root, mesh, bones, eyes, morphNames, meta) {
    this.root = root; this.mesh = mesh; this.bones = bones; this.eyes = eyes; this.meta = meta;
    this.morph = Object.fromEntries(morphNames.map((n, i) => [n, i]));
  }
  /** pose: {bone: [x, y, z] degrees}; unlisted bones return to the bind pose */
  pose(p = {}) {
    for (const [name, b] of Object.entries(this.bones)) {
      const r = p[name];
      if (r) b.rotation.set(r[0] * D, r[1] * D, r[2] * D, 'XYZ'); else b.rotation.set(0, 0, 0);
      b.position.copy(b.userData.rest);
    }
    if (p.drop) this.bones.root.position.y += p.drop;
    if (p.shift) this.bones.root.position.add(new THREE.Vector3(...p.shift));
    return this;
  }
  face({ jaw = 0, brow = 0, smile = 0, frown = 0 } = {}) {
    const m = this.mesh.morphTargetInfluences;
    m[this.morph.jaw] = jaw; m[this.morph.brow] = brow; m[this.morph.smile] = smile; m[this.morph.frown] = frown;
    return this;
  }
  /** point both eyes at a world position */
  look(target) {
    this.root.updateMatrixWorld(true);
    for (const e of this.eyes) {
      const wp = new THREE.Vector3(); e.getWorldPosition(wp);
      const parentQ = new THREE.Quaternion(); e.parent.getWorldQuaternion(parentQ);
      const dir = new THREE.Vector3(...target).sub(wp).normalize().applyQuaternion(parentQ.clone().invert());
      // clamp to a natural range
      dir.x = Math.max(-0.6, Math.min(0.6, dir.x)); dir.y = Math.max(-0.45, Math.min(0.45, dir.y)); dir.z = Math.max(0.4, dir.z);
      e.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir.normalize());
    }
    return this;
  }
  worldOf(bone) { const v = new THREE.Vector3(); this.root.updateMatrixWorld(true); this.bones[bone].getWorldPosition(v); return v; }
}

// common poses (degrees). Arms are modelled 33 degrees out, so "down" swings them in.
export const POSES = {
  stand: { l_upper: [4, 0, -27], r_upper: [4, 0, 27], l_fore: [-8, 0, 0], r_fore: [-8, 0, 0], spine: [1, 0, 0], neck: [-2, 0, 0] },
  sit: {
    l_thigh: [-88, 0, -3], r_thigh: [-88, 0, 3], l_shin: [86, 0, 0], r_shin: [86, 0, 0], l_foot: [2, 0, 0], r_foot: [2, 0, 0],
    l_upper: [-18, 0, -24], r_upper: [-18, 0, 24], l_fore: [-48, 0, 8], r_fore: [-48, 0, -8], spine: [6, 0, 0], chest: [4, 0, 0], neck: [4, 0, 0],
  },
};
export function mixPose(a, b, t) {
  const out = {};
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (k === 'drop') { out.drop = (a.drop || 0) * (1 - t) + (b.drop || 0) * t; continue; }
    if (k === 'shift') continue;
    const x = a[k] || [0, 0, 0], y = b[k] || [0, 0, 0];
    out[k] = x.map((v, i) => v + (y[i] - v) * t);
  }
  return out;
}
export const withPose = (base, over) => ({ ...base, ...over });
