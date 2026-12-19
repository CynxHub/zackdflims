// SCENE 2 — the next morning: a door creaks open onto prints at the threshold; the places named in
// the press; a long single-file trail across fresh snow.
import * as THREE from 'three';
import { at, line, cam } from './common.js';
import { kf, easeInOut, smooth, range, handheld, aim, pathAt, lerp, easeOut, clamp, flicker } from '../engine/util.js';
import { withPose, walkPose, lerpPose, STAND } from '../engine/human.js';
import { toScreen } from '../film.js';
import { PRINT_LEN } from '../engine/footprints.js';

// hang a lantern from a hand joint
export function holdLantern(person, lamp, side = 'r', t = 0, seed = 0) {
  const wr = person.j[side + 'Wr'];
  person.root.updateMatrixWorld(true);
  const p = wr.getWorldPosition(new THREE.Vector3());
  lamp.visible = true;
  lamp.position.set(p.x, p.y - 0.36, p.z);
  lamp.rotation.set(Math.sin(t * 2.1 + seed) * 0.05, 0, Math.sin(t * 1.7 + seed) * 0.06);
  const L = lamp.userData.light;
  if (L) { L.visible = true; L.intensity = 2.6 * flicker(t, seed); }
}

export function scene2() {
  const s2 = line(1).s - 0.35;
  const cutMap = at('appeared') - 0.06;
  const cutTrail = at('forming') - 0.08;
  return [
    {
      name: '2a door at dawn', world: 'village', start: s2, camera: cam(40), in: { type: 'dissolve', dur: 0.35 },
      update(w, lt, t) {
        w.setLook('dawn');
        const D = w.anchors.door;
        const farmer = w.actors.farmer;
        farmer.root.visible = true;
        // door creaks open, warm light spills out, the farmer steps over the threshold and looks down
        const open = easeInOut(range(lt, 0.05, 0.9));
        w.doorCottage.userData.door.userData.pivot.rotation.y = open * 1.55;
        w.doorLight.intensity = open * 3.0 * flicker(t, 3);
        w.doorPool.userData.setStrength(open * 0.35);
        const step = easeInOut(range(lt, 0.35, 1.05));
        farmer.root.position.set(D.x + lerp(0.45, -0.5, step), 0.12 * (1 - step), D.z + 0.05);
        farmer.root.rotation.y = -Math.PI / 2;
        const walking = range(lt, 0.35, 1.05) < 1 && lt > 0.35;
        const look = smooth(range(t, at('footprints') - 0.15, at('footprints') + 0.35));
        let pose = walking ? walkPose(range(lt, 0.35, 1.05) * 1.1, 0.6) : withPose({});
        pose = lerpPose(pose, withPose({ neck: [0.35, 0.15, 0], head: [0.3, 0.2, 0], chest: [0.1, 0, 0] }), look);
        pose.rSh = [-0.25, 0, -0.15]; pose.rEl = [-0.35, 0, 0]; pose.rCurl = 1.1;
        pose.lSh = [-0.4 * (1 - look) - 0.2, 0.2, 0.25]; pose.lEl = [-1.0, 0, 0]; // hand on the door frame, then lowered
        farmer.setPose(pose);
        farmer.idle(t, 0.6, 1);
        farmer.head.set({ browDown: 0.5 * look, browUp: 0.6 * smooth(range(lt, 1.2, 1.5)), open: 1 + 0.25 * look, jaw: 0.25 * look, lookY: 0.2 * look, lookX: 0.1 });
        holdLantern(farmer, w.lamp, 'r', t, 2);
        // camera: low in the street, in line with the gap in the garden wall, prints leading to the step
        const u = easeOut(lt / 1.6);
        const pos = [lerp(0.1, 0.55, u), lerp(0.4, 0.48, u), D.z + lerp(1.3, 1.0, u)];
        const tgt = [D.x, lerp(0.95, 1.05, u), D.z + 0.05];
        aim(this.camera, pos, tgt, 0, handheld(t, 0.7, 9));
        w.shadowAt(D.x - 1.5, 0, D.z + 1, 5);
        return {
          exposure: 1.05,
          dof: { focus: new THREE.Vector3(...pos).distanceTo(new THREE.Vector3(D.x - 0.5, 1, D.z)), aperture: 10, maxCoc: 18 },
          bloom: { strength: 0.5, radius: 0.55, threshold: 2.0 },
          grade: { vignette: 0.5, saturation: 0.72, lift: [0.0, 0.01, 0.03], gain: [1.0, 0.98, 0.95] },
          labels: [{ kind: 'place', text: 'The next morning', sub: 'Friday, 9 February 1855', t0: s2 + 0.15, t1: cutMap, y: 290 }],
        };
      },
    },
    {
      name: '2b map', world: 'map', start: cutMap, camera: cam(32, 0.5, 400),
      update(w, lt, t) {
        const D = cutTrail - cutMap;
        const u = easeInOut(lt / (D + 0.4));
        // near top-down over the coast, north up: Topsham at the top, Teignmouth at the bottom
        aim(this.camera, [lerp(-0.3, -0.35, u), lerp(52, 45, u), lerp(10.5, 9.6, u)], [-0.3, 0, lerp(1.6, 1.4, u)], lerp(0.025, -0.015, u), handheld(t, 0.2, 3));
        const labels = w.towns.map((tw, i) => ({
          kind: 'mapPin', text: tw.name, align: tw.align, t0: cutMap + 0.12 + i * 0.2, t1: cutTrail + 0.4,
          screen: toScreen(this.camera, tw.pos),
        }));
        labels.push({ kind: 'chip', tag: 'Reported', text: 'Places named in The Times, 16 February 1855', t0: cutMap + 0.05, t1: cutTrail + 0.4, y: 300, w: 820 });
        return {
          exposure: 1.2,
          bloom: { strength: 0.8, radius: 0.5, threshold: 0.8 },
          grade: { vignette: 0.55, saturation: 0.7 },
          labels,
        };
      },
    },
    {
      name: '2c the long trail', world: 'field', start: cutTrail, camera: cam(34),
      update(w, lt, t) {
        w.setLook('dawn');
        const D = line(2).s - 0.3 - cutTrail;
        const u = range(lt, 0, D);
        // begin close over one print (with its size), then race low along the trail
        const ease = u < 0.35 ? 0 : easeInOut((u - 0.35) / 0.65);
        const z = lerp(9.2, -24, ease) - lt * 0.25;
        const y = lerp(0.55, 1.5, ease);
        const x = 0.75 - ease * 0.4;
        const look = [0.1, 0, z - lerp(1.6, 9, ease)];
        aim(this.camera, [x, y, z], look, -0.03 * ease, handheld(t, 0.5, 5));
        w.shadowAt(0, 0, z - 4, 8);
        const prints = w.trail.userData.prints;
        const p = prints.reduce((b, q) => (Math.abs(q.pos.z - (z - 1.0)) < Math.abs(b.pos.z - (z - 1.0)) ? q : b), prints[0]);
        const dir = new THREE.Vector3(Math.sin(p.heading), 0, Math.cos(p.heading));
        const m0 = toScreen(this.camera, p.pos.clone().addScaledVector(dir, -PRINT_LEN / 2).add(new THREE.Vector3(0.09, 0, 0)));
        const m1 = toScreen(this.camera, p.pos.clone().addScaledVector(dir, PRINT_LEN / 2).add(new THREE.Vector3(0.09, 0, 0)));
        return {
          exposure: 0.85,
          dof: { focus: lerp(1.15, 9, ease), aperture: lerp(16, 6, ease), maxCoc: 18 },
          bloom: { strength: 0.35, radius: 0.5, threshold: 2.2 },
          grade: { vignette: 0.5, saturation: 0.7, lift: [0.0, 0.01, 0.03] },
          labels: [
            { kind: 'chip', tag: 'As reported', text: 'About 4 inches long, in a single line, some 8 inches apart', sub: 'Illustrated London News, 24 Feb 1855', t0: cutTrail + 0.1, t1: cutTrail + D, y: 300, w: 820 },
          ],
        };
      },
    },
  ];
}
