// The upstairs landing at night: a narrow corridor, bedroom doors, the banister going down, a small window at the end.
// Peggy comes along it with a torch; something knocks inside the wall.
import * as THREE from 'three';
import * as TX from '../assets/textures.js';
import * as PR from '../assets/props.js';
import { rbox, mesh, std, texMat } from '../assets/props.js';
import { room, spot, point, interiorEnv } from './common.js';
import { beam, dust } from '../assets/fx.js';
import { POSES } from '../assets/human.js';
import { stand, compose, idle, walk, aim } from '../anim.js';
import { rng, clamp } from '../core/util.js';

export async function buildLanding(engine, chars) {
  const scene = new THREE.Scene();
  const W = 1.15, L = 4.6, H = 2.4;
  // corridor along z: far end (window) at -L/2, camera end at +L/2
  const r = room({
    w: W, d: L, h: H, wall: TX.wallpaper('orange'), floor: TX.carpet('swirl'), wallTile: 0.7, floorTile: 0.7,
    holes: {
      left: [{ x: 0.5, y: 0, w: 0.78, h: 2.0 }, { x: 2.9, y: 0, w: 0.78, h: 2.0 }],
      right: [{ x: 1.4, y: 0, w: 0.78, h: 2.0 }],
      back: [{ x: W / 2 - 0.3, y: 1.1, w: 0.6, h: 0.7 }],
    },
  });
  scene.add(r);
  // doors: left wall doors at z = L/2 - 0.5 - 0.39 etc. (left wall runs from z = +L/2 to -L/2)
  const doors = [];
  for (const [side, along, open] of [[-1, 0.5, 0], [-1, 2.9, 0.25], [1, 1.4, 0]]) {
    const d = PR.panelDoor({ w: 0.78, color: 0xd8d0be });
    if (side < 0) { d.position.set(-W / 2, 0, L / 2 - along); d.rotation.y = Math.PI / 2; }
    else { d.position.set(W / 2, 0, -L / 2 + along); d.rotation.y = -Math.PI / 2; }
    d.userData.leaf.rotation.y = -open;
    scene.add(d); doors.push(d);
  }
  // behind the ajar door: dark room
  scene.add(mesh(new THREE.BoxGeometry(2, 2.4, 2), std(0x050505, 1), { pos: [-W / 2 - 1.02, 1.2, L / 2 - 3.3], cast: false }));
  // the small window at the far end with moonlight
  const win = PR.interiorWindow({ w: 0.6, h: 0.7, curtains: null, night: 0x101c34 });
  win.position.set(0, 1.45, -L / 2 + 0.02); scene.add(win);
  // banister: the stairwell opens on the right near the far end
  const bal = std(0x3a2414, 0.45);
  const rail = new THREE.Group();
  rail.add(mesh(rbox(0.06, 0.06, 1.3, 0.01), bal, { pos: [0, 0.92, 0] }));
  for (let i = 0; i < 9; i++) rail.add(mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.88, 8), bal, { pos: [0, 0.45, -0.6 + i * 0.15] }));
  rail.add(mesh(rbox(0.09, 1.1, 0.09, 0.01), bal, { pos: [0, 0.55, 0.66] }));
  rail.position.set(W / 2 - 0.05, 0, -L / 2 + 0.8); scene.add(rail);
  // a picture on the left wall near the camera: this is what jumps when the wall is knocked
  const pic = PR.pictureFrame({ w: 0.36, h: 0.28, kind: 'hall' });
  const picHome = new THREE.Vector3(-W / 2 + 0.03, 1.5, 0.55);
  pic.position.copy(picHome); pic.rotation.y = Math.PI / 2; scene.add(pic);
  const pic2 = PR.pictureFrame({ w: 0.3, h: 0.4, kind: 'window' }); pic2.position.set(W / 2 - 0.03, 1.5, -0.5); pic2.rotation.y = -Math.PI / 2; scene.add(pic2);
  const shelf = new THREE.Group();
  shelf.add(mesh(rbox(0.5, 0.75, 0.28, 0.01), texMat(TX.wood('dark'), [0.5, 0.5]), { pos: [0, 0.375, 0] }));
  const phone = new THREE.Group();
  phone.add(mesh(rbox(0.2, 0.08, 0.22, 0.02), std(0x2a2a2a, 0.3), {}));
  phone.add(mesh(rbox(0.22, 0.04, 0.06, 0.015), std(0x2a2a2a, 0.3), { pos: [0, 0.07, 0] }));
  phone.position.set(0, 0.79, 0); shelf.add(phone);
  shelf.position.set(W / 2 - 0.16, 0, L / 2 - 1.15); scene.add(shelf);
  const pend = PR.pendant({ on: false, drop: 0.35 }); pend.position.set(0, H, 0.2); scene.add(pend);

  // light: moonlight from the far window, the torch Peggy carries, a faint warm glow from downstairs
  const moon = spot(0x7f9fd8, 70, [0, 2.4, -L / 2 - 1.6], [0, 0, 0.2], { angle: 0.35, penumbra: 0.5, map: 512 });
  scene.add(moon, moon.target);
  const down = point(0xff9a50, 8, [W / 2 + 0.4, 0.2, -L / 2 + 0.8], { decay: 2 });
  scene.add(down);
  scene.add(new THREE.HemisphereLight(0x3a4660, 0x120c08, 0.25));
  const bounce = point(0xffe8d0, 0, [0, 1.4, 0], { decay: 2 }); scene.add(bounce);
  scene.environment = interiorEnv(engine, [{ pos: [0, 1.4, -3], color: 0x223050, w: 0.6, h: 0.7 }]);
  scene.environmentIntensity = 0.4;

  const peggy = chars.peggy.create();
  scene.add(peggy.root);
  const torch = PR.torch();
  scene.add(torch);
  const torchLight = spot(0xfff0d8, 40, [0, 0, 0], [0, 0, 1], { angle: 0.28, penumbra: 0.55, map: 1024, bias: -0.0008, near: 0.05 });
  scene.add(torchLight, torchLight.target);
  const torchBeam = beam({ length: 2.6, r0: 0.03, r1: 0.55, color: 0xfff0d8, intensity: 0.045 });
  scene.add(torchBeam);
  const motes = dust({ count: 160, size: [W, 2.2, L], center: [0, 1.2, 0], color: 0xffeedd, brightness: 0.18, pointSize: 0.006, seed: 9 });
  scene.add(motes);
  // plaster dust puffs from the knocks
  const puffN = 160, R = rng(17);
  const puffBase = new Float32Array(puffN * 3), puffVel = new Float32Array(puffN * 3);
  for (let i = 0; i < puffN; i++) { puffBase[i * 3] = 0; puffBase[i * 3 + 1] = (R() - 0.5) * 0.25; puffBase[i * 3 + 2] = (R() - 0.5) * 0.35; puffVel[i * 3] = 0.15 + R() * 0.5; puffVel[i * 3 + 1] = (R() - 0.5) * 0.4; puffVel[i * 3 + 2] = (R() - 0.5) * 0.6; }
  const puffGeo = new THREE.BufferGeometry(); puffGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(puffN * 3), 3));
  const puff = new THREE.Points(puffGeo, new THREE.PointsMaterial({ color: 0xd8d0c0, size: 0.012, transparent: true, opacity: 0, depthWrite: false }));
  puff.frustumCulled = false; scene.add(puff);

  const v = new THREE.Vector3(), q = new THREE.Quaternion();
  return {
    scene,
    anchors: { pic: picHome.clone() },
    people: { peggy },
    update(t, s = {}, camera) {
      // Peggy walks slowly towards the camera end, torch raised, looking at the wall
      const z = s.peggyZ ?? -1.0;
      stand(peggy, s.peggyX ?? 0.12, z, 0);
      const ph = s.walkPhase ?? t * 0.8;
      const wk = walk(ph, s.walkAmt ?? 0.55);
      peggy.pose(compose(POSES.stand, wk, idle(t, 0.6, 3), aim(s.peggyYaw ?? 30, s.peggyPitch ?? -4),
        { r_upper: [-62, 0, 10], r_fore: [-28, -10, 0], r_hand: [0, 0, 0], l_upper: [-20, 0, -12], l_fore: [-60, 0, 20] }));
      peggy.face({ brow: 0.5, frown: 0.25, jaw: 0.08 });
      peggy.look(s.peggyLook || [-W / 2, 1.55, picHome.z]);
      // the torch is in her right hand, pointing where she looks
      peggy.root.updateMatrixWorld(true);
      peggy.bones.r_hand.getWorldPosition(v);
      const aimAt = new THREE.Vector3(...(s.torchAt || [-W / 2, 1.5, picHome.z]));
      torch.position.copy(v).add(new THREE.Vector3(0.0, 0.02, 0.06));
      torch.lookAt(aimAt);
      torchLight.position.copy(torch.position).add(new THREE.Vector3(0, 0, 0.12).applyQuaternion(torch.quaternion));
      torchLight.target.position.copy(aimAt); torchLight.target.updateMatrixWorld();
      torchBeam.position.copy(torchLight.position); torchBeam.lookAt(aimAt);
      torchBeam.userData.update(t);
      const on = s.torch ?? 1;
      torchLight.intensity = 40 * on * (1 - 0.06 * Math.max(0, Math.sin(t * 31) * Math.sin(t * 17)));
      torchBeam.userData.mat.uniforms.uInt.value = 0.045 * on;
      bounce.position.copy(aimAt).lerp(torch.position, 0.35); bounce.intensity = 2.5 * on;
      motes.userData.update(t, camera ? 1 / Math.tan(camera.fov * Math.PI / 360) * 0.5 : 1);
      // knocks: the picture jumps, plaster dust bursts from the paper
      const k = s.knock ?? -1; // seconds since the last knock
      const jolt = k >= 0 ? Math.exp(-k * 9) * Math.sin(k * 70) : 0;
      pic.position.set(picHome.x + Math.abs(jolt) * 0.012, picHome.y + jolt * 0.008, picHome.z);
      pic.rotation.set(0, Math.PI / 2, jolt * 0.05 + (s.picTilt ?? 0));
      const P = puffGeo.attributes.position;
      if (k >= 0 && k < 1.5) {
        for (let i = 0; i < puffN; i++) {
          const d = 1 - Math.exp(-k * 3);
          P.setXYZ(i, -W / 2 + 0.01 + puffVel[i * 3] * d * 0.5, 1.3 + puffBase[i * 3 + 1] + puffVel[i * 3 + 1] * d * 0.4 - k * k * 0.05, picHome.z + 0.45 + puffBase[i * 3 + 2] + puffVel[i * 3 + 2] * d * 0.4);
        }
        P.needsUpdate = true;
        puff.material.opacity = 0.6 * Math.exp(-k * 1.6);
      } else puff.material.opacity = 0;
    },
  };
}
