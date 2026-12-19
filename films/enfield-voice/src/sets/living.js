// The living room downstairs: gas fire, the armchair by it, standard lamp, sofa, television, net curtains.
// Used for the police officer and the sliding chair (scene 2), the voice's claim (scene 4) and the hours of tape.
import * as THREE from 'three';
import * as TX from '../assets/textures.js';
import * as PR from '../assets/props.js';
import { rbox, mesh, std, texMat } from '../assets/props.js';
import { room, spot, point, interiorEnv } from './common.js';
import { beam, dust, halo } from '../assets/fx.js';
import { POSES, characterMaterial } from '../assets/human.js';
import { seat, stand, compose, idle, aim } from '../anim.js';
import { rng, clamp, noise1 } from '../core/util.js';

function mantelClock() {
  const g = new THREE.Group();
  const wood = texMat(TX.wood('dark'), [0.3, 0.3], { roughness: 0.3 });
  const s = new THREE.Shape();
  s.moveTo(-0.16, 0); s.lineTo(0.16, 0); s.lineTo(0.16, 0.12); s.absarc(0, 0.12, 0.16, 0, Math.PI, false); s.lineTo(-0.16, 0);
  const body = new THREE.ExtrudeGeometry(s, { depth: 0.09, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.006, curveSegments: 24 });
  g.add(mesh(body, wood, { pos: [0, 0, -0.045] }));
  const c = TX.canvas(256, 256), x = c.getContext('2d');
  x.fillStyle = '#efe6d0'; x.beginPath(); x.arc(128, 128, 124, 0, 7); x.fill();
  x.fillStyle = '#1a1a1a'; x.font = '600 30px Serif, serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  for (let i = 1; i <= 12; i++) { const a = i / 12 * Math.PI * 2 - Math.PI / 2; x.fillText(['I', 'II', 'III', 'IIII', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'][i - 1], 128 + Math.cos(a) * 96, 128 + Math.sin(a) * 96); }
  const face = new THREE.CanvasTexture(c); face.colorSpace = THREE.SRGBColorSpace;
  g.add(mesh(new THREE.CircleGeometry(0.1, 48), new THREE.MeshStandardMaterial({ map: face, roughness: 0.4 }), { pos: [0, 0.13, 0.052], cast: false }));
  g.add(mesh(new THREE.TorusGeometry(0.1, 0.008, 8, 48), std(0xb09050, 0.25, 1), { pos: [0, 0.13, 0.055] }));
  const handM = std(0x111111, 0.4);
  const hour = new THREE.Group(), minute = new THREE.Group();
  hour.add(mesh(new THREE.BoxGeometry(0.008, 0.055, 0.002), handM, { pos: [0, 0.025, 0], cast: false }));
  minute.add(mesh(new THREE.BoxGeometry(0.005, 0.08, 0.002), handM, { pos: [0, 0.037, 0], cast: false }));
  hour.position.set(0, 0.13, 0.058); minute.position.set(0, 0.13, 0.06);
  g.add(hour, minute);
  g.userData.setTime = hours => { hour.rotation.z = -hours / 12 * Math.PI * 2; minute.rotation.z = -(hours % 1) * Math.PI * 2; };
  return g;
}

