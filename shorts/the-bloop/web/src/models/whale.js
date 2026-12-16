// A procedural blue whale (Balaenoptera musculus), built from measured proportions:
// body lofted from elliptical cross-sections (flat U-shaped rostrum, splash guard, throat pleats to the navel,
// slender tail stock), a small falcate dorsal fin about 3/4 back, slender flippers, notched flukes (~1/4 of length).
// Skin is painted procedurally (mottled blue-grey, paler pleated belly). It swims with a vertical stroke,
// done in the vertex shader so normals follow the bend.
import * as THREE from 'three';
import { uw } from '../lib/water.js';
import { rng } from '../lib/anim.js';

// profile, in body lengths. u: 0 snout .. 1 fluke notch
const PROF = [
  // u,     top,    bottom,  half-width, exponent
  [0.000, 0.000, -0.002, 0.000, 2.2],
  [0.008, 0.006, -0.008, 0.010, 2.4],
  [0.020, 0.010, -0.014, 0.018, 2.6],
  [0.050, 0.017, -0.026, 0.031, 2.8],
  [0.100, 0.025, -0.040, 0.043, 2.6],
  [0.150, 0.034, -0.051, 0.051, 2.4],
  [0.200, 0.042, -0.059, 0.057, 2.3],
  [0.250, 0.049, -0.064, 0.061, 2.2],
  [0.300, 0.054, -0.066, 0.063, 2.1],
  [0.380, 0.058, -0.064, 0.063, 2.05],
  [0.460, 0.057, -0.058, 0.059, 2.0],
  [0.550, 0.052, -0.050, 0.052, 2.0],
  [0.650, 0.044, -0.040, 0.042, 1.95],
  [0.740, 0.035, -0.030, 0.029, 1.9],
  [0.820, 0.025, -0.021, 0.016, 1.8],
  [0.880, 0.017, -0.014, 0.0095, 1.75],
  [0.930, 0.011, -0.009, 0.0065, 1.8],
  [0.965, 0.007, -0.006, 0.0050, 2.0],
  [1.000, 0.002, -0.002, 0.0025, 2.0],
];
function prof(u) {
  for (let i = 0; i < PROF.length - 1; i++) {
    const a = PROF[i], b = PROF[i + 1];
    if (u <= b[0]) {
      const k = (u - a[0]) / (b[0] - a[0]);
      // Catmull-Rom across neighbours for a smooth outline
      const p0 = PROF[Math.max(0, i - 1)], p3 = PROF[Math.min(PROF.length - 1, i + 2)];
      const cr = (j) => {
        const v0 = p0[j], v1 = a[j], v2 = b[j], v3 = p3[j];
        return 0.5 * ((2 * v1) + (-v0 + v2) * k + (2 * v0 - 5 * v1 + 4 * v2 - v3) * k * k + (-v0 + 3 * v1 - 3 * v2 + v3) * k * k * k);
      };
      return { top: cr(1), bot: cr(2), w: Math.max(0, cr(3)), e: a[4] + (b[4] - a[4]) * k };
    }
  }
  const l = PROF[PROF.length - 1];
  return { top: l[1], bot: l[2], w: l[3], e: l[4] };
}
const spow = (x, p) => Math.sign(x) * Math.abs(x) ** p;

