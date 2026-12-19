// The field world: an open snowfield on the edge of the village bounded by a Devon hedgebank and a
// stone wall, with a farm gate, a distant cottage and bare trees. Used for the long single-file
// trail (scene 2) and for the natural explanations (scene 5).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { makeSky, makeSnowfall, makeMist, makeFogBanks, makeFog } from '../engine/atmosphere.js';
import { makeGround, cottage, stoneWall, bareTree, lantern, lightPool } from '../engine/village.js';
import { makeTrail, printGeometry, padPrint, printMaterial, STRIDE } from '../engine/footprints.js';
import { makeBadger, makeMouse, hoofStamp } from '../engine/animals.js';
import { makePerson } from '../engine/human.js';
import { mats } from '../engine/materials.js';
import { rng, mergeGeoms, shadows, hash2 } from '../engine/util.js';
import { LOOKS } from './village.js';

function hedgebank(len, seed = 1) {
  // a Devon hedge: a stone-faced earth bank with shrubs and twigs on top, all under snow
  const g = new THREE.Group();
  const bank = new THREE.Mesh(new RoundedBoxGeometry(len, 1.4, 1.8, 4, 0.6), mats.snowCap());
  bank.position.y = 0.55; g.add(bank);
  const R = rng(seed);
  const twigGeoms = [];
  const up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < len * 7; i++) {
    const x = (R() - 0.5) * len, z = (R() - 0.5) * 0.9;
    const h = 0.6 + R() * 1.4;
    const dir = new THREE.Vector3((R() - 0.5) * 0.6, 1, (R() - 0.5) * 0.6).normalize();
    const c = new THREE.CylinderGeometry(0.004, 0.014, h, 4);
    c.translate(0, h / 2, 0); c.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, dir)); c.translate(x, 1.15, z);
    twigGeoms.push(c);
  }
  const twigs = new THREE.Mesh(mergeGeoms(twigGeoms), mats.bark());
  twigs.castShadow = true; g.add(twigs);
  shadows(g);
  return g;
}

function fiveBarGate() {
  const g = new THREE.Group();
  const wood = mats.wood(61, [0.36, 0.3, 0.24]);
  for (let i = 0; i < 5; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(3, 0.08, 0.05), wood); b.position.set(0, 0.25 + i * 0.25, 0); g.add(b); }
  const brace = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.08, 0.05), wood); brace.rotation.z = 0.33; brace.position.set(0, 0.75, 0.03); g.add(brace);
  for (const x of [-1.55, 1.55]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.6, 0.16), wood); p.position.set(x, 0.8, 0); g.add(p); }
  shadows(g);
  return g;
}

