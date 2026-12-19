// A cottage kitchen-parlour by candlelight, the night after: limewashed cob walls, smoke-darkened
// beams, a flagstone floor, a dying hearth, a deal table with tallow candles, a small window onto
// the snow, and a newspaper (a labelled reconstruction) on the table.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import * as T from '../engine/textures.js';
import { mats, cloth } from '../engine/materials.js';
import { makePerson } from '../engine/human.js';
import { casement } from '../engine/village.js';
import { rng, shadows, flicker, mergeGeoms } from '../engine/util.js';
import { makeFog } from '../engine/atmosphere.js';

const box = (w, h, d, mat) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.castShadow = m.receiveShadow = true; return m; };
const rbox = (w, h, d, r, mat) => { const m = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, r), mat); m.castShadow = m.receiveShadow = true; return m; };

function std(tex, opts = {}) {
  return new THREE.MeshStandardMaterial({ map: tex.map, normalMap: tex.normal, roughness: 0.9, ...opts });
}

// ---------- the newspaper page (drawn on a canvas) ----------
// Only the verified heading is legible; body text is deliberately unreadable so no quotation is invented.
function newspaperTexture() {
  const W = 1024, H = 1400;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  // aged rag paper
  const R = rng(55);
  g.fillStyle = '#d9cfb8'; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(${120 + R() * 60},${100 + R() * 50},${60 + R() * 40},${R() * 0.06})`; const r = 2 + R() * 30; g.beginPath(); g.arc(R() * W, R() * H, r, 0, 7); g.fill(); }
  const grd = g.createRadialGradient(W / 2, H / 2, H * 0.25, W / 2, H / 2, H * 0.75);
  grd.addColorStop(0, 'rgba(0,0,0,0)'); grd.addColorStop(1, 'rgba(90,60,20,0.35)');
  g.fillStyle = grd; g.fillRect(0, 0, W, H);
  const ink = '#1c1712';
  g.fillStyle = ink; g.strokeStyle = ink;
  // running head
  g.font = '500 22px Newsreader, Georgia, serif'; g.textAlign = 'center';
  g.fillText('SATURDAY, FEBRUARY 24, 1855.', W / 2, 62);
  g.lineWidth = 2; g.beginPath(); g.moveTo(60, 78); g.lineTo(W - 60, 78); g.stroke();
  g.lineWidth = 1; g.beginPath(); g.moveTo(60, 84); g.lineTo(W - 60, 84); g.stroke();
  // heading (as printed over the "South Devon" letter)
  g.font = '700 46px Newsreader, Georgia, serif';
  g.fillText('FOOT-MARKS ON THE SNOW,', W / 2, 168);
  g.fillText('IN DEVON.', W / 2, 222);
  g.lineWidth = 1.5; g.beginPath(); g.moveTo(W / 2 - 80, 248); g.lineTo(W / 2 + 80, 248); g.stroke();
  // greeked body text in two columns (unreadable on purpose)
  const greek = (x0, y0, w, lines, seed) => {
    const Rg = rng(seed);
    for (let l = 0; l < lines; l++) {
      let x = x0 + (l % 9 === 0 ? 24 : 0);
      const y = y0 + l * 21;
      const end = l % 9 === 8 ? x0 + w * (0.3 + Rg() * 0.5) : x0 + w;
      while (x < end - 8) {
        const ww = 8 + Rg() * 46;
        g.globalAlpha = 0.35 + Rg() * 0.2;
        g.fillRect(x, y - 7, Math.min(ww, end - x), 6);
        if (Rg() < 0.5) g.fillRect(x + 2, y - 10, 3, 3);
        x += ww + 7;
      }
    }
    g.globalAlpha = 1;
  };
  greek(62, 290, 420, 22, 3);
  greek(542, 290, 420, 22, 4);
  // engraving: a line of hoof-shaped marks, as the paper's sketches showed them
  const fy = 820;
  g.save();
  g.strokeStyle = ink; g.lineWidth = 2;
  g.strokeRect(120, 760, W - 240, 210);
  for (let i = 0; i < 6; i++) {
    const x = 190 + i * 128, y = fy + 45 + (i % 2) * 10;
    g.save(); g.translate(x, y); g.rotate(-Math.PI / 2 + 0.05 * (i % 3 - 1));
    // hatched hoof outline: rounded toe, open heel
    g.beginPath();
    g.ellipse(0, 0, 36, 26, 0, Math.PI * 0.18, Math.PI * 1.82);
    g.lineWidth = 6; g.stroke();
    for (let k = -22; k <= 22; k += 5) { g.lineWidth = 1; g.beginPath(); g.moveTo(-26, k); g.lineTo(20, k + 6); g.globalAlpha = 0.45; g.stroke(); g.globalAlpha = 1; }
    g.restore();
  }
  g.font = 'italic 500 22px Newsreader, Georgia, serif';
  g.fillText('Fig. \u2014 The marks, about 4 inches long.', W / 2, 1000);
  g.restore();
  greek(62, 1050, 420, 15, 5);
  greek(542, 1050, 420, 15, 6);
  // folds and wear
  g.strokeStyle = 'rgba(60,40,20,0.25)'; g.lineWidth = 3;
  g.beginPath(); g.moveTo(W / 2, 0); g.lineTo(W / 2, H); g.stroke();
  g.beginPath(); g.moveTo(0, H / 2); g.lineTo(W, H / 2); g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

function candle(h = 0.16, seed = 0) {
  const g = new THREE.Group();
  const stick = new THREE.Group();
  const brass = mats.brass();
  const dish = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.012, 24), brass); stick.add(dish);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.02, 0.05, 12), brass); stem.position.y = 0.03; stick.add(stem);
  const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.016, 0.02, 12), brass); cup.position.y = 0.06; stick.add(cup);
  g.add(stick);
  // tallow candle with drips
  const wax = mats.candleWax();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.0115, 0.0125, h, 14), wax); body.position.y = 0.07 + h / 2; g.add(body);
  const R = rng(seed + 3);
  for (let i = 0; i < 4; i++) {
    const d = new THREE.Mesh(new THREE.CapsuleGeometry(0.0035, 0.02 + R() * 0.04, 3, 6), wax);
    const a = R() * 6.28; d.position.set(Math.cos(a) * 0.012, 0.07 + h - 0.02 - R() * 0.04, Math.sin(a) * 0.012); g.add(d);
  }
  const wick = new THREE.Mesh(new THREE.CylinderGeometry(0.0012, 0.0012, 0.012, 4), new THREE.MeshBasicMaterial({ color: 0x111111 })); wick.position.y = 0.07 + h + 0.006; g.add(wick);
  const flame = new THREE.Mesh(new THREE.SphereGeometry(0.009, 12, 10), mats.flame()); flame.scale.set(0.65, 2.1, 0.65); flame.position.y = 0.07 + h + 0.02; g.add(flame);
  const halo = new THREE.Mesh(new THREE.SphereGeometry(0.02, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 0.8, 0.3), transparent: true, opacity: 0.25, depthWrite: false }));
  halo.position.copy(flame.position); g.add(halo);
  g.userData.flame = flame; g.userData.flameY = 0.07 + h + 0.02;
  shadows(stick); body.castShadow = true;
  return g;
}

export function buildInterior() {
  const scene = new THREE.Scene();
  const world = { scene, anchors: {} };
  scene.fog = makeFog(0x0b0807, 0.05, 0.0);
  scene.userData.moonDir = new THREE.Vector3(-0.6, 0.5, 0.6).normalize();

  const RW = 4.8, RD = 4.0, RH = 2.35;
  const wallT = T.plasterTextures([0.72, 0.66, 0.56], 9);
  const wallM = std(wallT, { roughness: 0.95, normalScale: new THREE.Vector2(1.2, 1.2) });
  wallM.map.wrapS = wallM.map.wrapT = THREE.RepeatWrapping;
  const floorT = T.stoneTextures(81, 0.2);
  const floorM = std(floorT, { roughness: 0.8 });
  const beamM = std(T.woodTextures(83, [0.16, 0.11, 0.08]), { roughness: 0.85 });
  const tableM = std(T.woodTextures(84, [0.42, 0.32, 0.22]), { roughness: 0.7 });
  const darkWood = std(T.woodTextures(85, [0.22, 0.15, 0.1]), { roughness: 0.75 });

  // floor, walls (room open toward +z where cameras sit), ceiling
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(RW, RD + 2), floorM); floor.rotation.x = -Math.PI / 2; floor.position.z = 1; floor.receiveShadow = true; scene.add(floor);
  const wall = (w, h, x, y, z, ry) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h, 8, 8), wallM); m.position.set(x, y, z); m.rotation.y = ry; m.receiveShadow = true; scene.add(m); return m; };
  wall(RW, RH, 0, RH / 2, -RD / 2, 0);
  wall(RD + 2, RH, -RW / 2, RH / 2, 1, Math.PI / 2);
  wall(RD + 2, RH, RW / 2, RH / 2, 1, -Math.PI / 2);
  wall(RW, RH, 0, RH / 2, RD / 2 + 2, Math.PI);
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(RW, RD + 2), std(T.plasterTextures([0.36, 0.3, 0.24], 10))); ceil.rotation.x = Math.PI / 2; ceil.position.set(0, RH, 1); scene.add(ceil);
  for (let i = 0; i < 5; i++) { const b = box(RW, 0.16, 0.14, beamM); b.position.set(0, RH - 0.08, -RD / 2 + 0.5 + i * 1.1); scene.add(b); }
  const sb = box(0.2, 0.2, RD + 2, beamM); sb.position.set(0, RH - 0.2, 1); scene.add(sb);

  // hearth on the left wall: stone surround, iron fire-back, embers
  const hearth = new THREE.Group(); hearth.position.set(-RW / 2 + 0.02, 0, -0.6); hearth.rotation.y = Math.PI / 2; scene.add(hearth);
  const stoneM = std(T.stoneTextures(86, 0.3), { roughness: 0.9 });
  for (const s of [-1, 1]) { const j = box(0.35, 1.3, 0.45, stoneM); j.position.set(s * 0.75, 0.65, 0.2); hearth.add(j); }
  const lint = box(1.9, 0.3, 0.5, beamM); lint.position.set(0, 1.4, 0.2); hearth.add(lint);
  const back = box(1.2, 1.3, 0.1, new THREE.MeshStandardMaterial({ color: 0x0c0a09, roughness: 1 })); back.position.set(0, 0.65, -0.02); hearth.add(back);
  const embers = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), mats.emberGlow());
  embers.scale.set(1.3, 0.25, 0.8); embers.position.set(0, 0.02, 0.18); hearth.add(embers);
  const emberLight = new THREE.PointLight(0xff5a1e, 1.2, 4, 2); emberLight.position.set(0, 0.25, 0.45); hearth.add(emberLight);
  const kettle = new THREE.Mesh(new THREE.SphereGeometry(0.13, 20, 14), mats.iron()); kettle.scale.y = 0.8; kettle.position.set(-0.25, 0.2, 0.2); hearth.add(kettle);

  // window on the back wall: blue snow-light outside
  const win = casement({ w: 0.62, h: 0.78, lit: false, cols: 2, rows: 3 });
  win.position.set(1.1, 1.35, -RD / 2 + 0.02); scene.add(win);
  const outside = new THREE.Mesh(new THREE.PlaneGeometry(0.66, 0.82), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.08, 0.12, 0.2) }));
  outside.position.set(1.1, 1.35, -RD / 2 - 0.15); scene.add(outside);
  win.userData.glass.transparent = true; win.userData.glass.opacity = 0.35;
  const moonIn = new THREE.SpotLight(0x8fa6d8, 6, 7, 0.45, 0.6, 1.5);
  moonIn.position.set(1.4, 2.2, -RD / 2 - 0.8); moonIn.target.position.set(0.2, 0.6, 0.6); scene.add(moonIn, moonIn.target);

  // dresser with plates against the right wall
  const dresser = new THREE.Group(); dresser.position.set(RW / 2 - 0.25, 0, -0.9); dresser.rotation.y = -Math.PI / 2; scene.add(dresser);
  const base = box(1.4, 0.85, 0.45, darkWood); base.position.y = 0.425; dresser.add(base);
  const rack = box(1.4, 1.1, 0.06, darkWood); rack.position.set(0, 1.45, -0.18); dresser.add(rack);
  for (const y of [1.15, 1.55]) { const sh = box(1.4, 0.03, 0.22, darkWood); sh.position.set(0, y, -0.08); dresser.add(sh); }
  const plateM = new THREE.MeshStandardMaterial({ color: 0xcfc6b2, roughness: 0.35 });
  for (let i = 0; i < 5; i++) for (const y of [1.3, 1.7]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.1, 0.015, 24), plateM); p.rotation.x = Math.PI / 2 - 0.2; p.position.set(-0.56 + i * 0.28, y, -0.12); p.castShadow = true; dresser.add(p); }

  // the table with candles and the newspaper
  const table = new THREE.Group(); table.position.set(0, 0, 0.2); scene.add(table);
  const top = rbox(1.6, 0.05, 0.85, 0.01, tableM); top.position.y = 0.76; table.add(top);
  for (const [x, z] of [[-0.7, -0.35], [0.7, -0.35], [-0.7, 0.35], [0.7, 0.35]]) { const l = box(0.06, 0.74, 0.06, tableM); l.position.set(x, 0.37, z); table.add(l); }
  const bench = box(1.4, 0.05, 0.3, tableM); bench.position.set(0, 0.45, -0.75); table.add(bench);
  for (const x of [-0.6, 0.6]) { const l = box(0.05, 0.45, 0.25, tableM); l.position.set(x, 0.22, -0.75); table.add(l); }
  const paperTex = newspaperTexture();
  const paper = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.574, 24, 24), new THREE.MeshStandardMaterial({ map: paperTex, roughness: 0.95 }));
  { // gently curled sheet
    const p = paper.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i); p.setZ(i, 0.012 * Math.cos(x * 7) + 0.006 * (y / 0.287) ** 2 + 0.004 * Math.abs(x) * 10 * (Math.abs(x) < 0.01 ? 1 : 0)); }
    paper.geometry.computeVertexNormals();
  }
  paper.rotation.x = -Math.PI / 2; paper.rotation.z = 0.12; paper.position.set(0.08, 0.792, 0.08); paper.receiveShadow = true; table.add(paper);
  world.anchors.paper = new THREE.Vector3(0.08, 0.792, 0.28);
  const candles = [];
  const candleLights = [];
  for (const [x, z, h, s] of [[-0.45, -0.12, 0.17, 1], [-0.3, 0.18, 0.12, 2], [0.5, -0.2, 0.15, 3]]) {
    const c = candle(h, s); c.position.set(x, 0.785, z); table.add(c); candles.push(c);
    const L = new THREE.PointLight(0xff9a48, 1.8, 6, 2.0); L.position.set(x, 0.785 + c.userData.flameY + 0.02, z + 0.2); scene.add(L);
    candleLights.push(L);
  }
  candleLights[0].castShadow = true; candleLights[0].shadow.mapSize.set(1024, 1024); candleLights[0].shadow.bias = -0.002; candleLights[0].shadow.radius = 4;
  const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.035, 0.1, 18), new THREE.MeshStandardMaterial({ color: 0x5a4632, roughness: 0.6 })); mug.position.set(0.45, 0.835, 0.25); mug.castShadow = true; table.add(mug);
  const bible = rbox(0.17, 0.05, 0.24, 0.008, new THREE.MeshStandardMaterial({ color: 0x241612, roughness: 0.6 })); bible.position.set(-0.55, 0.81, 0.27); bible.rotation.y = 0.3; table.add(bible);
  world.candles = candles; world.candleLights = candleLights;
  scene.add(new THREE.HemisphereLight(0x1c2230, 0x0c0806, 0.12));

  // the household, indoors (no hats; the wife in a linen cap)
  const farmer = makePerson({ sex: 'm', seed: 21, age: 0.55, height: 1.74, beard: 'chops', hairHex: 0x4a3a2c, hairColor: [0.3, 0.23, 0.17],
    coat: 0x4a3a2c, scarf: null, hat: 'none', skin: [0.8, 0.6, 0.5], shape: { nose: 1.1, jaw: 1.1, wide: 1.02 } });
  const wife = makePerson({ sex: 'f', seed: 22, age: 0.45, height: 1.6, hair: 'short', hairHex: 0x3a2a20, dress: 0x2f2a33, shawl: 0x5a2420, hood: false, cap: true, apron: true,
    skin: [0.84, 0.66, 0.57], shape: { wide: 0.95, nose: 0.92, lips: 1.15, jaw: 0.85, browThick: 0.8 } });
  const elder = makePerson({ sex: 'm', seed: 24, age: 0.85, height: 1.68, beard: 'fringe', hairHex: 0xc8c4bc, hairColor: [0.75, 0.73, 0.7],
    coat: 0x2b2b2e, scarf: 0x3d3a36, hat: 'none', skin: [0.82, 0.64, 0.56], shape: { nose: 1.15, wide: 1.0, jaw: 0.95 } });
  const boy = makePerson({ sex: 'm', seed: 26, age: 0.05, height: 1.38, beard: 'none', stubble: 0, hairHex: 0x5a4430, smock: true, hat: 'none', scarf: null,
    skin: [0.86, 0.68, 0.58], shape: { nose: 0.85, wide: 0.95, jaw: 0.85 } });
  for (const p of [farmer, wife, elder, boy]) scene.add(p.root);
  world.actors = { farmer, wife, elder, boy };
  shadows(scene);
  for (const L of candleLights) L.castShadow = L === candleLights[0];

  world.reset = () => {};
  world.update = (t) => {
    candles.forEach((c, i) => {
      const f = flicker(t, i * 3.1);
      const fl = c.userData.flame;
      fl.scale.set(0.65, 2.1 * (0.85 + 0.25 * f), 0.65);
      fl.rotation.z = Math.sin(t * 7 + i) * 0.08 * (world.gutter || 0) + Math.sin(t * 2.3 + i) * 0.03;
      candleLights[i].intensity = (world.candleLevel ?? 1) * 1.8 * (0.82 + 0.3 * f) * (1 - (world.gutter || 0) * 0.35 * (0.5 + 0.5 * Math.sin(t * 23 + i * 2)));
    });
    emberLight.intensity = 1.1 * (0.85 + 0.2 * flicker(t, 9));
  };
  return world;
}
