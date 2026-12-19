// SCENE 1 — night, heavy snow over a Devon village in February 1855; the camera drifts down the
// empty street and sinks toward a single hoof-shaped print.
import * as THREE from 'three';
import { at, line, cam } from './common.js';
import { kf, easeInOut, smooth, range, handheld, aim, pathAt, lerp, easeOut } from '../engine/util.js';
import { toScreen } from '../film.js';
import { PRINT_LEN } from '../engine/footprints.js';

export function scene1() {
  const cutA = at('disturbing', 0) - 0.02;
  const end1 = line(1).s - 0.35;
  return [
    {
      name: '1a street', world: 'village', start: 0, camera: cam(38),
      update(w, lt, t) {
        w.setLook('night');
        const u = easeInOut(lt / (cutA + 0.6));
        const pos = pathAt([[1.6, 2.6, 30], [1.1, 2.1, 22], [0.7, 1.55, 14.5]], u);
        const look = pathAt([[0.2, 1.8, -30], [0.3, 1.2, -30], [0.3, 0.6, -20]], u);
        aim(this.camera, pos, look, -0.01, handheld(t, 0.6, 1));
        w.shadowAt(0, 0, 8, 14);
        return {
          exposure: 1.25,
          dof: { focus: 18, aperture: 6, maxCoc: 16 },
          bloom: { strength: 0.7, radius: 0.7, threshold: 0.85 },
          grade: { vignette: 0.6, grain: 0.05, saturation: 0.72 },
          labels: [{ kind: 'place', text: 'South Devon, England', sub: 'Night of 8\u20139 February 1855', t0: 0.5, t1: cutA - 0.05, y: 290 }],
        };
      },
    },
    {
      name: '1b the print', world: 'village', start: cutA, camera: cam(34),
      update(w, lt, t) {
        w.setLook('night');
        const hero = w.anchors.hero, hd = w.anchors.heroHeading;
        const D = end1 - cutA;
        const u = easeOut(lt / D) * 0.85 + smooth(lt / D) * 0.15;
        // ground-level push down the trail, ending above the print, looking at it obliquely
        const back = new THREE.Vector3(Math.sin(hd), 0, Math.cos(hd)); // direction the print points (toe)
        const far = hero.clone().addScaledVector(back, -3.2).add(new THREE.Vector3(0.25, 0.42, 0));
        const near = hero.clone().addScaledVector(back, -0.42).add(new THREE.Vector3(0.05, 0.3, 0));
        const pos = far.clone().lerp(near, u);
        const look = hero.clone().addScaledVector(back, lerp(-0.2, 0.02, u)).add(new THREE.Vector3(0, -0.01, 0));
        aim(this.camera, pos.toArray(), look.toArray(), 0.02, handheld(t, 0.35, 4));
        w.shadowAt(hero.x, 0, hero.z, 1.6, 30);
        const focus = pos.distanceTo(hero);
        // the Devil beat: a slow push and the frame darkens at the edges
        const devil = range(t, at('devil', 0) - 0.1, at('devil', 0) + 0.8);
        const p0 = toScreen(this.camera, hero.clone().addScaledVector(back, -PRINT_LEN / 2));
        const p1 = toScreen(this.camera, hero.clone().addScaledVector(back, PRINT_LEN / 2));
        return {
          exposure: 1.3,
          dof: { focus, aperture: 22, maxCoc: 30 },
          bloom: { strength: 0.6, radius: 0.7, threshold: 0.85 },
          grade: { vignette: 0.6 + devil * 0.25, grain: 0.055, saturation: 0.7 },
        };
      },
    },
  ];
}
