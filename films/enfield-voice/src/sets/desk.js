// The investigators' desk late at night: lamp pool, photographs, a newspaper, notes, the tape recorder playing back.
import * as THREE from 'three';
import * as TX from '../assets/textures.js';
import * as PR from '../assets/props.js';
import { rbox, mesh, std, texMat } from '../assets/props.js';
import { room, spot, point, interiorEnv } from './common.js';
import { dust, beam } from '../assets/fx.js';
import { POSES } from '../assets/human.js';
import { seat, stand, compose, idle, aim } from '../anim.js';
import { rng, noise1 } from '../core/util.js';

function notesTexture() {
  const W = 512, H = 680, c = TX.canvas(W, H), g = c.getContext('2d'), r = rng(5);
  g.fillStyle = '#efe9d6'; g.fillRect(0, 0, W, H);
  g.strokeStyle = 'rgba(80,120,170,0.5)'; g.lineWidth = 1.5;
  for (let y = 70; y < H; y += 30) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
  g.strokeStyle = 'rgba(190,60,60,0.5)'; g.beginPath(); g.moveTo(60, 0); g.lineTo(60, H); g.stroke();
  g.fillStyle = '#1d2a5a'; g.font = 'italic 500 24px Serif, serif';
  const lines = ['Log of events — reconstruction', 'knocking, back bedroom wall', 'chest of drawers moved approx 18 in', 'voice recorded, approx 40 min', 'tape 14 — compare with tape 9', '?', 'check: girls in view at all times?'];
  lines.forEach((l, i) => { g.save(); g.translate(72, 64 + i * 60); g.rotate((r() - 0.5) * 0.02); g.fillText(l, 0, 0); g.restore(); });
  g.strokeStyle = '#1d2a5a'; g.lineWidth = 2; g.beginPath(); g.ellipse(230, 64 + 6 * 60 - 8, 210, 24, 0, 0, 7); g.stroke();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function bookshelf(seed) {
  const g = new THREE.Group(), r = rng(seed);
  const wood = texMat(TX.wood('dark'), [0.6, 1.2]);
  g.add(mesh(rbox(1.2, 2.0, 0.32, 0.01), wood, { pos: [0, 1.0, -0.02] }));
  for (let s = 0; s < 5; s++) {
    let x = -0.56;
    const y = 0.08 + s * 0.38;
    while (x < 0.54) {
      const w = 0.025 + r() * 0.035, h = 0.22 + r() * 0.1;
      const col = new THREE.Color().setHSL(r() * 0.12 + (r() < 0.3 ? 0.55 : 0), 0.3 + r() * 0.3, 0.12 + r() * 0.14);
      const lean = r() < 0.08 ? 0.2 : 0;
      g.add(mesh(rbox(w, h, 0.2, 0.004), std(col, 0.7), { pos: [x + w / 2, y + h / 2, 0.06], rot: [0, 0, lean] }));
      x += w + 0.003 + lean * 0.1;
    }
  }
  return g;
}

export async function buildDesk(engine, chars) {
  const scene = new THREE.Scene();
  const W = 4.0, D = 3.6, H = 2.5;
  scene.add(room({ w: W, d: D, h: H, wall: std(0x3a3a34, 0.95), floor: TX.wood('boards'), floorTile: 1.4, holes: { left: [{ x: 1.0, y: 0.9, w: 1.1, h: 1.2 }] } }));
  for (const x of [-0.8, 0.5]) { const b = bookshelf(Math.round(x * 10) + 20); b.position.set(x, 0, -D / 2 + 0.18); scene.add(b); }
  // venetian blind on the window: moonlight comes through in stripes
  const blind = new THREE.Group();
  for (let i = 0; i < 24; i++) blind.add(mesh(rbox(1.1, 0.004, 0.045, 0.001), std(0xd8d4c8, 0.6), { pos: [0, -0.6 + i * 0.05, 0], rot: [0.5, 0, 0] }));
  blind.position.set(-W / 2 + 0.05, 1.5, D / 2 - 1.55); blind.rotation.y = Math.PI / 2; scene.add(blind);
  const moon = spot(0x7f9fd8, 140, [-W / 2 - 2.0, 2.6, D / 2 - 1.2], [0.3, 0.7, -0.2], { angle: 0.35, penumbra: 0.3, map: 2048, bias: -0.0004 });
  scene.add(moon, moon.target);

  const desk = PR.desk(); desk.position.set(0, 0, 0); scene.add(desk);
  const top = 0.76;
  const lamp = PR.deskLamp(); lamp.position.set(-0.55, top, -0.22); lamp.rotation.y = -0.4; scene.add(lamp);
  const lampWorld = new THREE.Vector3(); lamp.updateMatrixWorld(true); lamp.localToWorld(lampWorld.copy(lamp.userData.bulbPos));
  const lampLight = spot(0xffd6a0, 3.2, lampWorld.toArray(), [-0.05, top, -0.1], { angle: 1.0, penumbra: 0.7, map: 2048, bias: -0.0003, near: 0.02 });
  scene.add(lampLight, lampLight.target);

  // papers on the desk
  const papers = new THREE.Group();
  const news = PR.paper(TX.newspaper().map, 0.38, 0.5, 0.012); news.position.set(0.12, top + 0.002, 0.08); news.rotation.y = 0.18; papers.add(news);
  const photoKinds = ['room', 'hall', 'window', 'room', 'hall'];
  const photos = [];
  photoKinds.forEach((k, i) => {
    const p = PR.paper(TX.photo(k).map, 0.16, 0.12, 0.004, 4);
    p.position.set(-0.32 + i * 0.1 + (i % 2) * 0.03, top + 0.006 + i * 0.0015, 0.16 - (i % 3) * 0.1); p.rotation.y = -0.4 + i * 0.27;
    papers.add(p); photos.push(p);
  });
  const notes = PR.paper(notesTexture(), 0.21, 0.28, 0.006, 6); notes.position.set(-0.32, top + 0.003, 0.25); notes.rotation.y = -0.12; papers.add(notes);
  const pencil = mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.17, 6), std(0xd8a020, 0.5), { pos: [-0.2, top + 0.008, 0.33], rot: [0, 0, Math.PI / 2] }); pencil.rotation.y = 0.5; papers.add(pencil);
  scene.add(papers);
  const rec = PR.reelToReel(); rec.position.set(0.48, top, -0.12); rec.rotation.y = -0.35; scene.add(rec);
  for (let i = 0; i < 5; i++) { const b = PR.tapeBox(['TAPE 9', 'TAPE 14', 'TAPE 21', 'TAPE 30', 'TAPE 33'][i], i + 3); b.position.set(0.62 + (i % 2) * 0.02, top + 0.01 + i * 0.019, 0.24); b.rotation.y = 0.1 * i; scene.add(b); }
  const mug = PR.mug(); mug.position.set(-0.62, top, 0.12); scene.add(mug);
  const ash = PR.ashtray(); ash.position.set(0.28, top, 0.3); scene.add(ash);
  // cigarette smoke from the ashtray
  const smokeN = 220, R = rng(3);
  const sp = new Float32Array(smokeN * 3), sph = new Float32Array(smokeN);
  for (let i = 0; i < smokeN; i++) sph[i] = R();
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
  const smoke = new THREE.Points(sg, new THREE.PointsMaterial({ map: TX.glowSprite(), color: 0x8a8a90, size: 0.05, transparent: true, opacity: 0.035, depthWrite: false, blending: THREE.AdditiveBlending }));
  smoke.frustumCulled = false; scene.add(smoke);
  scene.add(mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.06, 6), std(0xeeeeee, 0.8), { pos: [0.3, top + 0.02, 0.3], rot: [0, 0, 1.4] }));

  scene.add(new THREE.HemisphereLight(0x3a4660, 0x100c08, 0.3));
  const bounce = point(0xffd8a8, 1.4, [0, top + 0.25, -0.15], { decay: 2 }); scene.add(bounce);
  const bulbMat = lamp.children.find(o => o.material && o.material.isMeshBasicMaterial).material;
  scene.environment = interiorEnv(engine, [{ pos: [-0.5, 1.4, 0], color: 0x6a5030, w: 0.4, h: 0.4 }, { pos: [-3, 1.5, 1], color: 0x202a40, w: 1, h: 1.2 }]);
  scene.environmentIntensity = 0.4;
  const motes = dust({ count: 120, size: [1.6, 1.2, 1.2], center: [-0.2, 1.2, 0.0], color: 0xffe6c0, brightness: 0.2, pointSize: 0.005, seed: 31 });
  scene.add(motes);

  const grosse = chars.grosse.create(), playfair = chars.playfair.create();
  scene.add(grosse.root, playfair.root);
  const chair = PR.diningChair(); chair.position.set(-0.05, 0, -0.68); scene.add(chair);

  return {
    scene,
    anchors: { papers: new THREE.Vector3(0.0, top, 0.12), news: news.position.clone(), rec: new THREE.Vector3(0.48, top + 0.14, -0.12), photo: photos[2].position.clone(), notes: notes.position.clone() },
    people: { grosse, playfair }, rec,
    update(t, s = {}, camera) {
      const fl = 1 - 0.03 * Math.max(0, noise1(t * 7));
      lampLight.intensity = 3.2 * fl * (s.lamp ?? 1);
      bounce.intensity = 1.4 * fl * (s.lamp ?? 1);
      bulbMat.color.setScalar(s.lamp ?? 1);
      motes.userData.update(t, camera ? 1 / Math.tan(camera.fov * Math.PI / 360) * 0.5 : 1);
      rec.userData.animate(t * (s.reelSpeed ?? 1), s.level ?? 0.3, 0.4, 1);
      const P = sg.attributes.position;
      for (let i = 0; i < smokeN; i++) {
        const a = (sph[i] + t * 0.12) % 1;
        const y = a * 0.55;
        const sw = y * y * 1.4;
        P.setXYZ(i, 0.33 + Math.sin(a * 9 + sph[i] * 6 + t * 0.7) * sw * 0.2 + y * 0.05, top + 0.025 + y, 0.3 + Math.cos(a * 7 + sph[i] * 4) * sw * 0.12);
      }
      P.needsUpdate = true;
      seat(grosse, -0.05, 0.465, -0.68, 0);
      grosse.pose(compose(POSES.sit, idle(t, 0.6, 2), { spine: [18, 0, 0], chest: [10, 0, 0], neck: [10, 0, 0], head: [16 + (s.grosseNod ?? 0), s.grosseYaw ?? 6, 0],
        l_upper: [-48, 0, -28], r_upper: [-52, 0, 28], l_fore: [-50, 30, 30], r_fore: [-46, -30, -30] }));
      grosse.face({ brow: 0.2, frown: 0.4 });
      grosse.look(s.grosseLook || [0.1, top, 0.1]);
      stand(playfair, 0.75, -0.95, -0.4);
      playfair.pose(compose(POSES.stand, idle(t, 1, 8), aim(-10, 22), { l_upper: [-6, 0, -4], r_upper: [-6, 0, 4], l_fore: [-24, 0, 6], r_fore: [-24, 0, -6] }));
      playfair.face({ brow: 0.15, frown: 0.3 });
      playfair.look([0.1, top, 0.1]);
    },
  };
}
