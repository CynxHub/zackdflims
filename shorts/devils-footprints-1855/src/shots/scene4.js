// SCENE 4 — fear by candlelight; what the newspapers carried (a labelled reconstruction); and a
// brief, unmistakably labelled glimpse of the superstition itself.
import * as THREE from 'three';
import { at, line, cam } from './common.js';
import { easeInOut, smooth, range, handheld, aim, lerp, easeOut } from '../engine/util.js';
import { withPose, lerpPose } from '../engine/human.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

const SEATED = withPose({
  drop: 0.47, lHip: [-1.5, 0, 0.12], rHip: [-1.5, 0, -0.12], lKn: [1.5, 0, 0], rKn: [1.5, 0, 0], lAn: [0.05, 0, 0], rAn: [0.05, 0, 0],
  spine: [0.12, 0, 0], chest: [0.08, 0, 0],
  lSh: [-0.75, 0, 0.18], rSh: [-0.75, 0, -0.18], lEl: [-1.1, -0.3, 0], rEl: [-1.1, 0.3, 0], lCurl: 0.7, rCurl: 0.7,
});

function household(w, t, fear) {
  const { farmer, wife, elder, boy } = w.actors;
  // the old man at the table, hands clasped
  elder.root.position.set(0.05, 0, -0.5); elder.root.rotation.y = 0;
  elder.setPose(lerpPose(SEATED, { ...SEATED, neck: [0.15, 0, 0], head: [0.1, 0, 0] }, 0.5)); elder.idle(t, 0.8, 1);
  elder.head.set({ browDown: 0.6, browUp: 0.3 * fear, frown: 0.8, jaw: 0.05 + 0.1 * fear, open: 0.85 + 0.15 * fear, lookY: 0.25, lookX: 0.05 });
  // the wife standing at the end of the table, hand at her mouth
  wife.root.position.set(-1.0, 0, 0.05); wife.root.rotation.y = 1.25;
  wife.setPose(withPose({ neck: [0.15, 0, 0], head: [0.05, -0.15, 0], rSh: [-0.9, 0, -0.35], rEl: [-2.2, -0.2, 0], rCurl: 0.6, lSh: [-0.35, 0, 0.25], lEl: [-1.2, 0, 0], lCurl: 0.7 }));
  wife.idle(t, 1.1, 2);
  wife.head.set({ browUp: 0.7 + 0.3 * fear, frown: 0.2, jaw: 0.12, open: 1.1 + 0.15 * fear, lookY: 0.15, lookX: 0.2 });
  // the farmer behind, arms folded; he turns toward the window when the candles gutter
  farmer.root.position.set(0.75, 0, -1.05); farmer.root.rotation.y = lerp(-0.35, -0.9, fear);
  farmer.setPose(withPose({ lSh: [-0.55, 0, 0.35], lEl: [-1.9, 0.4, 0], rSh: [-0.5, 0, -0.35], rEl: [-1.9, -0.4, 0], lCurl: 0.8, rCurl: 0.8, neck: [0.05, lerp(0, -0.35, fear), 0] }));
  farmer.idle(t, 0.9, 3);
  farmer.head.set({ browDown: 0.8 - 0.4 * fear, browUp: 0.5 * fear, frown: 0.6, open: 0.9 + 0.2 * fear, lookX: -0.3 * fear });
  // the boy pressed against his mother's skirts
  boy.root.position.set(-1.3, 0, -0.45); boy.root.rotation.y = 0.9;
  boy.setPose(withPose({ neck: [-0.15, 0.2, 0], lSh: [-0.6, 0, 0.3], lEl: [-0.8, 0, 0], rSh: [-0.2, 0, -0.15] }));
  boy.idle(t, 1.2, 4);
  boy.head.set({ browUp: 0.9, jaw: 0.1, open: 1.25, lookY: -0.1, lookX: 0.3 });
}

