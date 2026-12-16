// A scuba diver, built from lofted limbs (variable-radius sweeps along curves) on a jointed rig,
// so legs can flutter-kick and one arm can hold a torch. Black neoprene, a steel tank, long fins.
import * as THREE from 'three';
import { uw } from '../lib/water.js';

// sweep circles (or ellipses) of varying radius along a Catmull-Rom path
function loft(points, radii, { seg = 24, ring = 20, sx = 1, sz = 1, cap = true } = {}) {
  const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)));
  const frames = curve.computeFrenetFrames(seg, false);
  const pos = [], idx = [];
  const rAt = (u) => {
    const f = u * (radii.length - 1), i = Math.min(radii.length - 2, Math.floor(f)), k = f - i;
    const s = k * k * (3 - 2 * k);
    return radii[i] * (1 - s) + radii[i + 1] * s;
  };
  for (let i = 0; i <= seg; i++) {
    const u = i / seg, c = curve.getPointAt(u), N = frames.normals[i], B = frames.binormals[i], r = rAt(u);
    for (let j = 0; j <= ring; j++) {
      const a = j / ring * Math.PI * 2;
      pos.push(c.x + (N.x * Math.cos(a) * sx + B.x * Math.sin(a) * sz) * r, c.y + (N.y * Math.cos(a) * sx + B.y * Math.sin(a) * sz) * r,
        c.z + (N.z * Math.cos(a) * sx + B.z * Math.sin(a) * sz) * r);
    }
  }
  for (let i = 0; i < seg; i++) for (let j = 0; j < ring; j++) {
    const a = i * (ring + 1) + j, b = a + ring + 1;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  if (cap) {
    for (const [i, dir] of [[0, -1], [seg, 1]]) {
      const c = curve.getPointAt(i / seg), T = curve.getTangentAt(i / seg);
      const ci = pos.length / 3; pos.push(c.x + T.x * dir * rAt(i / seg) * 0.6, c.y + T.y * dir * rAt(i / seg) * 0.6, c.z + T.z * dir * rAt(i / seg) * 0.6);
      for (let j = 0; j < ring; j++) {
        const a = i * (ring + 1) + j;
        if (dir < 0) idx.push(ci, a + 1, a); else idx.push(ci, a, a + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

function finGeom() {
  // a long open-heel fin blade, slightly cupped, with side rails
  const sh = new THREE.Shape();
  sh.moveTo(-0.055, 0); sh.bezierCurveTo(-0.08, 0.15, -0.13, 0.42, -0.125, 0.62);
  sh.quadraticCurveTo(0, 0.6, 0.125, 0.62);
  sh.bezierCurveTo(0.13, 0.42, 0.08, 0.15, 0.055, 0);
  sh.lineTo(-0.055, 0);
  const g = new THREE.ExtrudeGeometry(sh, { depth: 0.012, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 2, curveSegments: 16 });
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i); p.setZ(i, p.getZ(i) + x * x * 1.6 - y * 0.04); }
  g.computeVertexNormals();
  return g;
}

export function makeDiver() {
  const suit = uw(new THREE.MeshStandardMaterial({ color: 0x0c0f12, roughness: 0.62, metalness: 0 }), { extra: { key: 'suit' } });
  const steel = uw(new THREE.MeshStandardMaterial({ color: 0x7d8790, roughness: 0.35, metalness: 0.85 }), { extra: { key: 'steel' } });
  const rubber = uw(new THREE.MeshStandardMaterial({ color: 0x15181c, roughness: 0.5 }), { extra: { key: 'rubber' } });
  const finMat = uw(new THREE.MeshStandardMaterial({ color: 0x1e2a33, roughness: 0.45, side: THREE.DoubleSide }), { extra: { key: 'fin' } });
  const glass = uw(new THREE.MeshStandardMaterial({ color: 0x0a1418, roughness: 0.08, metalness: 0.4 }), { extra: { key: 'glass' } });

  const root = new THREE.Group();
  // torso: a lofted ellipse from hips to neck (y up, z forward)
  const torso = new THREE.Mesh(loft([[0, 0, 0], [0, 0.25, 0.01], [0, 0.5, 0.02], [0, 0.62, 0.0]], [0.16, 0.17, 0.19, 0.1], { sx: 1.25, sz: 0.8 }), suit);
  root.add(torso);
  // head and hood, mask, regulator
  const head = new THREE.Group(); head.position.set(0, 0.74, 0.02); root.add(head);
  head.add(new THREE.Mesh(new THREE.SphereGeometry(0.105, 32, 24).scale(0.92, 1.12, 1.0), suit));
  const mask = new THREE.Mesh(new THREE.SphereGeometry(0.075, 24, 12, -0.9, 1.8, 1.0, 0.9).scale(1.25, 0.8, 1), glass);
  mask.position.set(0, 0.02, 0.035); mask.rotation.y = Math.PI / 2 - Math.PI / 2; head.add(mask);
  const reg = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.06, 16), rubber); reg.rotation.x = Math.PI / 2; reg.position.set(0, -0.06, 0.1); head.add(reg);
  // tank on the back, with valve
  const tank = new THREE.Mesh(new THREE.CapsuleGeometry(0.09, 0.46, 8, 24), steel); tank.position.set(0, 0.36, -0.22); root.add(tank);
  const valve = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.08, 12), steel); valve.position.set(0, 0.72, -0.22); root.add(valve);
  const bcd = new THREE.Mesh(loft([[0, 0.12, -0.08], [0, 0.4, -0.1], [0, 0.6, -0.08]], [0.2, 0.22, 0.16], { sx: 1.2, sz: 0.55 }), rubber); root.add(bcd);
  // hose loop
  root.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[0, 0.76, -0.2], [0.12, 0.8, -0.1], [0.14, 0.7, 0.05], [0.06, 0.68, 0.12]].map(p => new THREE.Vector3(...p))), 24, 0.012, 8), rubber));

  // legs: hip -> knee -> ankle, each a pivot group so they can kick
  const legs = [];
  for (const side of [-1, 1]) {
    const hip = new THREE.Group(); hip.position.set(side * 0.1, 0.02, 0); root.add(hip);
    hip.add(new THREE.Mesh(loft([[0, 0, 0], [0, -0.22, 0.01], [0, -0.44, 0]], [0.095, 0.085, 0.065]), suit));
    const knee = new THREE.Group(); knee.position.set(0, -0.44, 0); hip.add(knee);
    knee.add(new THREE.Mesh(loft([[0, 0, 0], [0, -0.2, -0.01], [0, -0.42, 0]], [0.065, 0.06, 0.04]), suit));
    const ankle = new THREE.Group(); ankle.position.set(0, -0.42, 0); knee.add(ankle);
    const foot = new THREE.Mesh(loft([[0, 0, -0.03], [0, -0.06, 0.03], [0, -0.1, 0.1]], [0.045, 0.045, 0.035]), rubber); ankle.add(foot);
    const fin = new THREE.Mesh(finGeom(), finMat);
    fin.rotation.x = Math.PI / 2 + 1.15; fin.position.set(0, -0.08, 0.05);
    fin.rotation.set(-Math.PI / 2 - 0.35, 0, 0); fin.position.set(0, -0.1, 0.02);
    ankle.add(fin);
    legs.push({ hip, knee, ankle, side });
  }
  // arms: one relaxed, one holding the torch out in front and down
  const arms = [];
  for (const side of [-1, 1]) {
    const sh = new THREE.Group(); sh.position.set(side * 0.21, 0.56, 0); root.add(sh);
    sh.add(new THREE.Mesh(loft([[0, 0, 0], [0, -0.15, 0.01], [0, -0.29, 0]], [0.06, 0.055, 0.045]), suit));
    const el = new THREE.Group(); el.position.set(0, -0.29, 0); sh.add(el);
    el.add(new THREE.Mesh(loft([[0, 0, 0], [0, -0.13, 0.01], [0, -0.26, 0]], [0.045, 0.042, 0.032]), suit));
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.045, 16, 12).scale(0.8, 1.3, 0.6), rubber); hand.position.set(0, -0.3, 0); el.add(hand);
    arms.push({ sh, el, side, hand });
  }
  // torch in the right hand: body, bright lens
  const torch = new THREE.Group();
  const tb = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.024, 0.2, 16), steel); torch.add(tb);
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.026, 20), new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 6.4, 7) }));
  lens.rotation.x = -Math.PI / 2; lens.position.y = -0.101; torch.add(lens);
  torch.position.set(0, -0.33, 0.02);
  arms[1].el.add(torch);

  root.userData.torch = torch;
  // pose(t): treading water, a slow flutter kick, the torch arm sweeping a little
  root.userData.pose = (t) => {
    for (const L of legs) {
      const ph = t * 2.4 + (L.side > 0 ? Math.PI : 0);
      L.hip.rotation.x = -0.35 + 0.32 * Math.sin(ph);
      L.knee.rotation.x = 0.45 + 0.25 * Math.sin(ph - 0.9);
      L.ankle.rotation.x = 0.35 + 0.25 * Math.sin(ph - 1.6);
      L.hip.rotation.z = L.side * 0.08;
    }
    const [lA, rA] = arms;
    lA.sh.rotation.set(0.25 + 0.1 * Math.sin(t * 0.8), 0, -0.35); lA.el.rotation.set(-0.5, 0, 0);
    rA.sh.rotation.set(-0.9 + 0.12 * Math.sin(t * 0.5), 0, 0.28 + 0.05 * Math.sin(t * 0.37)); rA.el.rotation.set(-0.35, 0, 0);
  };
  root.userData.pose(0);
  return root;
}

