// The village world: one snowbound street (night or dawn) plus a walled yard used for the
// "where they were found" shots: an outbuilding roof, a chained gate and a 14-foot wall.
import * as THREE from 'three';
import { makeSky, makeSnowfall, makeMist, makeFogBanks, makeFog } from '../engine/atmosphere.js';
import { makeGround, cottage, stoneWall, gatePier, lockedGate, churchTower, churchNave, bareTree, yew, lantern, barrel, woodpile, chimneySmoke, lightPool } from '../engine/village.js';
import { makeTrail, heroPrint, printGeometry, printMaterial, STRIDE } from '../engine/footprints.js';
import { makePerson } from '../engine/human.js';
import { makeFigure } from '../engine/figure.js';
import { mats } from '../engine/materials.js';
import { rng, shadows, lerp } from '../engine/util.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export const YARD = new THREE.Vector3(60, 0, 0); // origin of the walled yard set

export function buildVillage() {
  const scene = new THREE.Scene();
  const world = { scene, actors: {}, anchors: {} };
  scene.fog = makeFog(0x1b2535, 0.05, 0.22);
  const moonDir = new THREE.Vector3(0.3, 0.5, -0.81).normalize(); // moon low over the church end of the street
  scene.userData.moonDir = moonDir;
  const sky = makeSky({ moonDir: moonDir.toArray() });
  scene.add(sky); world.sky = sky;

  // ---------- lights ----------
  const hemi = new THREE.HemisphereLight(0x2a3a58, 0x0d1118, 0.75); scene.add(hemi);
  const moon = new THREE.DirectionalLight(0xa9bddf, 1.5);
  moon.castShadow = true;
  moon.shadow.mapSize.set(2048, 2048);
  moon.shadow.bias = -0.0003; moon.shadow.normalBias = 0.02; moon.shadow.radius = 3;
  scene.add(moon, moon.target);
  world.moon = moon; world.hemi = hemi;
  // fit the moon's shadow camera around a point of interest
  world.shadowAt = (x, y, z, half = 8, dist = 40) => {
    moon.target.position.set(x, y, z);
    const kd = scene.userData.moonDir;
    moon.position.set(x + kd.x * dist, y + kd.y * dist, z + kd.z * dist);
    const c = moon.shadow.camera;
    c.left = -half; c.right = half; c.top = half; c.bottom = -half; c.near = 1; c.far = dist * 2.2;
    c.updateProjectionMatrix();
    moon.target.updateMatrixWorld(); moon.updateMatrixWorld();
  };
  world.shadowAt(0, 0, 0);

  // ---------- ground with flattened corridors where prints run ----------
  const streetTrail = [[0.35, 0, 26], [0.2, 0, 10], [0.45, 0, 2], [0.1, 0, -12], [0.5, 0, -30], [0.2, 0, -58]];
  const flats = [];
  for (let i = 0; i < streetTrail.length - 1; i++) flats.push({ a: [streetTrail[i][0], streetTrail[i][2]], b: [streetTrail[i + 1][0], streetTrail[i + 1][2]], r: 0.6 });
  // yard corridors
  const Y = YARD;
  const yardTrail = [[Y.x - 8, 0, Y.z + 6], [Y.x - 2.5, 0, Y.z + 3.2], [Y.x + 1.5, 0, Y.z + 1.2], [Y.x + 5.2, 0, Y.z - 0.4]];
  for (let i = 0; i < yardTrail.length - 1; i++) flats.push({ a: [yardTrail[i][0], yardTrail[i][2]], b: [yardTrail[i + 1][0], yardTrail[i + 1][2]], r: 0.8 });
  flats.push({ a: [Y.x + 6.5, Y.z - 1.5], b: [Y.x + 14, Y.z - 6], r: 0.9 });     // beyond the wall
  flats.push({ a: [Y.x - 9, Y.z - 6], b: [Y.x - 9, Y.z - 14], r: 0.9 });          // beyond the gate
  flats.push({ a: [Y.x - 3, Y.z + 6], b: [Y.x - 0.5, Y.z + 9], r: 1.0 });         // examined prints
  const ground = makeGround({ size: 220, seg: 300, amp: 0.07, flats, center: [30, -10] });
  scene.add(ground);
  const hAt = ground.userData.heightAt;
  world.heightAt = hAt;

  // ---------- the street ----------
  const R = rng(7);
  const left = [
    { z: 5, w: 7.5, roof: 'thatch', walls: 'plaster', lit: [], seed: 3 },
    { z: -5, w: 6.5, roof: 'thatch', walls: 'pink', lit: ['u0'], seed: 4 },
    { z: -14.5, w: 8, roof: 'slate', walls: 'stone', lit: [], seed: 5 },
    { z: -25, w: 7, roof: 'thatch', walls: 'plaster', lit: ['d0'], seed: 6 },
    { z: -35, w: 7.5, roof: 'thatch', walls: 'plaster', lit: [], seed: 7 },
    { z: -46, w: 6, roof: 'slate', walls: 'stone', lit: [], seed: 8 },
  ];
  const right = [
    { z: 1, w: 7, roof: 'thatch', walls: 'plaster', lit: [], seed: 13, door: -0.2 },
    { z: -9, w: 7.5, roof: 'slate', walls: 'stone', lit: [], seed: 14 },
    { z: -19.5, w: 6.5, roof: 'thatch', walls: 'pink', lit: ['u1'], seed: 15 },
    { z: -30, w: 8, roof: 'thatch', walls: 'plaster', lit: [], seed: 16 },
    { z: -41, w: 7, roof: 'slate', walls: 'stone', lit: ['d1'], seed: 17 },
  ];
  const cottages = [];
  for (const [side, list] of [[-1, left], [1, right]]) {
    for (const c of list) {
      const d = 5;
      const ct = cottage({ ...c, d, h: c.roof === 'slate' ? 4.6 : 4.0, door: c.door ?? (R() - 0.5) * 0.6 });
      ct.rotation.y = side < 0 ? Math.PI / 2 : -Math.PI / 2;
      ct.position.set(side * (5.2 + d / 2), hAt(side * 7.7, c.z), c.z);
      scene.add(ct);
      cottages.push(ct);
      // front garden wall with a gap at the door
      const wallX = side * 4.3;
      const doorZ = c.z + side * (ct.userData.door.position.x);
      const gw = c.w / 2;
      scene.add(stoneWall([wallX, c.z - gw * side], [wallX, doorZ - 0.9 * side], { h: 0.95, t: 0.45, seed: c.seed, red: 0.6 }));
      scene.add(stoneWall([wallX, doorZ + 0.9 * side], [wallX, c.z + gw * side], { h: 0.95, t: 0.45, seed: c.seed + 1, red: 0.6 }));
      // chimney smoke from a couple of houses
      if (c.seed === 4 || c.seed === 15) {
        const sm = chimneySmoke(); sm.position.copy(ct.localToWorld(ct.userData.chimneyTop.clone())); scene.add(sm);
        (world.smokes ||= []).push(sm);
      }
      // warm light pools under lit windows
      ct.userData.windows.forEach((w) => {
        if (w.userData.glass.emissiveIntensity > 0) {
          const wp = w.getWorldPosition(new THREE.Vector3());
          const lp = lightPool(1.6, 0xff9a4a, 0.35);
          lp.position.set(wp.x - side * 1.0, hAt(wp.x - side * 1.0, wp.z) + 0.02, wp.z);
          scene.add(lp);
        }
      });
    }
  }
  world.cottages = cottages;
  world.doorCottage = cottages[left.length]; // right side, z = 1
  {
    const dc = world.doorCottage; dc.updateMatrixWorld(true);
    const door = dc.userData.door;
    world.anchors.door = door.getWorldPosition(new THREE.Vector3());
    world.anchors.doorOut = new THREE.Vector3(-1, 0, 0); // the door faces the street (-x)
    // warm light from inside, spilling out as the door opens
    const inLight = new THREE.PointLight(0xff9a50, 0, 7, 1.5);
    inLight.position.copy(world.anchors.door).add(new THREE.Vector3(0.7, 1.3, 0)); scene.add(inLight);
    const pool = lightPool(2.2, 0xff9a50, 0); pool.position.copy(world.anchors.door).add(new THREE.Vector3(-1.3, 0.03, 0)); scene.add(pool);
    world.doorLight = inLight; world.doorPool = pool;
  }
  // props
  const b1 = barrel(3); b1.position.set(-4.0, 0, -9.6); scene.add(b1);
  const wp = woodpile(4); wp.position.set(4.0, 0, -15); wp.rotation.y = Math.PI / 2; scene.add(wp);
  // church at the head of the street
  const tower = churchTower({ s: 1 }); tower.position.set(2, 0.6, -66); scene.add(tower);
  const nave = churchNave(); nave.position.set(2, 0.6, -80); scene.add(nave);
  for (const [x, z, s] of [[-6, -62, 21], [9, -60, 22], [-9, -70, 23], [12, -70, 24]]) { const y = yew({ seed: s, height: 6 + (s % 3) }); y.position.set(x, 0, z); scene.add(y); }
  // trees
  const treeSpots = [[-11, 12], [12, 8], [-13, -9], [13.5, -14], [-12, -30], [14, -36], [-14, -50], [13, -52], [-20, 0], [21, -22], [-24, -40], [25, 4]];
  treeSpots.forEach(([x, z], i) => { const t = bareTree({ seed: 30 + i, height: 9 + (i % 4) * 1.5 }); t.position.set(x, hAt(x, z), z); t.rotation.y = i; scene.add(t); });
  // the trail down the street + the hero print the film opens on
  const pts = streetTrail.map(([x, , z]) => [x, hAt(x, z), z]);
  const trail = makeTrail(pts, { seed: 2, res: 30 });
  scene.add(trail);
  world.streetTrail = trail;
  const hero = heroPrint(5);
  const hp = trail.userData.prints[Math.round((26 - 4.5) / STRIDE)];
  hero.position.set(hp.pos.x, hp.pos.y + 0.0005, hp.pos.z); hero.rotation.y = hp.heading;
  scene.add(hero);
  // the close-up sees the hero print's neighbours too: swap those instances for dense meshes
  {
    const hi = Math.round((26 - 4.5) / STRIDE);
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let k = hi - 3; k <= hi + 4; k++) {
      trail.setMatrixAt(k, zero);
      if (k === hi) continue;
      const q = trail.userData.prints[k];
      const m = new THREE.Mesh(printGeometry(130, 2 + k % 3, 0.26), printMaterial());
      m.position.set(q.pos.x, q.pos.y, q.pos.z); m.rotation.y = q.heading; m.receiveShadow = true;
      scene.add(m);
    }
    trail.instanceMatrix.needsUpdate = true;
  }
  world.anchors.hero = hero.position.clone();
  {
    const d = world.anchors.door;
    const branch = [[0.4, 0, 9.5], [2.6, 0, 5.2], [d.x - 0.75, 0, d.z + 0.5], [d.x - 0.8, 0, d.z - 0.6], [2.4, 0, -3.5], [0.6, 0, -8]];
    world.doorTrail = makeTrail(branch.map(([x, , z]) => [x, hAt(x, z), z]), { seed: 6, res: 26 });
    scene.add(world.doorTrail);
  }
  world.anchors.heroHeading = hp.heading;

  // ---------- the walled yard ----------
  const yard = new THREE.Group(); yard.position.copy(Y); scene.add(yard);
  // farmhouse behind
  const fh = cottage({ w: 9, d: 5.5, h: 4.4, roof: 'thatch', walls: 'plaster', seed: 21, lit: ['d1'], door: 0.35 });
  fh.position.set(-1, 0, -9); yard.add(fh);
  // lean-to outbuilding with a low roof the prints cross
  const shed = new THREE.Group(); shed.position.set(-1.0, 0, 3.4); yard.add(shed);
  const shedW = 5.5, shedD = 3.2, shedH = 2.3;
  const sw = new THREE.Mesh(new THREE.BoxGeometry(shedW, shedH, shedD), mats.stone(31, 0.8)); sw.position.y = shedH / 2; shed.add(sw);
  const pitch = 0.5;
  const slabLen = shedD / 2 / Math.cos(pitch) + 0.45;
  const roofParts = [];
  for (const s of [-1, 1]) {
    const roof = new THREE.Mesh(new RoundedBoxGeometry(shedW + 0.5, 0.12, slabLen, 2, 0.03), mats.slate());
    roof.rotation.x = s * pitch; roof.position.set(0, shedH + Math.sin(pitch) * slabLen / 2 - 0.05, s * (Math.cos(pitch) * slabLen / 2 - 0.1)); shed.add(roof);
    const snow = new THREE.Mesh(new RoundedBoxGeometry(shedW + 0.45, 0.16, slabLen * 0.97, 3, 0.07), mats.snowCap());
    snow.rotation.x = s * pitch;
    const n = new THREE.Vector3(0, Math.cos(pitch), s * Math.sin(pitch));
    snow.position.copy(roof.position).addScaledVector(n, 0.13); shed.add(snow);
    roofParts.push({ snow, n, s });
  }
  shadows(shed);
  // prints across the shed roof: up one slope, over the ridge, down the other
  {
    const top = 0.08;
    const roofPts = [];
    for (const { snow, n, s } of roofParts) {
      const c = snow.position.clone().addScaledVector(n, top);
      const along = new THREE.Vector3(0, -Math.sin(pitch) * s, Math.cos(pitch) * s).normalize(); // down-slope direction (in the roof plane)
      const a = c.clone().addScaledVector(along, slabLen * 0.42);
      const b = c.clone().addScaledVector(along, -slabLen * 0.45);
      const tr = makeTrail([[a.x - 0.6 * s, a.y, a.z], [b.x - 0.1 * s, b.y, b.z]].map((p) => p), { seed: 40 + s, res: 22, surfaceNormal: n });
      shed.add(tr);
      roofPts.push(tr);
    }
    world.roofTrails = roofPts;
  }
  world.anchors.shed = new THREE.Vector3().copy(Y).add(new THREE.Vector3(-1, 0, 3.4));
  world.anchors.shedRidgeY = shedH + Math.sin(pitch) * slabLen - 0.05;
  // the 14-foot wall (about 4.3 m) on the yard's east side, the trail meets it and resumes beyond
  const bigWall = stoneWall([6, 3.5], [6, -9], { h: 4.3, t: 0.7, seed: 33, red: 0.55 });
  yard.add(bigWall);
  world.anchors.bigWall = new THREE.Vector3(Y.x + 6, 0, Y.z);
  // garden walls (lower) enclosing the yard on the west, with the chained gate
  yard.add(stoneWall([-12, 4], [-10.2, 4], { h: 1.9, t: 0.5, seed: 34 }));
  yard.add(stoneWall([-7.8, 4], [-3.5, 4], { h: 1.9, t: 0.5, seed: 35 }));
  yard.add(stoneWall([-12, 4], [-12, -14], { h: 1.9, t: 0.5, seed: 36 }));
  const gate = lockedGate({ w: 1.6, h: 1.75 });
  gate.position.set(-9, 0, 4); yard.add(gate);
  world.anchors.gate = new THREE.Vector3(Y.x - 9, 0, Y.z + 4);
  yard.updateMatrixWorld(true);
  world.anchors.lock = gate.userData.lock.getWorldPosition(new THREE.Vector3());
  // trees and props in the yard
  for (const [x, z, s] of [[-14, -4, 51], [10, -12, 52], [12, 6, 53], [-6, -16, 54]]) { const t = bareTree({ seed: s, height: 10 }); t.position.set(x, 0, z); yard.add(t); }
  const b2 = barrel(9); b2.position.set(2.4, 0, 1.6); yard.add(b2);
  const wp2 = woodpile(10); wp2.position.set(-4, 0, -4.5); yard.add(wp2);
  // trails in the yard
  const yt = (arr, seed, opts = {}) => { const t = makeTrail(arr.map(([x, , z]) => [x, hAt(x, z), z]), { seed, res: 26, ...opts }); scene.add(t); return t; };
  world.yardTrail = yt(yardTrail, 11);
  world.beyondWall = yt([[Y.x + 6.7, 0, Y.z - 0.9], [Y.x + 10, 0, Y.z - 3.2], [Y.x + 14, 0, Y.z - 6]], 12);
  world.beyondGate = yt([[Y.x - 9.2, 0, Y.z + 3.2], [Y.x - 9.0, 0, Y.z - 2], [Y.x - 8.6, 0, Y.z - 7], [Y.x - 9, 0, Y.z - 14]], 13);
  world.examined = yt([[Y.x - 3.2, 0, Y.z + 10], [Y.x - 2.0, 0, Y.z + 7.5], [Y.x - 0.6, 0, Y.z + 5.2]], 14);

  // ---------- atmosphere ----------
  const snow = makeSnowfall({ count: 16000, box: [26, 14, 26], speed: 0.8, size: 0.022, opacity: 0.8 });
  scene.add(snow); world.snow = snow;
  const mist = makeMist({ width: 140, depth: 160, layers: 3, color: 0x8496b0, opacity: 0.12, y0: 0.25, spacing: 0.7 });
  mist.position.set(10, 0, -20); scene.add(mist); world.mist = mist;
  const banks = makeFogBanks([[-2, 0, -40], [4, 0, -52], [-5, 0, -26], [62, 0, -14], [52, 0, -10], [72, 0, -8]], { color: 0x6f819c, opacity: 0.28, size: [22, 8] });
  scene.add(banks); world.banks = banks;

  // ---------- actors ----------
  const farmer = makePerson({ sex: 'm', seed: 21, age: 0.55, height: 1.74, beard: 'chops', hairHex: 0x4a3a2c, hairColor: [0.3, 0.23, 0.17],
    coat: 0x3b2c22, scarf: 0x5d2420, hat: 'wideawake', hatColor: 0x1e1b18, skin: [0.78, 0.58, 0.48], shape: { nose: 1.1, jaw: 1.1, wide: 1.02 } });
  const wife = makePerson({ sex: 'f', seed: 22, age: 0.45, height: 1.6, hair: 'short', hairHex: 0x3a2a20, dress: 0x2a2630, shawl: 0x4a1f1c, hood: true, cap: false,
    skin: [0.82, 0.64, 0.55], shape: { wide: 0.95, nose: 0.92, lips: 1.15, jaw: 0.85, browThick: 0.8 } });
  const labourer = makePerson({ sex: 'm', seed: 23, age: 0.3, height: 1.7, smock: true, beard: 'none', stubble: 0.8, hairHex: 0x2a1d14,
    hat: 'cap', hatColor: 0x2b2620, scarf: 0x2e3a4a, skin: [0.8, 0.6, 0.5], shape: { nose: 0.95, wide: 0.98 } });
  const elder = makePerson({ sex: 'm', seed: 24, age: 0.85, height: 1.68, beard: 'fringe', hairHex: 0xc8c4bc, hairColor: [0.75, 0.73, 0.7],
    coat: 0x23262b, scarf: 0x3d3a36, hat: 'top', hatColor: 0x141414, skin: [0.8, 0.62, 0.55], shape: { nose: 1.15, wide: 1.0, jaw: 0.95 } });
  for (const p of [farmer, wife, labourer, elder]) { p.root.visible = false; scene.add(p.root); }
  world.actors = { farmer, wife, labourer, elder };
  const lamp = lantern(); scene.add(lamp); lamp.visible = false; world.lamp = lamp;
  const lamp2 = lantern(); scene.add(lamp2); lamp2.visible = false; world.lamp2 = lamp2;
  // the speculative figure (scene 4, labelled SPECULATION on screen)
  const figure = makeFigure(); figure.visible = false; scene.add(figure); world.figure = figure;
  world.extra = [figure];

  // ---------- look presets ----------
  world.setLook = (look) => {
    const L = LOOKS[look];
    world.look = look;
    scene.fog.color.set(L.fog); scene.fog.near = L.fogDensity; scene.fog.far = L.fogFalloff;
    const u = sky.material.uniforms;
    u.uTop.value.set(L.skyTop); u.uHorizon.value.set(L.skyHorizon); u.uGlow.value.set(L.skyGlow);
    u.uCloud.value = L.cloud; u.uStars.value = L.stars; u.uDawn.value = L.dawn; u.uMoonSize.value = L.moonSize;
    u.uFogColor.value.set(L.fog); u.uFogAmt.value = L.skyFog;
    moon.color.set(L.keyColor); moon.intensity = L.key;
    scene.userData.moonDir = L.keyDir ? new THREE.Vector3(...L.keyDir).normalize() : moonDir;
    hemi.color.set(L.hemiSky); hemi.groundColor.set(L.hemiGround); hemi.intensity = L.hemi;
    mist.userData.mats.forEach((m) => { m.uniforms.uColor.value.set(L.mist); m.uniforms.uOpacity.value = L.mistOpacity; });
    cottages.forEach((c) => c.userData.windows.forEach((w) => { const g = w.userData.glass; if (g.emissiveMap) g.emissiveIntensity = L.windows; }));
  };
  world.reset = () => {
    for (const k in world.actors) world.actors[k].root.visible = false;
    world.lamp.visible = false; world.lamp2.visible = false;
    if (world.lamp.userData.light) world.lamp.userData.light.visible = false;
    if (world.lamp2.userData.light) world.lamp2.userData.light.visible = false;
    if (world.extra) world.extra.forEach((o) => (o.visible = false));
    snow.visible = true; mist.visible = true;
    trail.count = trail.userData.prints.length;
  };
  world.update = (t) => {
    sky.material.uniforms.uTime.value = t;
    snow.userData.set(t); mist.userData.set(t); banks.userData.set(t);
    (world.smokes || []).forEach((s) => s.userData.set(t));
  };
  world.setLook('night');
  return world;
}

