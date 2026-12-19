// The girls' bedroom: two single beds, a chest of drawers, wardrobe, curtained window with moonlight, a bedside lamp.
// Used for the moving furniture (scene 2) and the recording session with the investigators (scene 3).
import * as THREE from 'three';
import * as TX from '../assets/textures.js';
import * as PR from '../assets/props.js';
import { rbox, mesh, std, texMat, cushion } from '../assets/props.js';
import { room, spot, point, interiorEnv } from './common.js';
import { beam, dust, halo } from '../assets/fx.js';
import { POSES } from '../assets/human.js';
import { seat, stand, compose, idle, talk, aim } from '../anim.js';
import { smooth, clamp } from '../core/util.js';

/** lift a draped sheet over legs and bodies: bumps [{x, z, rx, rz, h}] in the sheet's local space */
function bump(geo, bumps) {
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let y = p.getY(i);
    const x = p.getX(i), z = p.getZ(i);
    let lift = 0;
    for (const b of bumps) lift = Math.max(lift, b.h * Math.exp(-((x - b.x) ** 2) / (b.rx * b.rx) - ((z - b.z) ** 2) / (b.rz * b.rz)));
    if (y > -0.02) y += lift; else y += lift * 0.4;
    p.setY(i, y);
  }
  geo.computeVertexNormals();
  return geo;
}

function tableLamp() {
  const g = new THREE.Group();
  const pts = [[0, 0], [0.07, 0], [0.075, 0.01], [0.05, 0.03], [0.065, 0.12], [0.04, 0.2], [0.012, 0.23], [0.012, 0.3], [0, 0.3]].map(([x, y]) => new THREE.Vector2(x, y));
  g.add(mesh(new THREE.LatheGeometry(pts, 24), std(0x8a5a3a, 0.25), {}));
  const shade = new THREE.MeshStandardMaterial({ color: 0xe8d0a0, roughness: 0.9, side: THREE.DoubleSide, emissive: 0xffb060, emissiveIntensity: 0.6 });
  g.add(mesh(new THREE.CylinderGeometry(0.09, 0.14, 0.18, 32, 1, true), shade, { pos: [0, 0.36, 0], cast: false }));
  g.userData = { shade, bulb: new THREE.Vector3(0, 0.33, 0) };
  return g;
}