export function buildField() {
  const scene = new THREE.Scene();
  const world = { scene, anchors: {} };
  scene.fog = makeFog(0x1b2535, 0.05, 0.2);
  const moonDir = new THREE.Vector3(-0.55, 0.36, -0.75).normalize();
  scene.userData.moonDir = moonDir;
  const sky = makeSky({ moonDir: moonDir.toArray() });
  scene.add(sky);
  const hemi = new THREE.HemisphereLight(0x2a3a58, 0x0d1118, 0.75); scene.add(hemi);
  const moon = new THREE.DirectionalLight(0xa9bddf, 1.5);
  moon.castShadow = true; moon.shadow.mapSize.set(2048, 2048); moon.shadow.bias = -0.0003; moon.shadow.normalBias = 0.02;
  scene.add(moon, moon.target);
  world.shadowAt = (x, y, z, half = 6, dist = 30) => {
    moon.target.position.set(x, y, z);
    const kd = scene.userData.moonDir;
    moon.position.set(x + kd.x * dist, y + kd.y * dist, z + kd.z * dist);
    const c = moon.shadow.camera; c.left = -half; c.right = half; c.top = half; c.bottom = -half; c.near = 1; c.far = dist * 2.2;
    c.updateProjectionMatrix(); moon.target.updateMatrixWorld(); moon.updateMatrixWorld();
  };
  world.shadowAt(0, 0, 0);

  // the long trail: from the far hedge gap across the field, past the camera
  const trailPts = [[-1.5, 0, -60], [-0.6, 0, -30], [0.4, 0, -10], [0.1, 0, 4], [0.8, 0, 16]];
  const flats = [];
  for (let i = 0; i < trailPts.length - 1; i++) flats.push({ a: [trailPts[i][0], trailPts[i][2]], b: [trailPts[i + 1][0], trailPts[i + 1][2]], r: 0.7 });
  flats.push({ a: [14, -2], b: [26, -2], r: 1.5 });   // badger path
  flats.push({ a: [30, 4], b: [34, 4], r: 1.0 });     // mouse / thaw
  flats.push({ a: [-20, 8], b: [-14, 8], r: 1.5 });   // hoax
  const ground = makeGround({ size: 200, seg: 260, amp: 0.1, flats, center: [5, -20] });
  scene.add(ground);
  const hAt = ground.userData.heightAt;
  const trail = makeTrail(trailPts.map(([x, , z]) => [x, hAt(x, z), z]), { seed: 7, res: 26 });
  scene.add(trail); world.trail = trail;

  // boundaries
  const hb = hedgebank(60, 3); hb.position.set(-14, 0, -20); hb.rotation.y = Math.PI / 2; scene.add(hb);
  const hb2 = hedgebank(40, 4); hb2.position.set(-6, 0, -64); scene.add(hb2);
  const hb3 = hedgebank(30, 5); hb3.position.set(18, 0, -64); scene.add(hb3);
  const gate = fiveBarGate(); gate.position.set(-0.8, 0, -63.5); scene.add(gate);
  scene.add(stoneWall([12, 20], [12, -40], { h: 1.3, t: 0.55, seed: 71 }));
  const far = cottage({ w: 7, d: 5, h: 4, roof: 'thatch', seed: 77, lit: ['d0', 'u1'] });
  far.position.set(22, 0, -78); far.rotation.y = -0.3; scene.add(far);
  [[-22, -30], [-18, -50], [20, -46], [26, -20], [-24, -8], [8, -72], [30, 10], [-30, 14]].forEach(([x, z], i) => {
    const t = bareTree({ seed: 90 + i, height: 9 + (i % 3) * 2 }); t.position.set(x, hAt(x, z), z); t.rotation.y = i * 1.3; scene.add(t);
  });

  // badger and its track (fore and hind feet landing close together read as a single line)
  const badger = makeBadger(); scene.add(badger.root); world.badger = badger;
  const bPrints = new THREE.InstancedMesh(padPrint(0.03, 1), printMaterial(), 60);
  bPrints.receiveShadow = true;
  world.badgerTrack = { mesh: bPrints, path: [[14, -2], [26, -2.4]] };
  scene.add(bPrints);
  // mouse hops and the thaw demonstration
  const mouse = makeMouse(); scene.add(mouse.root); world.mouse = mouse;
  const mPrints = new THREE.InstancedMesh(padPrint(0.008, 2), printMaterial(), 40);
  const thawPrints = new THREE.InstancedMesh(printGeometry(30, 9), printMaterial(), 20);
  mPrints.receiveShadow = thawPrints.receiveShadow = true;
  bPrints.frustumCulled = mPrints.frustumCulled = thawPrints.frustumCulled = false;
  scene.add(mPrints, thawPrints);
  world.mouseTrack = { mesh: mPrints, thaw: thawPrints, start: new THREE.Vector3(30, hAt(30, 4), 4) };
  // hoaxer with a hoof stamp and a shuttered lantern
  const hoaxer = makePerson({ sex: 'm', seed: 31, age: 0.35, height: 1.72, coat: 0x15161a, trousers: 0x141414, hat: 'wideawake', hatColor: 0x0f0f10, scarf: 0x141414, beard: 'none', stubble: 0.9, hairHex: 0x1a1410 });
  scene.add(hoaxer.root); world.hoaxer = hoaxer;
  const stamp = hoofStamp(); scene.add(stamp); world.stamp = stamp;
  const lamp = lantern(); scene.add(lamp); world.lamp = lamp;
  const hoaxPrints = makeTrail([[-20, hAt(-20, 8), 8], [-14, hAt(-14, 8), 8.4]], { seed: 19, res: 24 });
  scene.add(hoaxPrints); world.hoaxPrints = hoaxPrints;

  // atmosphere
  const snow = makeSnowfall({ count: 12000, box: [24, 12, 24], speed: 0.7, size: 0.022, opacity: 0.75 });
  scene.add(snow); world.snow = snow;
  const mist = makeMist({ width: 140, depth: 160, layers: 3, color: 0x8193ad, opacity: 0.14, y0: 0.3, spacing: 0.8 });
  mist.position.set(0, 0, -20); scene.add(mist);
  const banks = makeFogBanks([[-3, 0, -40], [6, 0, -55], [-10, 0, -30], [20, 0, -30]], { color: 0x6f819c, opacity: 0.3, size: [24, 8] });
  scene.add(banks);

  world.setLook = (look) => {
    const L = LOOKS[look];
    scene.fog.color.set(L.fog); scene.fog.near = L.fogDensity; scene.fog.far = L.fogFalloff;
    const u = sky.material.uniforms;
    u.uTop.value.set(L.skyTop); u.uHorizon.value.set(L.skyHorizon); u.uGlow.value.set(L.skyGlow);
    u.uCloud.value = L.cloud; u.uStars.value = L.stars; u.uDawn.value = L.dawn; u.uMoonSize.value = L.moonSize;
    u.uFogColor.value.set(L.fog); u.uFogAmt.value = L.skyFog;
    moon.color.set(L.keyColor); moon.intensity = L.key;
    scene.userData.moonDir = L.keyDir ? new THREE.Vector3(...L.keyDir).normalize() : moonDir;
    hemi.color.set(L.hemiSky); hemi.groundColor.set(L.hemiGround); hemi.intensity = L.hemi;
    mist.userData.mats.forEach((m) => { m.uniforms.uColor.value.set(L.mist); m.uniforms.uOpacity.value = L.mistOpacity; });
  };
  world.reset = () => {
    badger.root.visible = false; mouse.root.visible = false; hoaxer.root.visible = false; stamp.visible = false; lamp.visible = false;
    if (lamp.userData.light) lamp.userData.light.visible = false;
    bPrints.count = 0; mPrints.count = 0; thawPrints.count = 0; hoaxPrints.visible = false;
    snow.visible = true; trail.visible = true;
  };
  world.update = (t) => { sky.material.uniforms.uTime.value = t; snow.userData.set(t); mist.userData.set(t); banks.userData.set(t); };
  world.heightAt = hAt;
  world.setLook('dawn');
  return world;
}
