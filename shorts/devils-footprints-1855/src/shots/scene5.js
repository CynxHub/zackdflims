// SCENE 5 — explanations offered then and since (each tagged as a theory), then back to the empty
// village at night, following the prints into the fog... one more print, a footstep, black.
import * as THREE from 'three';
import { at, line, cam } from './common.js';
import { easeInOut, smooth, range, handheld, aim, lerp, easeOut, clamp, flicker } from '../engine/util.js';
import { withPose } from '../engine/human.js';
import { FINAL_STEP } from './timing-marks.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);
const setInst = (mesh, i, x, y, z, yaw, sc = 1, sy = sc) => { Q.setFromAxisAngle(UP, yaw); M.compose(V(x, y, z), Q, V(sc, sy, sc)); mesh.setMatrixAt(i, M); };

export function scene5() {
  const s5 = line(5).s - 0.3;
  const cSnow = at('unusual') - 0.12;
  const cHoax = at('even') - 0.12;
  const s6 = line(6).s - 0.3;
  return [
    {
      name: '5a badger', world: 'field', start: s5, camera: cam(30), in: { type: 'dip', dur: 0.15 },
      update(w, lt, t) {
        w.setLook('dawn');
        const b = w.badger, trk = w.badgerTrack;
        const x = 17.2 + lt * 0.55, z = -2.1;
        b.root.visible = true; b.root.position.set(x, w.heightAt(x, z), z); b.root.rotation.y = Math.PI / 2;
        b.walk(lt * 1.6, t);
        // its track: fore and hind feet land close together, in a near-single line
        let n = 0;
        for (let k = 0; k < 40; k++) {
          const px = 13.5 + k * 0.11;
          if (px > x - 0.22) break;
          setInst(trk.mesh, n++, px, w.heightAt(px, z), z + (k % 2 ? 0.045 : -0.045), Math.PI / 2, 1);
        }
        trk.mesh.count = n; trk.mesh.instanceMatrix.needsUpdate = true;
        const pos = [x + lerp(2.3, 2.1, lt), lerp(0.62, 0.68, lt), z + lerp(1.55, 1.4, lt)];
        aim(this.camera, pos, [x - 0.05, 0.12, z], 0.02, handheld(t, 0.4, 31));
        w.shadowAt(x, 0, z, 3);
        return {
          exposure: 1.15,
          dof: { focus: V(...pos).distanceTo(V(x, 0.15, z)), aperture: 12, maxCoc: 20 },
          bloom: { strength: 0.3, radius: 0.5, threshold: 2.2 },
          grade: { vignette: 0.55, saturation: 0.72, lift: [0, 0.01, 0.03] },
          labels: [{ kind: 'chip', tag: 'Theory', color: '#e6c07a', text: 'A badger, suggested by the naturalist Richard Owen', sub: 'Illustrated London News, 3 March 1855', t0: s5 + 0.08, t1: cSnow, y: 300, w: 860 }],
        };
      },
    },
    {
      name: '5b small animals and thaw', world: 'field', start: cSnow, camera: cam(30),
      update(w, lt, t) {
        w.setLook('dawn');
        const mt = w.mouseTrack, S = mt.start;
        const D = cHoax - cSnow;
        const hops = 6, hopT = 0.16;
        const hk = lt / hopT;
        const thaw = smooth(range(lt, D * 0.45, D * 0.95));
        // the mouse bounds along, leaving paired marks; then the marks soften and spread
        const m = w.mouse;
        const done = Math.min(hk, hops);
        m.root.visible = hk < hops + 1.5;
        m.root.position.set(S.x + done * 0.15, S.y, S.z); m.root.rotation.y = Math.PI / 2;
        m.hop(hk < hops ? hk % 1 : 1);
        let n = 0, nt = 0;
        for (let i = 0; i < hops; i++) {
          if (i + 1 > hk) break;
          const px = S.x + (i + 1) * 0.15 - 0.02;
          const sc = 1 - thaw * 0.9;
          for (const dz of [-0.012, 0.012]) setInst(mt.mesh, n++, px, S.y, S.z + dz, Math.PI / 2, Math.max(0.05, sc));
          setInst(mt.thaw, nt++, px - 0.01, S.y, S.z, Math.PI / 2 + (i % 2 ? 0.08 : -0.06), lerp(0.25, 0.92, thaw), lerp(0.1, 1, thaw));
        }
        mt.mesh.count = n; mt.thaw.count = thaw > 0.01 ? nt : 0;
        mt.mesh.instanceMatrix.needsUpdate = true; mt.thaw.instanceMatrix.needsUpdate = true;
        const cx = S.x + 0.45;
        const pos = [cx + lerp(-0.1, 0.1, lt / D), lerp(0.55, 0.7, lt / D), S.z + lerp(0.95, 1.05, lt / D)];
        aim(this.camera, pos, [cx, S.y, S.z - 0.02], 0.02, handheld(t, 0.3, 32));
        w.shadowAt(cx, 0, S.z, 1.5);
        return {
          exposure: 1.15,
          dof: { focus: V(...pos).distanceTo(V(cx, S.y, S.z)), aperture: 16, maxCoc: 22 },
          bloom: { strength: 0.3, radius: 0.5, threshold: 2.2 },
          grade: { vignette: 0.55, saturation: 0.72, lift: [0, 0.01, 0.03] },
          labels: [
            { kind: 'chip', tag: 'Theory', color: '#e6c07a', text: 'Mice or other small animals, hopping', sub: 'Thomas Fox, Illustrated London News, 10 March 1855', t0: cSnow + 0.05, t1: cSnow + D * 0.5, y: 300, w: 860 },
            { kind: 'chip', tag: 'Theory', color: '#e6c07a', text: 'Thaw and refreezing can blur and enlarge small tracks', t0: cSnow + D * 0.5, t1: cHoax + 0.05, y: 300, w: 860 },
          ],
        };
      },
    },
    {
      name: '5c hoax', world: 'field', start: cHoax, camera: cam(32),
      update(w, lt, t) {
        w.setLook('deepnight');
        const h = w.hoaxer, st = w.stamp, prints = w.hoaxPrints;
        const P = prints.userData.prints;
        // he presses an iron hoof on a pole into the snow, one mark at a time
        const cyc = 0.62, k = lt / cyc, ph = k % 1, step = Math.floor(k);
        const idx = Math.min(P.length - 1, 12 + step);
        const tgt = P[idx];
        const down = ph < 0.35 ? smooth(ph / 0.35) : 1 - smooth((ph - 0.55) / 0.4);
        prints.visible = true; prints.count = idx + (ph > 0.3 ? 1 : 0);
        h.root.visible = true;
        h.root.position.set(tgt.pos.x - 0.25, 0, tgt.pos.z + 0.62); h.root.rotation.y = Math.PI + 0.35;
        h.setPose(withPose({ spine: [0.3 + down * 0.1, 0, 0], chest: [0.15, 0, 0], neck: [0.25, 0, 0], head: [0.2, 0, 0],
          lSh: [-0.95 + down * 0.25, 0, 0.15], rSh: [-1.1 + down * 0.25, 0, -0.05], lEl: [-0.7, 0, 0], rEl: [-0.4, 0, 0], lCurl: 1.1, rCurl: 1.1,
          lHip: [-0.25, 0, 0.05], rHip: [0.1, 0, -0.05], lKn: [0.4, 0, 0], rKn: [0.2, 0, 0] }));
        h.idle(t, 0.6, 5);
        h.head.set({ browDown: 0.6, frown: 0.3, open: 0.85, lookY: 0.4 });
        st.visible = true; st.position.set(tgt.pos.x, tgt.pos.y + (1 - down) * 0.14, tgt.pos.z); st.rotation.set(0.05, tgt.heading, 0.12);
        const l = w.lamp; l.visible = true; l.position.set(tgt.pos.x + 0.6, w.heightAt(tgt.pos.x + 0.6, tgt.pos.z + 0.4), tgt.pos.z + 0.45);
        if (l.userData.light) { l.userData.light.visible = true; l.userData.light.intensity = 1.6 * flicker(t, 7); }
        const u = easeInOut(lt / (s6 - cHoax + 0.3));
        const pos = [tgt.pos.x + lerp(2.4, 2.0, u), lerp(0.75, 0.8, u), tgt.pos.z + lerp(3.0, 2.6, u)];
        aim(this.camera, pos, [tgt.pos.x - 0.3, 0.72, tgt.pos.z + 0.35], 0.02, handheld(t, 0.5, 33));
        w.shadowAt(tgt.pos.x, 0, tgt.pos.z, 3);
        return {
          exposure: 1.5,
          dof: { focus: V(...pos).distanceTo(tgt.pos) * 0.95, aperture: 9, maxCoc: 18 },
          bloom: { strength: 0.6, radius: 0.6, threshold: 1.2 },
          grade: { vignette: 0.7, saturation: 0.6, lift: [0, 0.005, 0.02] },
          labels: [{ kind: 'chip', tag: 'Theory', color: '#e6c07a', text: 'A hoax or prank, with marks made deliberately', t0: cHoax + 0.05, t1: s6, y: 300, w: 860 }],
        };
      },
    },
    {
      name: '5d into the fog', world: 'village', start: s6, camera: cam(36), in: { type: 'dissolve', dur: 0.4 },
      update(w, lt, t) {
        w.setLook('deepnight');
        const tr = w.streetTrail, P = tr.userData.prints;
        // the trail is cut short in the fog... until one more print appears
        const lastZ = -10.6;
        let n = P.findIndex((p) => p.pos.z < lastZ);
        if (n < 0) n = P.length;
        tr.count = t >= FINAL_STEP ? n + 1 : n;
        const u = easeOut(range(t, s6, FINAL_STEP - 0.25));
        const pos = [lerp(0.9, 0.45, u), lerp(1.05, 0.62, u), lerp(9.5, -2.6, u)];
        aim(this.camera, pos, [lerp(0.4, 0.25, u), lerp(0.25, 0.12, u), lerp(-6, -13, u)], 0, handheld(t, lerp(0.6, 0.25, u), 34));
        w.shadowAt(0.3, 0, pos[2] - 6, 9);
        const after = t >= FINAL_STEP ? 1 : 0;
        return {
          exposure: 1.3,
          dof: { focus: lerp(7, 8.5, u), aperture: 5, maxCoc: 14 },
          bloom: { strength: 0.5, radius: 0.7, threshold: 1.0 },
          grade: { vignette: 0.75 + 0.1 * u, grain: 0.07, saturation: 0.55, contrast: 1.12, lift: [0, 0.006, 0.02] },
        };
      },
    },
  ];
}
