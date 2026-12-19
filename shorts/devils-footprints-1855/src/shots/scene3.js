// SCENE 3 — where the prints were reported: villagers puzzling over them in a yard, then the
// claims themselves (rooftops, behind locked gates, beyond a high wall), each tagged as reported.
import * as THREE from 'three';
import { at, line, cam } from './common.js';
import { easeInOut, smooth, range, handheld, aim, lerp, easeOut, flicker } from '../engine/util.js';
import { withPose, lerpPose } from '../engine/human.js';
import { holdLantern } from './scene2.js';
import { YARD } from '../worlds/village.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const Y = YARD;

// crouched over a print, one hand reaching toward it
const CROUCH = withPose({
  drop: 0.42, pelvis: [0.25, 0, 0], spine: [0.35, 0, 0], chest: [0.2, 0, 0], neck: [0.25, 0, 0], head: [0.25, 0, 0],
  lHip: [-1.75, 0, 0.18], rHip: [-1.25, 0, -0.12], lKn: [2.2, 0, 0], rKn: [2.0, 0, 0], lAn: [-0.55, 0, 0], rAn: [-0.8, 0, 0],
  lSh: [-0.35, 0, 0.3], lEl: [-0.6, 0, 0], rSh: [-1.0, 0, -0.1], rEl: [-0.35, 0, 0], rWr: [0.3, 0, 0], lCurl: 0.7, rCurl: 0.2,
});
const ARMS_FOLDED = { lSh: [-0.55, 0, 0.35], lEl: [-1.9, 0.4, 0], rSh: [-0.5, 0, -0.35], rEl: [-1.9, -0.4, 0], lCurl: 0.8, rCurl: 0.8 };
const HAND_TO_MOUTH = { rSh: [-0.9, 0, -0.35], rEl: [-2.25, -0.2, 0], rWr: [0.2, 0, 0], rCurl: 0.6, lSh: [-0.3, 0, 0.2], lEl: [-1.3, 0, 0], lCurl: 0.7 };

function placeVillagers(w, t, look = 1) {
  const { farmer, wife, labourer, elder } = w.actors;
  for (const p of [farmer, wife, labourer, elder]) p.root.visible = true;
  // farmer crouched beside the prints, looking at them
  farmer.root.position.set(Y.x - 2.25, 0, Y.z + 7.9); farmer.root.rotation.y = 2.25;
  farmer.setPose(CROUCH); farmer.idle(t, 0.6, 1);
  farmer.head.set({ browDown: 0.7, frown: 0.5, jaw: 0.1, open: 0.9, lookY: 0.35 });
  // labourer leaning in, hands on knees
  labourer.root.position.set(Y.x - 1.0, 0, Y.z + 8.9); labourer.root.rotation.y = -2.6;
  labourer.setPose(withPose({ spine: [0.35, 0, 0], chest: [0.2, 0, 0], neck: [0.3, 0, 0], head: [0.2, 0.1, 0], lHip: [-0.25, 0, 0.05], rHip: [-0.2, 0, -0.05], lKn: [0.3, 0, 0], rKn: [0.3, 0, 0], lSh: [-0.6, 0, 0.15], rSh: [-0.6, 0, -0.15], lEl: [-0.3, 0, 0], rEl: [-0.3, 0, 0] }));
  labourer.idle(t, 0.8, 2);
  labourer.head.set({ browUp: 0.5, browDown: 0.3, jaw: 0.25, open: 1.05, lookY: 0.3 });
  // the wife a step back, hand to her mouth
  wife.root.position.set(Y.x - 3.3, 0, Y.z + 9.6); wife.root.rotation.y = 2.6;
  wife.setPose(withPose({ neck: [0.25, 0, 0], head: [0.15, -0.1, 0], ...HAND_TO_MOUTH })); wife.idle(t, 1, 3);
  wife.head.set({ browUp: 0.9, jaw: 0.15, open: 1.15, lookY: 0.25 });
  // the elder with the lantern, arms folded against the cold
  elder.root.position.set(Y.x - 2.0, 0, Y.z + 10.4); elder.root.rotation.y = Math.PI - 0.1;
  elder.setPose(withPose({ neck: [0.3, 0, 0], head: [0.2, 0, 0], ...ARMS_FOLDED, rSh: [-0.3, 0, -0.15], rEl: [-0.4, 0, 0], rCurl: 1.1 })); elder.idle(t, 0.7, 4);
  elder.head.set({ browDown: 0.8, frown: 0.7, open: 0.85, lookY: 0.3 });
  holdLantern(elder, w.lamp, 'r', t, 5);
  // a second lantern set down on the snow beside the prints
  const l2 = w.lamp2; l2.visible = true; l2.position.set(Y.x - 1.6, 0.0, Y.z + 7.45); l2.rotation.set(0, 0.4, 0);
  if (l2.userData.light) { l2.userData.light.visible = true; l2.userData.light.intensity = 3.2 * flicker(t, 8); }
}

