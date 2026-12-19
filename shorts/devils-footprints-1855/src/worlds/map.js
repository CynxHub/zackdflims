// A moonlit relief model of the Exe estuary and the South Devon coast, built from real
// coordinates, used to show the places named in The Times on 16 February 1855.
import * as THREE from 'three';
import { makeSky, makeFog } from '../engine/atmosphere.js';
import { fbm, clamp, smooth, lerp } from '../engine/util.js';

const LAT0 = 50.625, LON0 = -3.45;
const KX = 111.32 * Math.cos(LAT0 * Math.PI / 180), KZ = 110.57; // km per degree
export const ll = (lat, lon) => [(lon - LON0) * KX, -(lat - LAT0) * KZ]; // -> [x km (east), z km (south)]

// Places named in The Times report (16 Feb 1855)
export const TOWNS = [
  { name: 'Topsham', lat: 50.6837, lon: -3.4648, align: 'left' },
  { name: 'Lympstone', lat: 50.6487, lon: -3.4271, align: 'left' },
  { name: 'Exmouth', lat: 50.6197, lon: -3.4137, align: 'left' },
  { name: 'Dawlish', lat: 50.5806, lon: -3.4659, align: 'right' },
  { name: 'Teignmouth', lat: 50.5466, lon: -3.4961, align: 'right' },
];

// water: open sea south/east of the coast, plus the Exe and Teign estuaries (approximate outlines)
const SEA = [[50.40, -3.70], [50.515, -3.70], [50.519, -3.536], [50.536, -3.505], [50.542, -3.497], [50.548, -3.491], [50.566, -3.474], [50.581, -3.461],
  [50.592, -3.447], [50.598, -3.437], [50.606, -3.429], [50.611, -3.424], [50.613, -3.417], [50.612, -3.404], [50.607, -3.386], [50.612, -3.36], [50.618, -3.34],
  [50.626, -3.318], [50.64, -3.25], [50.40, -3.20]];
const EXE = [[50.606, -3.431], [50.611, -3.424], [50.613, -3.417], [50.62, -3.417], [50.631, -3.421], [50.648, -3.43], [50.667, -3.445], [50.683, -3.466],
  [50.70, -3.49], [50.704, -3.497], [50.70, -3.50], [50.684, -3.478], [50.665, -3.47], [50.644, -3.456], [50.628, -3.448], [50.616, -3.449], [50.608, -3.44]];
const TEIGN = [[50.542, -3.497], [50.548, -3.508], [50.551, -3.54], [50.546, -3.575], [50.538, -3.6], [50.534, -3.598], [50.538, -3.57], [50.538, -3.535], [50.536, -3.51]];
const polys = [SEA, EXE, TEIGN].map((p) => p.map(([la, lo]) => ll(la, lo)));

function inside(poly, x, z) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c;
  }
  return c;
}
function distToPolys(x, z) {
  let d = 1e9;
  for (const poly of polys) for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, az] = poly[j], [bx, bz] = poly[i];
    const vx = bx - ax, vz = bz - az, L = vx * vx + vz * vz || 1;
    const t = clamp(((x - ax) * vx + (z - az) * vz) / L);
    d = Math.min(d, Math.hypot(x - ax - vx * t, z - az - vz * t));
  }
  return d;
}
const isWater = (x, z) => polys.some((p) => inside(p, x, z));

export function buildMap() {
  const scene = new THREE.Scene();
  scene.fog = makeFog(0x141c28, 0.012, 0.05);
  const moonDir = new THREE.Vector3(-0.45, 0.5, -0.74).normalize();
  scene.userData.moonDir = moonDir;
  const sky = makeSky({ moonDir: moonDir.toArray(), horizon: 0x1a2434, cloud: 0.7 });
  scene.add(sky);
  scene.add(new THREE.HemisphereLight(0x3a4a68, 0x0a0c10, 0.9));
  const moon = new THREE.DirectionalLight(0xb3c4e6, 2.2);
  moon.position.copy(moonDir).multiplyScalar(40); moon.castShadow = true;
  moon.shadow.mapSize.set(2048, 2048);
  const c = moon.shadow.camera; c.left = -16; c.right = 16; c.top = 16; c.bottom = -16; c.near = 1; c.far = 100;
  moon.shadow.bias = -0.0005; moon.shadow.normalBias = 0.03;
  scene.add(moon, moon.target);

  const SIZE = 30, SEG = 560, VEX = 6; // km; vertical exaggeration
  const g = new THREE.PlaneGeometry(SIZE, SIZE * 1.1, SEG, Math.round(SEG * 1.1));
  g.rotateX(-Math.PI / 2);
  g.translate(0, 0, -2);
  const p = g.attributes.position;
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    const water = isWater(x, z);
    const dc = distToPolys(x, z);
    // continuous through the shoreline (signed distance), so the coast is smooth between grid points
    const shore = Math.min(dc * 0.06, 0.006);
    let h;
    if (water) h = -shore - smooth(dc / 1.2) * 0.03;
    else {
      // land climbs from the shore; Haldon hills rise to the west of the Exe
      const haldon = smooth((-x - 3) / 5) * smooth((z + 8) / 10) * 0.25;
      h = smooth(dc / 2.5) * (0.035 + fbm(x * 0.25 + 3, z * 0.25, 5) * 0.12 + haldon) + shore;
      h += Math.max(0, fbm(x * 1.4, z * 1.4, 3) - 0.55) * 0.02 * smooth(dc / 0.3);
    }
    p.setY(i, h * VEX);
    let r, gg, b;
    if (water) { r = 0.16; gg = 0.22; b = 0.3; }
    else {
      const woods = smooth((fbm(x * 0.9 + 11, z * 0.9, 4) - 0.6) / 0.08);
      const snow = 0.82 - woods * 0.45;
      r = snow * 0.9; gg = snow * 0.93; b = snow;
      const shore = smooth(1 - dc / 0.12);
      r = lerp(r, 0.5, shore * 0.4); gg = lerp(gg, 0.47, shore * 0.4); b = lerp(b, 0.43, shore * 0.4);
    }
    col.set([r, gg, b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  const land = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 }));
  land.receiveShadow = true; land.castShadow = true;
  scene.add(land);
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.MeshStandardMaterial({ color: 0x2a3c54, roughness: 0.5, emissive: 0x0a1320 }));
  sea.rotation.x = -Math.PI / 2; sea.position.y = 0.0; scene.add(sea);

  // town lights: small warm points standing just above the relief
  const towns = TOWNS.map((t) => {
    const [x, z] = ll(t.lat, t.lon);
    let y = 0; // sample the relief height near the town
    let best = 1e9;
    for (let i = 0; i < p.count; i += 1) {
      const dx = p.getX(i) - x, dz = p.getZ(i) - z;
      const d = dx * dx + dz * dz;
      if (d < best) { best = d; y = p.getY(i); }
    }
    const pos = new THREE.Vector3(x, Math.max(0, y) + 0.05, z);
    const glow = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 1.4, 0.5) }));
    glow.position.copy(pos); scene.add(glow);
    return { ...t, pos };
  });
  const world = { scene, towns, update() {}, reset() {} };
  world.update = (t) => { sky.material.uniforms.uTime.value = t; };
  return world;
}