// the body: rings along u, theta 0 = dorsal midline, 0.25 = right flank (+z), 0.5 = belly
function bodyGeometry(L, nu = 240, nt = 112) {
  const pos = [], uv = [], au = [], idx = [];
  for (let i = 0; i <= nu; i++) {
    // denser near the snout and the tail
    const s = i / nu;
    const u = s - 0.06 * Math.sin(2 * Math.PI * s) / (2 * Math.PI) * 2;
    const p = prof(u);
    // splash guard / blowhole bump on top of the head
    const sg = Math.exp(-(((u - 0.155) / 0.018) ** 2)) * 0.0045;
    // rostrum ridge: very slight median ridge in front of the blowholes
    const ridge = (u > 0.02 && u < 0.15) ? 0.0012 * Math.sin(Math.PI * (u - 0.02) / 0.13) : 0;
    const top = p.top + sg, bot = p.bot;
    const mid = bot + 0.55 * (top - bot);
    for (let j = 0; j <= nt; j++) {
      const th = j / nt * Math.PI * 2;
      const c = Math.sin(th), sN = Math.cos(th); // c: lateral (+z), sN: vertical (+ up)
      const ex = 2 / p.e;
      const z = p.w * spow(c, ex);
      let y = sN >= 0 ? mid + (top - mid) * spow(sN, ex) : mid + (mid - bot) * spow(sN, ex);
      if (sN > 0) y += ridge * Math.max(0, 1 - Math.abs(c) * 8);
      // the tail stock grows a dorsal and ventral keel
      const keel = Math.max(0, (u - 0.8) / 0.17) * Math.max(0, 1 - (u - 0.97) / 0.03);
      y += keel * 0.004 * spow(sN, 9);
      pos.push(L * (0.5 - u), L * y, L * z);
      uv.push(u, j / nt);
      au.push(u);
    }
  }
  for (let i = 0; i < nu; i++) for (let j = 0; j < nt; j++) {
    const a = i * (nt + 1) + j, b = a + nt + 1;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aU', new THREE.Float32BufferAttribute(au, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  // weld the theta seam normals
  const n = g.attributes.normal;
  for (let i = 0; i <= nu; i++) {
    const a = i * (nt + 1), b = a + nt;
    const nx = n.getX(a) + n.getX(b), ny = n.getY(a) + n.getY(b), nz = n.getZ(a) + n.getZ(b);
    const l = Math.hypot(nx, ny, nz) || 1;
    n.setXYZ(a, nx / l, ny / l, nz / l); n.setXYZ(b, nx / l, ny / l, nz / l);
  }
  return g;
}

// A lofted fin: along span s (0 root .. 1 tip), chord c(s), thickness t(s), sweep, droop.
// Returns geometry in a local frame: span along +x, chord along -z (leading edge at z=0), thickness along y.
function finGeometry({ span, chord, thick, sweep = () => 0, ns = 40, nc = 28, uAt = () => 0 }) {
  const pos = [], au = [], idx = [], uvs = [];
  for (let i = 0; i <= ns; i++) {
    const s = i / ns;
    const c = chord(s), t = thick(s), sw = sweep(s);
    for (let j = 0; j <= nc; j++) {
      // around the airfoil: j 0..nc/2 upper surface LE->TE, then lower TE->LE
      const half = nc / 2;
      const up = j <= half;
      const k = up ? j / half : (nc - j) / half;      // 0 at leading edge, 1 at trailing edge
      const x = (1 - Math.cos(k * Math.PI)) / 2;      // cosine spacing
      const yt = 5 * t * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4); // NACA 00xx
      pos.push(s * span, up ? yt : -yt, -(sw + x * c));
      au.push(uAt(s, x)); uvs.push(s, x);
    }
  }
  const nr = nc + 1;
  for (let i = 0; i < ns; i++) for (let j = 0; j < nc; j++) {
    const a = i * nr + j, b = a + nr;
    idx.push(a, a + 1, b, b, a + 1, b + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aU', new THREE.Float32BufferAttribute(au, 1));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// Skin: albedo + bump, painted on canvases in (u, theta) space
function skinTextures(seed = 11) {
  const W = 2048, H = 1024, r = rng(seed);
  const col = document.createElement('canvas'); col.width = W; col.height = H;
  const bump = document.createElement('canvas'); bump.width = W; bump.height = H;
  const c = col.getContext('2d'), b = bump.getContext('2d');
  // base: dark slate blue on the back, paler toward the belly
  const gr = c.createLinearGradient(0, 0, 0, H);
  const back = '#3d5163', flank = '#5a7184', belly = '#8b9ca6';
  gr.addColorStop(0.0, back); gr.addColorStop(0.18, flank); gr.addColorStop(0.36, '#7a8d99'); gr.addColorStop(0.5, belly);
  gr.addColorStop(0.64, '#7a8d99'); gr.addColorStop(0.82, flank); gr.addColorStop(1.0, back);
  c.fillStyle = gr; c.fillRect(0, 0, W, H);
  b.fillStyle = '#808080'; b.fillRect(0, 0, W, H);
  const wrapEllipse = (ctx, x, y, rx, ry, rot, fill) => {
    ctx.fillStyle = fill;
    for (const dy of [-H, 0, H]) { ctx.beginPath(); ctx.ellipse(x, y + dy, rx, ry, rot, 0, Math.PI * 2); ctx.fill(); }
  };
  // mottling: many soft pale spots and darker blotches, denser on the flanks
  for (let i = 0; i < 9000; i++) {
    const x = r() * W, y = r() * H;
    const side = Math.abs(Math.sin(y / H * Math.PI * 2));
    if (r() > 0.35 + 0.65 * side) continue;
    const s = 2 + r() ** 2.2 * 22;
    const pale = r() < 0.62;
    const a = 0.05 + r() * 0.16;
    wrapEllipse(c, x, y, s * (1 + r() * 1.8), s, r() * Math.PI, pale ? `rgba(170,188,198,${a})` : `rgba(28,40,52,${a})`);
  }
  // fine speckle
  for (let i = 0; i < 26000; i++) {
    const x = r() * W, y = r() * H;
    c.fillStyle = r() < 0.5 ? `rgba(190,205,214,${0.05 + r() * 0.1})` : `rgba(20,30,40,${0.05 + r() * 0.1})`;
    c.fillRect(x, y, 1 + r() * 2, 1 + r() * 2);
  }
  // scars: thin pale scratches
  c.lineCap = 'round';
  for (let i = 0; i < 70; i++) {
    let x = 200 + r() * (W - 300), y = r() * H;
    c.strokeStyle = `rgba(200,212,220,${0.12 + r() * 0.2})`; c.lineWidth = 0.8 + r() * 1.6;
    c.beginPath(); c.moveTo(x, y);
    const n = 3 + (r() * 5 | 0); for (let k = 0; k < n; k++) { x += 6 + r() * 26; y += (r() - 0.5) * 14; c.lineTo(x, y); }
    c.stroke();
  }
  // throat pleats: grooves running from the chin to the navel (u 0.02..0.47) on the belly (theta 0.33..0.67)
  const npl = 72;
  for (let k = 0; k < npl; k++) {
    const th = 0.335 + 0.33 * (k + 0.5) / npl;
    const len0 = 0.03 + 0.02 * Math.abs(th - 0.5) / 0.165;
    const len1 = 0.47 - 0.1 * (Math.abs(th - 0.5) / 0.165) ** 2;
    const x0 = len0 * W, x1 = len1 * W, y = th * H;
    const g2 = b.createLinearGradient(x0, 0, x1, 0);
    g2.addColorStop(0, 'rgba(0,0,0,0)'); g2.addColorStop(0.08, 'rgba(10,10,10,0.95)'); g2.addColorStop(0.92, 'rgba(10,10,10,0.95)'); g2.addColorStop(1, 'rgba(0,0,0,0)');
    b.strokeStyle = g2; b.lineWidth = 3.2;
    b.beginPath(); b.moveTo(x0, y);
    for (let x = x0; x <= x1; x += 16) b.lineTo(x, y + Math.sin(x * 0.013 + k) * 1.4 + (r() - 0.5) * 0.6);
    b.stroke();
    // colour: grooves darker, ridges pale
    c.strokeStyle = 'rgba(40,52,62,0.35)'; c.lineWidth = 2.2;
    c.beginPath(); c.moveTo(x0, y); c.lineTo(x1, y); c.stroke();
    c.strokeStyle = 'rgba(205,214,218,0.16)'; c.lineWidth = 3;
    c.beginPath(); c.moveTo(x0, y + 4.5); c.lineTo(x1, y + 4.5); c.stroke();
  }
  // mouth line: from the tip of the snout back along the flank to below the eye, both sides
  for (const side of [0.25, 0.75]) {
    const dir = side < 0.5 ? 1 : -1;
    b.strokeStyle = 'rgba(0,0,0,1)'; b.lineWidth = 5;
    c.strokeStyle = 'rgba(18,24,30,0.9)'; c.lineWidth = 3;
    for (const ctx of [b, c]) {
      ctx.beginPath();
      for (let u = 0.004; u <= 0.205; u += 0.004) {
        const th = side + dir * (0.07 + 0.04 * Math.sin(Math.min(u / 0.2, 1) * Math.PI * 0.9) - 0.1 * Math.max(0, 0.02 - u) / 0.02);
        const x = u * W, y = th * H;
        if (u === 0.004) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    // eye, just above and behind the corner of the mouth
    const ex = 0.212 * W, ey = (side + dir * 0.075) * H;
    c.fillStyle = '#0b0f13'; c.beginPath(); c.ellipse(ex, ey, 9, 6, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = 'rgba(160,175,185,0.5)'; c.beginPath(); c.ellipse(ex, ey, 15, 10, 0, 0, Math.PI * 2); c.lineWidth = 2; c.stroke();
    b.fillStyle = '#000'; b.beginPath(); b.ellipse(ex, ey, 10, 7, 0, 0, Math.PI * 2); b.fill();
  }
  // blowholes: two slits behind the splash guard on the dorsal midline (theta 0 / 1)
  for (const y of [0.012, 0.988, 0.0, 1.0]) {
    for (const off of [-0.011, 0.011]) {
      b.fillStyle = '#000'; b.beginPath(); b.ellipse(0.163 * W, (y + off) * H, 15, 3.5, 0.0, 0, Math.PI * 2); b.fill();
      c.fillStyle = '#141b22'; c.beginPath(); c.ellipse(0.163 * W, (y + off) * H, 13, 2.5, 0, 0, Math.PI * 2); c.fill();
    }
  }
  // subtle skin noise in the bump
  for (let i = 0; i < 20000; i++) {
    b.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)';
    b.fillRect(r() * W, r() * H, 2 + r() * 6, 1 + r() * 3);
  }
  const map = new THREE.CanvasTexture(col); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
  const bm = new THREE.CanvasTexture(bump); bm.anisotropy = 4;
  map.wrapT = bm.wrapT = THREE.RepeatWrapping;
  return { map, bump: bm };
}

// Swimming stroke (vertical), shared by body and fins via the aU attribute.
const SWIM_HEAD = /* glsl */`
attribute float aU;
uniform float uSwim, uAmp, uWaves, uLen;
float swimEnv(float u){ return smoothstep(0.18, 1.0, u) * (0.15 + 0.85 * u * u); }
float swimY(float u){ return uAmp * swimEnv(u) * sin(6.28318 * (uSwim - u * uWaves)); }
float swimSlope(float u){
  float e = 0.002;
  return (swimY(u + e) - swimY(u - e)) / (2.0 * e) * (-1.0 / uLen); // dy/dx, x = L(0.5 - u)
}`;

function swimMaterial(opts, swimU, key) {
  const mat = new THREE.MeshStandardMaterial(opts);
  return uw(mat, {
    key: 'whale-' + key,
    extra: {
      uniforms: swimU,
      vertexHead: SWIM_HEAD,
      vertexBegin: `transformed.y += swimY(aU);`,
      vertexNormal: `{ float a = atan(swimSlope(aU)); float ca = cos(a), sa = sin(a);
        objectNormal = vec3(objectNormal.x * ca - objectNormal.y * sa, objectNormal.x * sa + objectNormal.y * ca, objectNormal.z); }`,
    },
  });
}

export function makeWhale({ length = 25, seed = 11 } = {}) {
  const L = length;
  const group = new THREE.Group();
  const swimU = { uSwim: { value: 0 }, uAmp: { value: 0.035 * L }, uWaves: { value: 0.75 }, uLen: { value: L } };
  const { map, bump } = skinTextures(seed);
  const bodyMat = swimMaterial({ map, bumpMap: bump, bumpScale: 2.2, roughness: 0.42, metalness: 0.0, envMapIntensity: 0.6 }, swimU, 'body');
  const body = new THREE.Mesh(bodyGeometry(L), bodyMat);
  body.castShadow = body.receiveShadow = true;
  group.add(body);

  const finMat = swimMaterial({ color: new THREE.Color('#4f6577'), roughness: 0.45 }, swimU, 'fin');
  const finPale = swimMaterial({ color: new THREE.Color('#90a3ae'), roughness: 0.5 }, swimU, 'finpale');

  // pectoral flippers: ~1/8 of body length, slender, pale tips
  const flipper = finGeometry({
    span: 0.125 * L,
    chord: s => 0.032 * L * (1 - s) ** 0.8 * (0.55 + 0.45 * Math.sin(Math.min(1, s * 3 + 0.2) * Math.PI / 2)) + 0.002 * L,
    thick: s => 0.16 - 0.06 * s,
    sweep: s => 0.012 * L * s * s,
    uAt: () => 0.27,
  });
  const qa = (x, y, z, a) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(x, y, z), a);
  for (const side of [1, -1]) {
    const f = new THREE.Mesh(flipper, finMat);
    const p = prof(0.255);
    f.position.set(L * (0.5 - 0.255), L * (p.bot + 0.3 * (p.top - p.bot)), side * L * p.w * 0.82);
    // local span +x, chord -z. Ry(90deg) puts the chord along -x (leading edge forward); mirror x on the right side
    // so the span points to +z; then sweep back, droop down and twist the leading edge up a little.
    if (side > 0) f.scale.x = -1;
    f.quaternion.copy(qa(1, 0, 0, side * 0.62))
      .multiply(qa(0, 1, 0, -side * 0.75))
      .multiply(qa(0, 1, 0, Math.PI / 2))
      .multiply(qa(1, 0, 0, side * 0.25));
    f.castShadow = true;
    group.add(f);
  }
  // dorsal fin: small, falcate, about 3/4 back
  const dors = finGeometry({
    span: 0.016 * L,
    chord: s => 0.05 * L * (1 - s) ** 1.2 + 0.003 * L,
    thick: s => 0.22 - 0.1 * s,
    sweep: s => 0.028 * L * s ** 1.6,
    uAt: () => 0.74,
  });
  const df = new THREE.Mesh(dors, finMat);
  const pd = prof(0.72);
  df.position.set(L * (0.5 - 0.72) + 0.02 * L, L * pd.top - 0.004 * L, 0);
  df.rotation.set(0, Math.PI / 2, Math.PI / 2); // span up, chord toward the tail
  group.add(df);
  // flukes: horizontal, span ~0.26 L, swept trailing edge with a median notch
  const flukeHalf = finGeometry({
    span: 0.13 * L,
    chord: s => (0.075 * (1 - s) ** 0.9 + 0.006) * L * (s < 0.08 ? 0.75 + s * 3 : 1),
    thick: s => 0.14 - 0.06 * s,
    sweep: s => 0.05 * L * s ** 1.3,
    uAt: (s, x) => 0.955 + 0.06 * x + 0.03 * s,
    ns: 36, nc: 24,
  });
  for (const side of [1, -1]) {
    const f = new THREE.Mesh(flukeHalf, finMat);
    // leading edge at the end of the tail stock; Ry(90deg): chord -> -x (toward the tail), span -> -z; mirror for +z
    f.position.set(L * (0.5 - 0.955), L * 0.0005, 0);
    f.rotation.set(0, Math.PI / 2, 0);
    if (side > 0) f.scale.x = -1;
    group.add(f);
  }
  group.userData.swim = swimU;
  group.userData.length = L;
  // swim(t): advance the stroke; blue whales beat their flukes about once every 4-6 s when cruising
  group.userData.setSwim = (t, period = 5.0) => { swimU.uSwim.value = t / period; };
  return group;
}

// An unidentified, enormous shape for the "speculation" shot: deliberately featureless,
// a long tapering mass that bends sideways like nothing that has ever been catalogued.
export function makeUnknown({ length = 150 } = {}) {
  const L = length;
  const nu = 220, nt = 56;
  const pos = [], au = [], idx = [];
  const r = rng(77);
  // irregular lumps along the body, so nothing about it reads as a known animal
  const lumps = Array.from({ length: 9 }, () => [0.1 + r() * 0.6, r() * Math.PI * 2, 0.04 + r() * 0.05, 0.08 + r() * 0.14]);
  for (let i = 0; i <= nu; i++) {
    const u = i / nu;
    // blunt, heavy front third; a long tapering tail
    const w = 0.085 * Math.pow(Math.sin(Math.min(1, u / 0.28) * Math.PI / 2), 0.55) * Math.pow(1 - u, 1.15) + 0.0015;
    for (let j = 0; j <= nt; j++) {
      const th = j / nt * Math.PI * 2;
      let bump = 1;
      for (const [lu, lt, la, lw] of lumps) bump += la * Math.exp(-(((u - lu) / lw) ** 2)) * Math.max(0, Math.cos(th - lt)) ** 3;
      bump += 0.03 * Math.sin(th * 5 + u * 31) * Math.sin(u * 23);
      const hy = 0.62 * Math.cos(th) * (Math.cos(th) > 0 ? 1.0 : 0.85);
      pos.push(L * (0.5 - u), L * w * hy * bump, L * w * Math.sin(th) * bump);
      au.push(u);
    }
  }
  for (let i = 0; i < nu; i++) for (let j = 0; j < nt; j++) {
    const a = i * (nt + 1) + j, b = a + nt + 1;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aU', new THREE.Float32BufferAttribute(au, 1));
  g.setIndex(idx); g.computeVertexNormals();
  const U2 = { uSwim: { value: 0 }, uAmp: { value: 0.025 * L }, uWaves: { value: 1.1 }, uLen: { value: L } };
  const mat = uw(new THREE.MeshStandardMaterial({ color: 0x080c10, roughness: 0.85, side: THREE.DoubleSide }), {
    key: 'unknown',
    extra: {
      uniforms: U2,
      vertexHead: `attribute float aU; uniform float uSwim, uAmp, uWaves, uLen;`,
      vertexBegin: `transformed.z += uAmp * smoothstep(0.1, 1.0, aU) * (0.2 + aU) * sin(6.28318 * (uSwim - aU * uWaves));`,
    },
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.userData.swim = U2;
  return mesh;
}