export function scene3() {
  const s3 = line(2).s - 0.3;
  const cFace = at('was') - 0.05;
  const cRoof = at('rooftops') - 0.16;
  const cGate = at('behind') - 0.1;
  const cWall = at('beyond') - 0.12;
  const end3 = line(4).s - 0.37;
  return [
    {
      name: '3a villagers at the prints', world: 'village', start: s3, camera: cam(36),
      update(w, lt, t) {
        w.setLook('dawn');
        placeVillagers(w, t);
        const u = easeInOut(lt / (cFace - s3 + 0.3));
        // a low slide across the trail toward the group
        const pos = [lerp(Y.x - 0.2, Y.x - 0.9, u), lerp(0.28, 0.45, u), lerp(Y.z + 5.3, Y.z + 5.9, u)];
        const tgt = [Y.x - 2.1, lerp(0.55, 0.8, u), Y.z + 8.6];
        aim(this.camera, pos, tgt, 0.02, handheld(t, 0.6, 11));
        w.shadowAt(Y.x - 2, 0, Y.z + 8, 5);
        return {
          exposure: 1.0,
          dof: { focus: V(...pos).distanceTo(V(Y.x - 2.1, 0.6, Y.z + 8.3)), aperture: 9, maxCoc: 18 },
          bloom: { strength: 0.35, radius: 0.5, threshold: 2.2 },
          grade: { vignette: 0.55, saturation: 0.7, lift: [0, 0.01, 0.03] },
        };
      },
    },
    {
      name: '3b faces at the prints', world: 'village', start: cFace, camera: cam(30), in: { type: 'dissolve', dur: 0.18 },
      update(w, lt, t) {
        w.setLook('dawn');
        placeVillagers(w, t);
        const f = w.actors.farmer;
        // he looks up from the print, baffled; behind him the others stare
        const up = smooth(range(lt, 0.25, 0.9));
        f.setPose(lerpPose(CROUCH, { ...CROUCH, neck: [0.0, 0.1, 0], head: [-0.12, 0.2, 0], spine: [0.22, 0, 0] }, up));
        f.idle(t, 0.6, 1);
        f.head.set({ browDown: lerp(0.7, 0.3, up), browUp: up * 0.6, frown: 0.6, jaw: 0.12 + up * 0.12, open: 0.95 + up * 0.2, lookY: lerp(0.35, -0.05, up), lookX: -0.2 * up });
        const wf = w.actors.wife;
        wf.head.set({ browUp: 1, frown: 0.25, jaw: 0.2, open: 1.2, lookY: 0.2 });
        f.root.updateMatrixWorld(true);
        const hp = f.j.head.getWorldPosition(new THREE.Vector3());
        const fwd = V(Math.sin(f.root.rotation.y), 0, Math.cos(f.root.rotation.y));
        const side = V(fwd.z, 0, -fwd.x);
        const k = easeInOut(lt / (cRoof - cFace + 0.2));
        // over his shoulder, down onto the print he points at; the others stand beyond, out of focus
        const pr = w.examined.userData.prints[w.examined.userData.prints.length - 4].pos;
        const pos = hp.clone().addScaledVector(fwd, lerp(-0.25, -0.15, k)).addScaledVector(side, lerp(-0.5, -0.42, k)).add(V(0, lerp(0.55, 0.4, k), 0));
        const tgt = pr.clone().lerp(hp, lerp(0.05, 0.2, k));
        aim(this.camera, pos.toArray(), tgt.toArray(), -0.03, handheld(t, 0.5, 13));
        w.shadowAt(hp.x, 0, hp.z, 3.5);
        return {
          exposure: 1.15,
          dof: { focus: pos.distanceTo(pr) * 0.95, aperture: 10, maxCoc: 20 },
          bloom: { strength: 0.35, radius: 0.5, threshold: 2.2 },
          grade: { vignette: 0.6, saturation: 0.75, lift: [0, 0.01, 0.03] },
        };
      },
    },
    {
      name: '3c rooftop', world: 'village', start: cRoof, camera: cam(34),
      update(w, lt, t) {
        w.setLook('dawn');
        const S = w.anchors.shed, ry = w.anchors.shedRidgeY;
        // low over the eaves, looking up the snowy slope: the line of prints climbs to the ridge and over
        const u = easeInOut(range(lt, 0, cGate - cRoof + 0.2));
        const pos = [S.x + lerp(0.9, 0.6, u), lerp(2.75, ry + 0.25, u), S.z + lerp(3.3, 2.4, u)];
        const tgt = [S.x - 0.25, lerp(ry - 0.1, ry - 0.3, u), S.z - lerp(0.2, 1.2, u)];
        aim(this.camera, pos, tgt, -0.03, handheld(t, 0.5, 15));
        w.shadowAt(S.x, ry, S.z, 4);
        return {
          exposure: 1.0,
          dof: { focus: V(...pos).distanceTo(V(...tgt)), aperture: 6, maxCoc: 16 },
          bloom: { strength: 0.35, radius: 0.5, threshold: 2.2 },
          grade: { vignette: 0.55, saturation: 0.68, lift: [0, 0.01, 0.03] },
          labels: [{ kind: 'chip', tag: 'Reported', text: 'On the tops of houses and narrow walls', sub: 'Illustrated London News, 24 Feb 1855', t0: cRoof + 0.05, t1: cGate, y: 300, w: 860 }],
        };
      },
    },
    {
      name: '3d locked gate', world: 'village', start: cGate, camera: cam(34),
      update(w, lt, t) {
        w.setLook('dawn');
        const G = w.anchors.gate;
        // a lantern left hanging on the gate post lights the chain
        const l2 = w.lamp2, Lk = w.anchors.lock; l2.visible = true; l2.position.set(Lk.x + 0.38, 1.55, Lk.z + 0.18);
        if (l2.userData.light) { l2.userData.light.visible = true; l2.userData.light.intensity = 3.0 * flicker(t, 9); }
        // the chained gate from the lane, then up and over: the prints carry on inside
        const u = easeInOut(range(lt, 0.25, cWall - cGate + 0.2));
        const pos = [G.x + lerp(0.75, 0.3, u), lerp(1.25, 2.85, u), G.z + lerp(3.0, 1.2, u)];
        const tgt = [G.x + lerp(0.25, -0.1, u), lerp(0.95, 0.0, u), G.z - lerp(0.0, 3.2, u)];
        aim(this.camera, pos, tgt, 0.01, handheld(t, 0.5, 16));
        w.shadowAt(G.x, 0, G.z - 2, 5);
        return {
          dof: { focus: V(...pos).distanceTo(V(...tgt)) * lerp(1, 0.75, u), aperture: 6, maxCoc: 16 },
          exposure: 1.25,
          bloom: { strength: 0.35, radius: 0.5, threshold: 2.2 },
          grade: { vignette: 0.58, saturation: 0.68, lift: [0, 0.01, 0.03] },
          labels: [{ kind: 'chip', tag: 'Reported', text: 'In gardens and courtyards enclosed by high walls and palings', sub: 'Illustrated London News, 24 Feb 1855', t0: cGate + 0.05, t1: cWall, y: 300, w: 860 }],
        };
      },
    },
    {
      name: '3e the high wall', world: 'village', start: cWall, camera: cam(36),
      update(w, lt, t) {
        w.setLook('dawn');
        const B = w.anchors.bigWall;
        // the trail runs straight to the foot of the wall (a man for scale)... the camera rises: it carries on beyond
        const lab = w.actors.labourer;
        lab.root.visible = true; lab.root.position.set(B.x - 1.5, 0, B.z + 1.0); lab.root.rotation.y = 1.75;
        lab.setPose(withPose({ neck: [-0.35, 0, 0], head: [-0.3, 0.1, 0], spine: [-0.05, 0, 0], lSh: [0.05, 0, 0.1], rSh: [0.05, 0, -0.1], lEl: [-0.2, 0, 0], rEl: [-0.2, 0, 0] }));
        lab.idle(t, 1, 6); lab.head.set({ browUp: 0.8, jaw: 0.2, open: 1.15, lookY: -0.4 });
        holdLantern(lab, w.lamp, 'r', t, 6);
        const u = easeInOut(range(lt, 0.1, end3 - cWall));
        const pos = [B.x - lerp(7.6, 1.3, u), lerp(1.0, 6.2, u), B.z + lerp(1.8, 0.5, u)];
        const tgt = [B.x + lerp(0, 4.0, u), lerp(2.3, 0.0, u), B.z + lerp(0.7, -2.6, u)];
        aim(this.camera, pos, tgt, lerp(0.02, -0.02, u), handheld(t, 0.4, 17));
        w.shadowAt(B.x + 1, 0, B.z - 1, 7);
        return {
          exposure: 1.2,
          dof: { focus: V(...pos).distanceTo(V(...tgt)), aperture: 5, maxCoc: 14 },
          bloom: { strength: 0.35, radius: 0.5, threshold: 2.2 },
          grade: { vignette: 0.58, saturation: 0.66, lift: [0, 0.01, 0.03] },
          labels: [{ kind: 'chip', tag: 'Reported', text: 'Tracks on both sides of a wall about 14 feet high', sub: 'Illustrated London News, 24 Feb 1855', t0: cWall + 0.05, t1: end3 + 0.1, y: 300, w: 860 }],
        };
      },
    },
  ];
}