export function scene4() {
  const s4 = line(4).s - 0.37;
  const cPaper = at('wandered') - 0.1;
  const cSpec = at('while') - 0.15;
  const end4 = line(5).s - 0.3;
  const devil = at('devil', 1);
  return [
    {
      name: '4a candlelit room', world: 'interior', start: s4, camera: cam(34), in: { type: 'dip', dur: 0.25 },
      update(w, lt, t) {
        const fear = smooth(range(t, devil - 0.1, devil + 0.7));
        w.gutter = fear; w.candleLevel = 1 - 0.15 * fear;
        household(w, t, fear);
        const u = easeInOut(lt / (cPaper - s4 + 0.3));
        const pos = [lerp(0.95, 0.6, u), lerp(1.35, 1.3, u), lerp(2.9, 2.1, u)];
        const tgt = [lerp(-0.35, -0.25, u), lerp(1.05, 1.1, u), -0.4];
        aim(this.camera, pos, tgt, 0.01, handheld(t, 0.5, 21));
        return {
          exposure: 1.5,
          dof: { focus: V(...pos).distanceTo(V(-0.3, 1.15, -0.2)), aperture: 8, maxCoc: 20 },
          bloom: { strength: 0.6, radius: 0.6, threshold: 1.6 },
          grade: { vignette: 0.7, grain: 0.06, saturation: 0.85, lift: [0.01, 0.005, 0.0], gain: [1.03, 0.97, 0.88] },
        };
      },
    },
    {
      name: '4b the newspaper', world: 'interior', start: cPaper, camera: cam(30),
      update(w, lt, t) {
        w.gutter = 0.4; w.candleLevel = 0.95;
        household(w, t, 1);
        const P = w.anchors.paper;
        const u = easeInOut(lt / (cSpec - cPaper + 0.2));
        const pos = [P.x + lerp(-0.12, 0.05, u), P.y + lerp(0.5, 0.42, u), P.z + lerp(0.18, 0.08, u)];
        const tgt = [P.x + lerp(-0.04, 0.02, u), P.y, P.z - lerp(0.15, 0.05, u)];
        aim(this.camera, pos, tgt, lerp(0.12, 0.05, u), handheld(t, 0.3, 22));
        return {
          exposure: 1.6,
          dof: { focus: V(...pos).distanceTo(V(...tgt)), aperture: 10, maxCoc: 18 },
          bloom: { strength: 0.5, radius: 0.6, threshold: 1.6 },
          grade: { vignette: 0.65, grain: 0.06, saturation: 0.8, gain: [1.04, 0.97, 0.86] },
          labels: [{ kind: 'chip', tag: 'Reconstruction', text: 'After the Illustrated London News, 24 February 1855', sub: 'Heading as printed; body text not reproduced', t0: cPaper + 0.1, t1: cSpec, y: 1330, w: 860 }],
        };
      },
    },
    {
      name: '4c speculation', world: 'village', start: cSpec, camera: cam(32), in: { type: 'dip', dur: 0.12 },
      update(w, lt, t) {
        w.setLook('deepnight');
        const F = w.figure;
        F.visible = true;
        F.position.set(-0.6, 0, -21); F.rotation.y = 0.15;
        F.userData.head.rotation.x = 0.25 + smooth(range(lt, 0.6, 1.6)) * 0.12;
        const u = easeOut(lt / (end4 - cSpec + 0.2));
        const pos = [lerp(0.5, 0.4, u), lerp(0.55, 0.62, u), lerp(-4, -7.2, u)];
        aim(this.camera, pos, [-0.4, 1.25, -21], 0, handheld(t, 0.5, 23));
        w.shadowAt(0, 0, -12, 12);
        return {
          exposure: 1.35,
          dof: { focus: 9, aperture: 6, maxCoc: 16 },
          bloom: { strength: 0.6, radius: 0.7, threshold: 1.0 },
          grade: { vignette: 0.85, grain: 0.09, saturation: 0.35, contrast: 1.15, flicker: 0.12, ca: 0.004 },
          labels: [{ kind: 'speculation', t0: cSpec + 0.02, t1: end4 + 0.05, y: 300 }],
        };
      },
    },
  ];
}