export async function buildBedroom(engine, chars) {
  const scene = new THREE.Scene();
  const W = 3.6, Dp = 3.4, Hh = 2.4;
  const winZ = 0.1;
  const r = room({
    w: W, d: Dp, h: Hh, wall: TX.wallpaper('pastel'), floor: TX.carpet('plain'), wallTile: 0.6, floorTile: 0.9,
    holes: { left: [{ x: Dp / 2 - winZ - 0.6, y: 0.95, w: 1.2, h: 1.1 }], front: [{ x: W / 2 - 0.9 - 0.4, y: 0, w: 0.8, h: 2.0 }] },
  });
  scene.add(r);
  // window on the left wall
  const win = PR.interiorWindow({ w: 1.2, h: 1.1, curtains: 'floral', open: 0.55, night: 0x0c1830 });
  win.position.set(-W / 2 + 0.02, 1.5, winZ); win.rotation.y = Math.PI / 2;
  scene.add(win);
  // door (ajar) on the front wall, the landing light beyond
  const door = PR.panelDoor({ w: 0.8 });
  door.position.set(1.3, 0, Dp / 2); door.rotation.y = Math.PI;
  door.userData.leaf.rotation.y = -0.1;
  scene.add(door);
  scene.add(mesh(new THREE.PlaneGeometry(1.4, 2.4), new THREE.MeshBasicMaterial({ color: 0x3a2412 }), { pos: [0.9, 1.2, Dp / 2 + 0.6], rot: [0, Math.PI, 0], cast: false }));

  // beds
  const bed1 = PR.bed({ spread: 'candlewick' }), bed2 = PR.bed({ spread: 'bedspread2' });
  bed1.position.set(-0.78, 0, -Dp / 2 + 0.98); bed2.position.set(0.98, 0, -Dp / 2 + 0.98);
  scene.add(bed1, bed2);
  const top = bed1.userData.top;
  // covers with legs under them (in bed) or flat (sitting on the edge)
  const mkSpread = (bumps, spread, seed) => {
    const g = bump(PR.drape(0.92 + 0.12, 1.95 - 0.36, 0.3, seed), bumps);
    return mesh(g, texMat(TX.fabric(spread), [3, 5], { ns: 1.2 }), { pos: [0, top + 0.012, 0.18] });
  };
  const legsBump = [{ x: 0.075, z: -0.38, rx: 0.08, rz: 0.36, h: 0.12 }, { x: -0.075, z: -0.38, rx: 0.08, rz: 0.36, h: 0.12 }, { x: 0, z: 0.0, rx: 0.15, rz: 0.08, h: 0.16 }, { x: 0, z: -0.72, rx: 0.2, rz: 0.12, h: 0.1 }];
  const spreadIn1 = mkSpread(legsBump, 'candlewick', 11), spreadIn2 = mkSpread(legsBump, 'bedspread2', 12);
  bed1.remove(bed1.userData.spread); bed2.remove(bed2.userData.spread);
  const spreadFlat1 = bed1.userData.spread;
  bed1.add(spreadIn1, spreadFlat1); bed2.add(spreadIn2);

  // bedside table and lamp
  const bt = new THREE.Group();
  const btWood = texMat(TX.wood('teak'), [0.5, 0.5]);
  bt.add(mesh(rbox(0.42, 0.5, 0.36, 0.01), btWood, { pos: [0, 0.25, 0] }));
  bt.add(mesh(rbox(0.36, 0.14, 0.02, 0.005), btWood, { pos: [0, 0.38, 0.18] }));
  bt.position.set(0.1, 0, -Dp / 2 + 0.25);
  scene.add(bt);
  const lamp = tableLamp(); lamp.position.set(0.15, 0.5, -Dp / 2 + 0.22); scene.add(lamp);
  const lampWorld = lamp.position.clone().add(lamp.userData.bulb);
  const lampLight = point(0xffb468, 14, lampWorld.toArray(), { shadow: true, map: 1024, bias: -0.003 });
  lampLight.shadow.camera.near = 0.05;
  scene.add(lampLight);
  const clock = PR.mug(); clock.position.set(-0.02, 0.5, -Dp / 2 + 0.3); scene.add(clock);

  // chest of drawers on the right wall (it slides into the room)
  const chest = PR.chestOfDrawers({ wood: 'teak' });
  chest.rotation.y = -Math.PI / 2;
  const chestHome = new THREE.Vector3(W / 2 - 0.24, 0, 0.75);
  chest.position.copy(chestHome);
  scene.add(chest);
  const ornaments = new THREE.Group();
  const jar = mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.12, 16), new THREE.MeshPhysicalMaterial({ color: 0x8aa0b0, roughness: 0.1, transparent: true, opacity: 0.6 }), { pos: [0.1, 0.84, 0.12] });
  const brush = mesh(rbox(0.06, 0.03, 0.2, 0.01), std(0x5a3a2a, 0.5), { pos: [-0.12, 0.795, 0.05] });
  const frame = PR.pictureFrame({ w: 0.16, h: 0.2, kind: 'room' }); frame.position.set(-0.2, 0.9, -0.12); frame.rotation.x = -0.15;
  ornaments.add(jar, brush, frame);
  chest.add(ornaments);

  // wardrobe in the corner, a picture over the beds, the ceiling pendant
  const wr = PR.wardrobe(); wr.position.set(-W / 2 + 0.3, 0, Dp / 2 - 0.5); wr.rotation.y = Math.PI / 2; scene.add(wr);
  const pic = PR.pictureFrame({ w: 0.4, h: 0.3, kind: 'window' }); pic.position.set(0.1, 1.45, -Dp / 2 + 0.02); scene.add(pic);
  const pend = PR.pendant({ on: false }); pend.position.set(0, Hh, 0); scene.add(pend);
  const pendLight = point(0xffc890, 0, [0, Hh - 0.62, 0], { shadow: false });
  scene.add(pendLight);

  // moonlight through the window, with the window bars' shadows; a faint landing light through the door gap
  const moon = spot(0x7f9fd8, 30, [-W / 2 - 2.4, 3.2, winZ + 1.0], [1.1, 0.1, 0.55], { angle: 0.36, penumbra: 0.35, map: 1024 });
  const moonBeds = spot(0x8aa4dc, 0, [-W / 2 - 1.6, 2.6, winZ + 0.2], [0.2, 0.9, -1.2], { angle: 0.45, penumbra: 0.6, map: 1024 });
  scene.add(moonBeds, moonBeds.target);
  const moonChest = spot(0x86a2dc, 0, [-0.9, 2.3, 1.2], [1.35, 0.35, 0.7], { angle: 0.4, penumbra: 0.7, map: 1024 });
  scene.add(moonChest, moonChest.target);
  scene.add(moon, moon.target);
  const shaft = beam({ length: 4.2, r0: 0.4, r1: 1.0, color: 0x8aa8e0, intensity: 0.05 });
  shaft.position.set(-W / 2 - 0.1, 1.55, winZ + 0.1); shaft.lookAt(0.6, 0.0, winZ - 0.5); scene.add(shaft);
  const landing = spot(0xffa860, 6, [0.9, 2.1, Dp / 2 + 1.0], [0.4, 0.0, 0.0], { angle: 0.5, penumbra: 0.9, map: 512 });
  scene.add(landing, landing.target);
  const fill = new THREE.HemisphereLight(0x4a5a80, 0x1a120c, 0.6); scene.add(fill);
  scene.environment = interiorEnv(engine, [{ pos: [-3, 1.5, 0.5], color: 0x2a3a60, w: 1.2, h: 1.1 }, { pos: [0, 1.0, -3], color: 0x5a3a18, w: 0.4, h: 0.4 }]);
  scene.environmentIntensity = 0.5;
  const motes = dust({ count: 160, size: [2.6, 2.0, 2.4], center: [-0.4, 1.0, 0.2], color: 0xa8c0ff, brightness: 0.16, pointSize: 0.006 });
  scene.add(motes);

  // the recording session: a reel-to-reel on a stool, a microphone on the bedside table, a cassette recorder on the bed
  const rec = PR.reelToReel();
  const stool = new THREE.Group();
  stool.add(mesh(cushion(0.46, 0.12, 0.46, 0.04, 0.02, 2), std(0x4a2a1a, 0.4), { pos: [0, 0.36, 0] }));
  for (const [x, z] of [[-0.18, -0.18], [0.18, -0.18], [-0.18, 0.18], [0.18, 0.18]]) stool.add(mesh(new THREE.CylinderGeometry(0.016, 0.012, 0.32, 8), std(0x2a1a0c, 0.4), { pos: [x, 0.16, z] }));
  stool.position.set(0.08, 0, -0.42); scene.add(stool);
  rec.position.set(0.08, 0.42, -0.42); rec.rotation.y = -0.55; scene.add(rec);
  const mic = PR.microphone({ stand: 'floor', height: 0.98 }); mic.position.set(-0.02, 0, -0.82); mic.rotation.y = -2.2; scene.add(mic);
  mic.userData.head.rotation.x = 1.1;
  const micCable = PR.cable([[-0.02, 0.05, -0.82], [0.0, 0.01, -0.7], [0.05, 0.01, -0.55], [0.1, 0.43, -0.48]]);
  scene.add(micCable);
  const cass = PR.cassetteRecorder(); cass.position.set(-0.6, top + 0.02, -0.2); cass.rotation.y = 0.3; scene.add(cass);
  const session = [rec, stool, mic, micCable, cass];

  // people
  const janet = chars.janet.create(), margaret = chars.margaret.create(), grosse = chars.grosse.create(), playfair = chars.playfair.create();
  scene.add(janet.root, margaret.root, grosse.root, playfair.root);
  const gchair = PR.diningChair(); gchair.position.set(0.62, 0, -0.42); gchair.rotation.y = -Math.PI / 2; scene.add(gchair);

  const inBed = { ...POSES.sit, l_thigh: [-84, 0, -2], r_thigh: [-84, 0, 2], l_shin: [4, 0, 0], r_shin: [4, 0, 0], spine: [-6, 0, 0], chest: [-4, 0, 0],
    l_upper: [-12, 0, -18], r_upper: [-12, 0, 18], l_fore: [-38, 0, 10], r_fore: [-38, 0, -10] };
  const bedSeatZ = -Dp / 2 + 0.98 - 0.975 + 0.5;
  // where Janet's head is in the recording session (the cameras frame it); measured once from her session pose
  seat(janet, -0.42, top - 0.04, -0.5, Math.PI / 2);
  janet.pose(compose(POSES.sit, { spine: [8, 0, 0], neck: [6, 0, 0], head: [-4, -12, 0] }));
  const sessionHead = janet.worldOf('head');

  return {
    scene,
    anchors: { chest: chestHome.clone(), recorder: new THREE.Vector3(0.08, 0.55, -0.42), janetHead: () => sessionHead.clone(), lamp: lampWorld },
    people: { janet, margaret, grosse, playfair },
    rec,
    update(t, s = {}, camera) {
      const mode = s.mode || 'night';
      // furniture: the chest slides out from the wall in jerks
      const slide = s.chestSlide ?? 0;
      chest.position.set(chestHome.x - slide * 0.62, 0, chestHome.z - slide * 0.1);
      chest.rotation.set(0, -Math.PI / 2 + slide * 0.12, Math.sin(t * 60) * 0.004 * (s.chestShake ?? 0));
      jar.position.y = 0.84 + Math.abs(Math.sin(t * 47)) * 0.006 * (s.chestShake ?? 0);
      // lights
      const lampOn = s.lamp ?? (mode === 'session' ? 1 : 0.22);
      moonBeds.intensity = mode === 'session' ? 0 : 70;
      moonChest.intensity = mode === 'session' ? 0 : 90;
      lampLight.intensity = 14 * lampOn; lamp.userData.shade.emissiveIntensity = 0.7 * lampOn;
      pendLight.intensity = mode === 'session' ? 7 : 0; pend.userData.shade.emissiveIntensity = mode === 'session' ? 0.5 : 0;
      moon.intensity = mode === 'session' ? 40 : 240;
      shaft.userData.mat.uniforms.uInt.value = mode === 'session' ? 0.02 : 0.05;
      shaft.userData.update(t);
      motes.userData.update(t, (camera ? 1 / Math.tan(camera.fov * Math.PI / 360) : 1.7) * 0.5);
      landing.intensity = mode === 'session' ? 12 : 30;
      fill.intensity = mode === 'session' ? 0.25 : 0.7;
      // which props and people are in the shot
      for (const o of session) o.visible = mode === 'session';
      gchair.visible = grosse.root.visible = playfair.root.visible = mode === 'session';
      spreadIn1.visible = mode !== 'session'; spreadFlat1.visible = mode === 'session';
      margaret.root.visible = mode !== 'session';
      if (mode !== 'session') {
        // both girls sitting up in bed, watching the chest
        seat(janet, -0.78, top - 0.02, bedSeatZ - 0.08, 0);
        janet.pose(compose(inBed, idle(t, 1.2, 1), aim(-28 + (s.lookChest ?? 0) * -20, 6)));
        janet.face({ jaw: 0.18, brow: 0.6 * (s.fear ?? 0.5), frown: 0.3 });
        janet.look([chest.position.x, 0.6, chest.position.z]);
        seat(margaret, 0.98, top - 0.02, bedSeatZ - 0.08, 0);
        margaret.pose(compose(inBed, idle(t, 1.2, 4), aim(-40, 4), { l_upper: [-30, 0, -12], l_fore: [-70, 20, 0] }));
        margaret.face({ jaw: 0.25, brow: 0.7 * (s.fear ?? 0.5) });
        margaret.look([chest.position.x, 0.6, chest.position.z]);
      } else {
        // Janet on the edge of her bed facing the room; Grosse on the chair with the recorder; Playfair by the door
        seat(janet, -0.42, top - 0.04, -0.5, Math.PI / 2);
        const sp = s.speak ?? 0;
        janet.pose(compose(POSES.sit, idle(t, 0.8, 2), { l_thigh: [0, 0, -4], r_thigh: [0, 0, 4], l_shin: [-6, 0, 0], r_shin: [-6, 0, 0],
          l_upper: [-10, 0, -20], r_upper: [-10, 0, 20], l_fore: [-50, 0, 18], r_fore: [-50, 0, -18], spine: [8, 0, 0], neck: [6 + sp * 4, 0, 0], head: [-4 - sp * 6, -12, 0] }));
        janet.face({ jaw: sp > 0 ? talk(t, s.rate ?? 3.4, 0.55 * sp, 3) : 0.05, brow: s.brow ?? 0.1, frown: s.frown ?? 0.2 });
        janet.look(s.janetLook || [1.2, 0.9, 0.4]);
        seat(grosse, 0.62, 0.465, -0.42, -Math.PI / 2);
        grosse.pose(compose(POSES.sit, idle(t, 0.7, 7), { spine: [16, 0, 0], chest: [6, 0, 0], neck: [6, 0, 0], head: [8, 10, 0],
          l_upper: [-30, 0, -14], r_upper: [-36, 0, 16], l_fore: [-62, 0, 14], r_fore: [-70, 0, -12] }));
        grosse.face({ brow: 0.3, jaw: 0.04 });
        grosse.look(janet.worldOf('head').toArray());
        stand(playfair, 1.5, 1.32, -2.3);  // by the door, clear of the 3A camera arc
        playfair.pose(compose(POSES.stand, idle(t, 1, 11), { l_upper: [-6, 0, -4], r_upper: [-6, 0, 4], l_fore: [-24, 0, 6], r_fore: [-24, 0, -6], head: [6, 0, 0] }));
        playfair.face({ brow: 0.25 });
        playfair.look(janet.worldOf('head').toArray());
        rec.userData.animate(t, s.level ?? 0, 0.62 - t * 0.0015, 1);
      }
    },
  };
}
