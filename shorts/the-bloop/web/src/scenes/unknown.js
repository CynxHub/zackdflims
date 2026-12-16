// SCENE 3b: SPECULATION. What some people imagined: an enormous, unidentified shape far larger than a blue whale,
// seen only as a silhouette against the faint light above, sliding away into the dark. Clearly labelled as not real.
import * as THREE from 'three';
import { U, setWater, waterBackground, marineSnow, lightShafts } from '../lib/water.js';
import { makeUnknown } from '../models/whale.js';
import { cam, place, range, smooth, easeIn, easeOut, easeInOut, drift, lerp } from '../lib/anim.js';

export function buildUnknown() {
  const scene = new THREE.Scene();
  scene.add(waterBackground());
  const shafts = lightShafts({ count: 40, area: 260, len: 160, width: [1.5, 6], dir: [-0.1, -1, 0.05], center: [0, -150], intensity: 0.5,
    color: [0.4, 0.6, 0.8], fall: 1.4, seed: 44, keepOut: 20, nearFade: [10, 40] });
  scene.add(shafts);
  const snow = marineSnow({ count: 12000, box: 14, size: 1.0, fall: 0.012, bright: 0.9, seed: 41 });
  scene.add(snow);
  const thing = makeUnknown({ length: 150 });
  scene.add(thing);
  scene.add(new THREE.HemisphereLight(0x29506a, 0x000000, 0.4));
  const camera = cam(50, 0.1, 3000);

  return {
    scene, camera,
    update(lt, ctx) {
      const T = ctx.dur;
      // darker water, long visibility so the silhouette reads against the light above
      setWater({ color: [0.012, 0.05, 0.085], density: 0.011, abs: [2.4, 1.0, 0.75], surfaceY: 0, depthK: 0.010, up: 3.6, down: 0.04,
        sun: [0.0, 1, 0.0], sunGlow: 1.4 });
      const k = lt / Math.max(T, 1);
      // the shape passes high above, between us and the last of the light, and slides away into the dark
      const H = new THREE.Vector3(-0.5, -0.08, -1).normalize();
      thing.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), H);
      thing.position.set(16, -50, -75).addScaledVector(H, lt * 16 + easeIn(Math.min(1, k)) * 90);
      thing.userData.swim.uSwim.value = lt / 7.0;
      const dr = drift(ctx.t, 0.2, 11, 0.25);
      const cp = [dr[0] + 2, -86 + dr[1] - lt * 0.6, 28 + dr[2] + lt * 1.2];
      const tg = new THREE.Vector3(-4, -52 - lt * 2, -100);
      place(camera, cp, [tg.x, tg.y, tg.z], 0.04);
      snow.userData.u.uAmb.value = 1.6; snow.userData.u.uCamLight.value = 0.1;
      snow.userData.u.uFocus.value = 5; snow.userData.u.uAperture.value = 5;
      ctx.ov.tag('speculation', { kind: 'spec', title: 'Speculation', text: 'No such creature has ever been found. This shape is imagined.', x: 70, y: 215, w: 680,
        a: smooth(range(lt, 0.2, 0.55)) * (1 - range(lt, T - 0.05, T + 0.3)) });
      return { fx: { exposure: 1.3, bloom: 0.4, bloomThreshold: 0.9, warp: 0.8, chroma: 0.002, vignette: 0.7, grain: 0.05, contrast: 1.15,
        lift: [0.0, 0.003, 0.008], saturation: 0.85, fade: 0.0 } };
    },
  };
}