export async function buildLiving(engine, chars) {
  const scene = new THREE.Scene();
  const W = 4.4, D = 4.0, H = 2.4;
  const r = room({
    w: W, d: D, h: H, wall: TX.wallpaper('trellis'), floor: TX.carpet('swirl'), wallTile: 0.62, floorTile: 1.1,
    holes: { right: [{ x: D / 2 + 0.2 - 0.8, y: 0.85, w: 1.6, h: 1.25 }], front: [{ x: 2.8, y: 0, w: 0.8, h: 2.0 }] },
  });
  scene.add(r);
  // window with net curtains on the right wall; the street lamp glows orange through it
  const win = PR.interiorWindow({ w: 1.6, h: 1.25, curtains: 'curtain', open: 0.7, night: 0x1a1410 });
  win.position.set(W / 2 - 0.02, 0.85 + 0.625, 0.2); win.rotation.y = -Math.PI / 2; scene.add(win);
  // the door to the hall, open, with the hall light beyond
  const door = PR.panelDoor({ w: 0.8 });
  door.position.set(-0.6, 0, D / 2); door.rotation.y = Math.PI; door.userData.leaf.rotation.y = 1.2;
  scene.add(door);
  const hall = new THREE.Group();
  hall.add(mesh(new THREE.BoxGeometry(2.2, 2.4, 0.05), texMat(TX.wallpaper('orange'), [3, 3], { roughness: 0.9 }), { pos: [-1.0, 1.2, D / 2 + 1.3] }));
  hall.add(mesh(new THREE.BoxGeometry(2.2, 0.05, 1.4), texMat(TX.carpet('swirl'), [2, 1]), { pos: [-1.0, 0.0, D / 2 + 0.65] }));
  hall.add(mesh(new THREE.BoxGeometry(0.05, 2.4, 1.4), std(0x6a4a2a, 0.9), { pos: [-2.1, 1.2, D / 2 + 0.65] }));
  hall.add(mesh(new THREE.BoxGeometry(0.05, 2.4, 1.4), std(0x6a4a2a, 0.9), { pos: [0.1, 1.2, D / 2 + 0.65] }));
  hall.add(mesh(new THREE.BoxGeometry(2.2, 0.05, 1.4), std(0xd8d2c4, 0.9), { pos: [-1.0, 2.4, D / 2 + 0.65] }));
  scene.add(hall);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffe0b0 })); bulb.position.set(-1.0, 2.15, D / 2 + 0.7); scene.add(bulb);
  const hallLight = point(0xffb070, 22, [-1.0, 2.1, D / 2 + 0.7], { shadow: true, map: 1024, bias: -0.002 });
  scene.add(hallLight);
  const hallSpill = spot(0xffb070, 40, [-1.0, 2.0, D / 2 + 0.9], [-0.6, 0, 0.6], { angle: 0.75, penumbra: 0.8, map: 1024 });
  scene.add(hallSpill, hallSpill.target);

  // fireplace wall
  const fire = PR.gasFire(); fire.position.set(-0.3, 0, -D / 2 + 0.06); scene.add(fire);
  const fireLight = point(0xff6a24, 9, [-0.3, 0.38, -D / 2 + 0.45], { shadow: true, map: 512, bias: -0.002 });
  scene.add(fireLight);
  const clock = mantelClock(); clock.position.set(-0.3, 1.11, -D / 2 + 0.12); scene.add(clock);
  for (const [x, h, c] of [[-0.75, 0.2, 0x3a5a7a], [0.2, 0.14, 0xc8b090]]) scene.add(mesh(new THREE.CylinderGeometry(0.04, 0.05, h, 16), std(c, 0.25), { pos: [x, 1.11 + h / 2, -D / 2 + 0.12] }));
  const mirror = new THREE.Group();
  mirror.add(mesh(rbox(0.8, 0.6, 0.03, 0.01), std(0x6a4a20, 0.35, 0.3), {}));
  mirror.add(mesh(new THREE.PlaneGeometry(0.7, 0.5), new THREE.MeshStandardMaterial({ color: 0x8a8f96, metalness: 1, roughness: 0.08 }), { pos: [0, 0, 0.017], cast: false }));
  mirror.position.set(-0.3, 1.62, -D / 2 + 0.02); scene.add(mirror);

  // the armchair by the fire (the chair the voice claimed); standard lamp beside it
  const chair = PR.armchair({ fabric: 'tweedchair', color: 0xb0a080 });
  const chairPos = new THREE.Vector3(1.15, 0, -1.25);
  chair.position.copy(chairPos); chair.rotation.y = -0.65; scene.add(chair);
  const antim = mesh(new THREE.PlaneGeometry(0.34, 0.24), new THREE.MeshStandardMaterial({ map: TX.lace().map, color: 0x8a8478, transparent: true, alphaTest: 0.05, side: THREE.DoubleSide, roughness: 1 }), { pos: [0, 0.93, -0.25], rot: [-0.2, 0, 0], cast: false });
  chair.add(antim);
  const sl = PR.standardLamp({ on: true }); sl.position.set(1.85, 0, -1.7); scene.add(sl);
  const slLight = point(0xffb468, 14, [1.85, 1.45, -1.7], { shadow: true, map: 512, bias: -0.002 });
  scene.add(slLight);

  // sofa, TV, table, dining chair
  const sofa = PR.sofa(); sofa.position.set(-W / 2 + 0.45, 0, -0.1); sofa.rotation.y = Math.PI / 2; scene.add(sofa);
  const tv = PR.television({ on: false }); tv.position.set(W / 2 - 0.55, 0, 1.35); tv.rotation.y = -Math.PI / 2 - 0.5; scene.add(tv);
  const table = PR.dropLeafTable(); table.position.set(0.55, 0, 1.25); table.rotation.y = 0.0; scene.add(table);
  const dchair = PR.diningChair();
  const dHome = new THREE.Vector3(-0.35, 0, 0.55);
  dchair.position.copy(dHome); dchair.rotation.y = 0.4; scene.add(dchair);
  const rug = mesh(new THREE.PlaneGeometry(1.6, 1.0), new THREE.MeshStandardMaterial({ map: TX.fabric('floral').map, roughness: 1 }), { pos: [-0.3, 0.004, -1.2], rot: [-Math.PI / 2, 0, 0], cast: false });
  scene.add(rug);

  // the tapes and recorder on the table (hours of recordings)
  const rec = PR.reelToReel(); rec.position.set(0.36, 0.755, 1.2); rec.rotation.y = 0.2; scene.add(rec);
  const tapes = [];
  const labels = ['SEPT 77 #1', 'SEPT 77 #4', 'OCT 77 #2', 'NOV 77 #7', 'DEC 77 #3', 'JAN 78', 'FEB 78', 'MAR 78', 'MAY 78', 'JUN 78', 'AUG 78', 'OCT 78'];
  for (let i = 0; i < labels.length; i++) {
    const b = PR.tapeBox(labels[i], i + 1);
    const stack = i % 3;
    b.position.set(0.95 + stack * 0.0 - 0.0, 0.765 + Math.floor(i / 1) * 0.0, 1.0);
    scene.add(b); tapes.push(b);
  }
  const mic = PR.microphone({ stand: 'table' }); mic.position.set(0.12, 0.755, 1.5); mic.rotation.y = -0.4; scene.add(mic);

  // moon and street light through the nets; a dim fill
  const street = spot(0xff9a48, 60, [W / 2 + 2.5, 2.6, 1.4], [0.2, 0.0, -0.4], { angle: 0.4, penumbra: 0.6, map: 1024 });
  scene.add(street, street.target);
  const netShaft = beam({ length: 4.5, r0: 0.5, r1: 1.2, color: 0xffa860, intensity: 0.03 });
  netShaft.position.set(W / 2 + 0.05, 1.5, 0.3); netShaft.lookAt(-0.4, 0.2, -0.6); scene.add(netShaft);
  const fill = new THREE.HemisphereLight(0x4a5266, 0x1a100a, 0.4); scene.add(fill);
  const pend = PR.pendant({ on: false, drop: 0.4 }); pend.position.set(0.4, H, 0.9); scene.add(pend);
  const pendLight = point(0xffc890, 0, [0.4, H - 0.55, 0.9], { shadow: true, map: 1024, bias: -0.002 }); scene.add(pendLight);
  scene.environment = interiorEnv(engine, [{ pos: [3, 1.4, 0.2], color: 0x3a2410, w: 1.6, h: 1.2 }, { pos: [0, 0.4, -3], color: 0x6a2008, w: 0.6, h: 0.3 }, { pos: [-1, 1.4, 3], color: 0x5a3a18, w: 0.8, h: 2 }]);
  scene.environmentIntensity = 0.5;
  const motes = dust({ count: 200, size: [3.6, 2.2, 3.4], center: [0.3, 1.1, -0.2], color: 0xffd8a8, brightness: 0.15, pointSize: 0.006, seed: 21 });
  scene.add(motes);

  // people: the police officer in the doorway; the old man as a translucent visualisation in the armchair
  const wpc = chars.wpc.create();
  scene.add(wpc.root);
  const ghostMat = characterMaterial({ ghost: true });
  const ghost = chars.oldman.create({ ghost: true, material: ghostMat, castShadow: false });
  ghost.mesh.renderOrder = 20;
  scene.add(ghost.root);
  const ghostLight = point(0x8ab0ff, 0, [chairPos.x - 0.2, 1.2, chairPos.z + 0.5], { decay: 2 });
  scene.add(ghostLight);
  const gh = halo(0x9ab8ff, 1.6, 0); gh.position.set(chairPos.x, 1.0, chairPos.z + 0.1); scene.add(gh);

  return {
    scene,
    anchors: { chair: chairPos.clone(), dchair: dHome.clone(), door: new THREE.Vector3(-1.0, 1.2, D / 2), table: new THREE.Vector3(0.45, 0.85, 1.2), clock: new THREE.Vector3(-0.3, 1.24, -D / 2 + 0.12), fire: new THREE.Vector3(-0.3, 0.4, -D / 2 + 0.2) },
    people: { wpc, ghost },
    rec, tapes,
    update(t, s = {}, camera) {
      const fl = 1 + 0.08 * noise1(t * 9) + 0.04 * noise1(t * 23);
      fireLight.intensity = 9 * fl * (s.fire ?? 1);
      pendLight.intensity = 12 * (s.pendant ?? 0); pend.userData.shade.emissiveIntensity = 0.5 * (s.pendant ?? 0);
      fire.userData.glow.emissiveIntensity = 2.2 * fl * (s.fire ?? 1);
      slLight.intensity = 14 * (s.lamp ?? 1); sl.userData.shade.emissiveIntensity = 0.55 * (s.lamp ?? 1);
      hallLight.intensity = 22 * (s.hall ?? 1); hallSpill.intensity = 40 * (s.hall ?? 1);
      netShaft.userData.update(t);
      motes.userData.update(t, camera ? 1 / Math.tan(camera.fov * Math.PI / 360) * 0.5 : 1);
      // the dining chair slides across the carpet
      const sl1 = s.chairSlide ?? 0;
      dchair.position.set(dHome.x + sl1 * 0.95, 0, dHome.z - sl1 * 0.25);
      dchair.rotation.y = 0.4 - sl1 * 0.35;
      // police officer
      wpc.root.visible = !!s.wpc;
      if (s.wpc) {
        stand(wpc, -1.0, D / 2 + 0.28, Math.PI + 0.25);
        wpc.pose(compose(POSES.stand, idle(t, 0.8, 5), aim(-14, 10), { r_upper: [-10, 0, 22], l_upper: [-24, 0, -22], l_fore: [-70, 0, 14] }));
        wpc.face({ brow: 0.6 * (s.wpcBrow ?? 1), jaw: 0.14 });
        wpc.look([dchair.position.x, 0.5, dchair.position.z]);
      }
      // the ghost: visible only as a flickering, translucent outline (labelled as an unproven claim)
      const g = s.ghost ?? 0;
      ghost.root.visible = g > 0.001;
      if (ghostMat.userData.uGhost) { ghostMat.userData.uGhost.value = g; ghostMat.userData.uGhostTime.value = t; }
      seat(ghost, chairPos.x + 0.02, 0.5, chairPos.z + 0.07, -0.65);
      ghost.pose(compose(POSES.sit, { spine: [8, 0, 0], chest: [6, 0, 0], neck: [8, 0, 0], head: [14, 10, 0], l_upper: [-14, 0, -18], r_upper: [-14, 0, 18], l_fore: [-34, 0, 4], r_fore: [-34, 0, -4] }));
      ghostLight.intensity = 5 * g;
      gh.material.opacity = 0.12 * g;
      // hours of tape: the stack grows, the reels spin
      const n = s.tapes ?? 0;
      tapes.forEach((b, i) => {
        const vis = i < n;
        b.visible = vis;
        const col = i % 2, row = Math.floor(i / 2);
        const drop = clamp((n - i) * 3, 0, 1);
        b.position.set(0.8 + col * 0.15, 0.765 + row * 0.019 + (1 - drop) * 0.05, 1.02 + col * 0.03);
        b.rotation.y = (i * 0.37) % 0.3 - 0.15;
      });
      rec.userData.animate(t * (s.reelSpeed ?? 1), s.level ?? 0, 0.5, 1);
      clock.userData.setTime(s.clock ?? 2.2);
    },
  };
}