export const LOOKS = {
  night: {
    fog: 0x1b2535, fogDensity: 0.045, fogFalloff: 0.2, skyTop: 0x04070d, skyHorizon: 0x1f2b3d, skyGlow: 0x5f7596, cloud: 0.65, stars: 0.6, dawn: 0, moonSize: 0.02, skyFog: 0.5,
    keyColor: 0xa6bbe0, key: 1.6, hemiSky: 0x2a3a58, hemiGround: 0x0d1118, hemi: 0.7, mist: 0x8193ad, mistOpacity: 0.12, windows: 1.6,
  },
  deepnight: {
    fog: 0x121a26, fogDensity: 0.07, fogFalloff: 0.16, skyTop: 0x030509, skyHorizon: 0x151e2c, skyGlow: 0x4a5d7a, cloud: 0.8, stars: 0.2, dawn: 0, moonSize: 0.02, skyFog: 0.7,
    keyColor: 0x9fb2d6, key: 1.1, hemiSky: 0x1d2a40, hemiGround: 0x0a0d12, hemi: 0.55, mist: 0x6d7f99, mistOpacity: 0.2, windows: 0.0,
  },
  dawn: { // the blue hour before sunrise: lanterns still lit
    fog: 0x334055, fogDensity: 0.03, fogFalloff: 0.16, skyTop: 0x1b2638, skyHorizon: 0x56627a, skyGlow: 0x8a8aa0, cloud: 0.85, stars: 0.05, dawn: 0.35, moonSize: 0.0, skyFog: 0.45,
    keyColor: 0xaab8d4, key: 0.8, keyDir: [-0.7, 0.5, 0.5], hemiSky: 0x5d6d8c, hemiGround: 0x262c38, hemi: 1.15, mist: 0x7d8aa2, mistOpacity: 0.13, windows: 1.4,
  },
};