// a soft additive beam (a cone along -y of its local frame) for a torch in murky water
export function torchBeam({ length = 22, radius = 3.2, color = [0.8, 0.9, 1.0] } = {}) {
  const g = new THREE.CylinderGeometry(radius, 0.03, length, 48, 32, true);
  g.translate(0, -length / 2, 0);
  const m = new THREE.ShaderMaterial({
    uniforms: { uCol: { value: new THREE.Color(...color) }, uI: { value: 1 }, uLen: { value: length } },
    vertexShader: `varying float vL; varying vec3 vN; varying vec3 vW;
      void main(){ vL = -position.y; vN = normalize(mat3(modelMatrix) * normal); vec4 w = modelMatrix * vec4(position,1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform vec3 uCol; uniform float uI, uLen; varying float vL; varying vec3 vN; varying vec3 vW;
      void main(){
        vec3 v = normalize(cameraPosition - vW);
        float f = abs(dot(normalize(vN), v));
        float core = pow(f, 3.0);
        float fall = exp(-vL / uLen * 4.0) * smoothstep(0.0, 0.4, vL) * (0.6 + 0.4 * exp(-vL * 0.6));
        gl_FragColor = vec4(uCol * core * fall * uI * 0.07, 1.0);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.userData.u = m.uniforms;
  return mesh;
}
