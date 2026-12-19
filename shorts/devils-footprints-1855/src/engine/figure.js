// The figure of superstition, shown only as a labelled SPECULATION: a tall, faceless, horned shape
// in a ragged cloak, meant to be glimpsed as a silhouette in fog, never examined.
import * as THREE from 'three';
import { mergeGeoms, rng } from './util.js';

export function makeFigure() {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: 0x050506, roughness: 1, metalness: 0 });
  const R = rng(66);
  // ragged cloak: a lathe silhouette (narrow shoulders, long fall) with a torn hem
  const prof = [[0.0, 2.02], [0.13, 2.0], [0.2, 1.93], [0.23, 1.8], [0.25, 1.5], [0.29, 1.0], [0.36, 0.45], [0.42, 0.06], [0.0, 0.06]].map(([r, y]) => new THREE.Vector2(r, y));
  const cloak = new THREE.LatheGeometry(prof, 48);
  const p = cloak.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const a = Math.atan2(z, x);
    if (y < 0.5) p.setY(i, y + (Math.sin(a * 7) * 0.5 + Math.sin(a * 17 + 1) * 0.5) * 0.05 * (0.5 - y) * 2 + 0.03);
    const fold = 1 + Math.sin(a * 11) * 0.03 * (1.4 - y);
    p.setX(i, x * fold); p.setZ(i, z * fold * 0.78);
  }
  cloak.computeVertexNormals();
  const body = new THREE.Mesh(cloak, mat); g.add(body);
  // long head, tilted slightly down
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.11, 24, 18), mat);
  head.scale.set(0.85, 1.35, 1.0); head.position.set(0, 2.17, 0.03); head.rotation.x = 0.25; g.add(head);
  const snout = new THREE.Mesh(new THREE.SphereGeometry(0.07, 18, 12), mat); snout.scale.set(0.8, 1.4, 1.1); snout.position.set(0, 2.06, 0.09); g.add(snout);
  // horns: tapered curved tubes sweeping back and up
  const horns = [];
  for (const s of [-1, 1]) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(s * 0.06, 2.27, 0.0), new THREE.Vector3(s * 0.16, 2.42, -0.05),
      new THREE.Vector3(s * 0.25, 2.55, -0.16), new THREE.Vector3(s * 0.27, 2.66, -0.32), new THREE.Vector3(s * 0.22, 2.7, -0.42)]);
    const tube = new THREE.TubeGeometry(curve, 40, 0.035, 10, false);
    const tp = tube.attributes.position;
    // taper toward the tip
    for (let i = 0; i < tp.count; i++) {
      const seg = Math.floor(i / 11) / 40;
      const c = curve.getPoint(seg);
      const v = new THREE.Vector3(tp.getX(i), tp.getY(i), tp.getZ(i)).sub(c).multiplyScalar(1 - seg * 0.9);
      tp.setXYZ(i, c.x + v.x, c.y + v.y, c.z + v.z);
    }
    tube.computeVertexNormals();
    horns.push(tube);
  }
  g.add(new THREE.Mesh(mergeGeoms(horns), mat));
  // long arms hanging inside the cloak's edge, thin fingers
  for (const s of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.95, 10), mat);
    arm.position.set(s * 0.27, 1.38, 0.04); arm.rotation.z = s * 0.06; g.add(arm);
    for (let f = 0; f < 4; f++) {
      const fg = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.008, 0.16 + R() * 0.05, 6), mat);
      fg.position.set(s * (0.29 + f * 0.008), 0.86, 0.03 + (f - 1.5) * 0.015); fg.rotation.z = s * 0.1; g.add(fg);
    }
  }
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = false; } });
  g.userData.head = head;
  return g;
}
