// Shared set-building pieces: walls with openings, rooms with skirting and coving, lights with sane shadow settings.
import * as THREE from 'three';
import { rbox, mesh, std, texMat } from '../assets/props.js';

/** a wall in the XY plane facing +Z, x from 0 to w, y from 0 to h, with rectangular holes {x, y, w, h} */
export function wallGeo(w, h, holes = []) {
  const s = new THREE.Shape();
  s.moveTo(0, 0); s.lineTo(w, 0); s.lineTo(w, h); s.lineTo(0, h); s.lineTo(0, 0);
  for (const o of holes) {
    const p = new THREE.Path();
    p.moveTo(o.x, o.y); p.lineTo(o.x, o.y + o.h); p.lineTo(o.x + o.w, o.y + o.h); p.lineTo(o.x + o.w, o.y); p.lineTo(o.x, o.y);
    s.holes.push(p);
  }
  const g = new THREE.ShapeGeometry(s);
  return g; // uv = metres
}

/** a box room centred on x/z with the floor at y = 0. holes: {back, left, right, front} lists of {x, y, w, h} measured along each wall */
export function room({ w, d, h, wall, floor, ceiling = std(0xd8d2c4, 0.95), skirting = std(0xe4dfd2, 0.5), holes = {}, wallTile = 0.53, floorTile = 1.2, skip = [] }) {
  const g = new THREE.Group();
  const wm = wall.isMaterial ? wall : texMat(wall, [1 / wallTile, 1 / wallTile], { roughness: 0.9 });
  const sides = {
    back: { len: w, pos: [-w / 2, 0, -d / 2], rot: 0 },
    front: { len: w, pos: [w / 2, 0, d / 2], rot: Math.PI },
    left: { len: d, pos: [-w / 2, 0, d / 2], rot: Math.PI / 2 },
    right: { len: d, pos: [w / 2, 0, -d / 2], rot: -Math.PI / 2 },
  };
  for (const [k, sd] of Object.entries(sides)) {
    if (skip.includes(k)) continue;
    const m = mesh(wallGeo(sd.len, h, holes[k] || []), wm, { pos: sd.pos, rot: [0, sd.rot, 0], cast: true });
    m.name = 'wall_' + k;
    g.add(m);
    // skirting board and coving along the wall, broken at door openings that reach the floor
    const doors = (holes[k] || []).filter(o => o.y < 0.05).sort((a, b) => a.x - b.x);
    let x0 = 0;
    const runs = [];
    for (const o of doors) { runs.push([x0, o.x]); x0 = o.x + o.w; }
    runs.push([x0, sd.len]);
    const grp = new THREE.Group(); grp.position.set(...sd.pos); grp.rotation.y = sd.rot; g.add(grp);
    for (const [a, b] of runs) if (b - a > 0.02) grp.add(mesh(rbox(b - a, 0.12, 0.02, 0.004), skirting, { pos: [(a + b) / 2, 0.06, 0.01] }));
    const cv = new THREE.CylinderGeometry(0.05, 0.05, sd.len, 6, 1, false, 0, Math.PI / 2);
    grp.add(mesh(cv, ceiling, { pos: [sd.len / 2, h - 0.05, 0.0], rot: [0, 0, Math.PI / 2], cast: false }));
  }
  const fm = floor.isMaterial ? floor : texMat(floor, [w / floorTile, d / floorTile], { roughness: 0.95 });
  g.add(mesh(new THREE.PlaneGeometry(w, d), fm, { rot: [-Math.PI / 2, 0, 0], cast: false, name: 'floor' }));
  g.add(mesh(new THREE.PlaneGeometry(w, d), ceiling, { pos: [0, h, 0], rot: [Math.PI / 2, 0, 0], cast: false, name: 'ceiling' }));
  return g;
}

/** a spotlight with soft shadows sized for interiors */
export function spot(color, intensity, pos, target, { angle = 0.7, penumbra = 0.8, decay = 2, distance = 0, shadow = true, map = 1024, bias = -0.0004, near = 0.1 } = {}) {
  const l = new THREE.SpotLight(color, intensity, distance, angle, penumbra, decay);
  l.position.set(...pos); l.target.position.set(...target);
  if (shadow) {
    l.castShadow = true; l.shadow.mapSize.set(map, map); l.shadow.bias = bias; l.shadow.normalBias = 0.02;
    l.shadow.camera.near = near; l.shadow.radius = 4;
  }
  return l;
}
export function point(color, intensity, pos, { decay = 2, distance = 0, shadow = false, map = 512, bias = -0.002 } = {}) {
  const l = new THREE.PointLight(color, intensity, distance, decay);
  l.position.set(...pos);
  if (shadow) { l.castShadow = true; l.shadow.mapSize.set(map, map); l.shadow.bias = bias; l.shadow.normalBias = 0.02; l.shadow.radius = 3; }
  return l;
}

/** a simple image-based light for an interior: a dim room shell with a few emissive panels where the light sources are */
export function interiorEnv(engine, panels = [], base = 0x0a0a0c) {
  return engine.envFrom(s => {
    s.add(new THREE.Mesh(new THREE.BoxGeometry(8, 5, 8), new THREE.MeshBasicMaterial({ color: base, side: THREE.BackSide })));
    for (const p of panels) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(p.w || 1, p.h || 1), new THREE.MeshBasicMaterial({ color: p.color, side: THREE.DoubleSide }));
      m.position.set(...p.pos); m.lookAt(0, 1, 0); s.add(m);
    }
  });
}

/** animation helpers for a whole set: things with userData.update(t) get called */
export function updateAll(root, t, extra) {
  root.traverse(o => { if (o.userData && o.userData.update) o.userData.update(t, extra); });
}
