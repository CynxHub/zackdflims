// SCENE 3a: a real blue whale, the loudest animal on Earth, gliding toward and over the camera under surface light.
import * as THREE from 'three';
import { U, setWater, waterBackground, marineSnow, lightShafts, surfaceBelow } from '../lib/water.js';
import { makeWhale } from '../models/whale.js';
import { cam, place, range, smooth, easeOut, easeInOut, drift, lerp } from '../lib/anim.js';

export function buildWhale({ assets }) {
  const scene = new THREE.Scene();
  scene.environment = assets.env;
  scene.environmentIntensity = 0.55;
  scene.add(waterBackground());
  const surf = surfaceBelow({ sky: 'day', sunDir: [0.3, 0.92, 0.25], intensity: 0.32, waveAmp: 0.55 });
  scene.add(surf);
  const shafts = lightShafts({ count: 45, area: 140, len: 90, width: [0.5, 3.5], dir: [-0.18, -1, -0.12], center: [0, -10], intensity: 0.8,
    color: [0.55, 0.85, 1.0], fall: 1.6, seed: 33, keepOut: 14, nearFade: [8, 24] });
  scene.add(shafts);
  const snow = marineSnow({ count: 14000, box: 14, size: 1.0, fall: 0.01, bright: 1.0, seed: 31, current: [0.05, 0, 0.08] });
  scene.add(snow);
  const sun = new THREE.DirectionalLight(0xcfe8ff, 3.2); sun.position.set(6, 30, 8); scene.add(sun, sun.target);
  const hemi = new THREE.HemisphereLight(0x6fb4da, 0x0d3242, 1.3); scene.add(hemi);
  const bounce = new THREE.DirectionalLight(0x2a5d7a, 0.4); bounce.position.set(-4, -10, 6); scene.add(bounce);

  const whale = makeWhale({ length: 25 });
  scene.add(whale);
  const camera = cam(56, 0.1, 1500);

  return {
    scene, camera,
    update(lt, ctx) {
      setWater({ color: [0.018, 0.085, 0.13], density: 0.034, abs: [2.6, 1.0, 0.7], surfaceY: 0, depthK: 0.022, up: 2.6, down: 0.1,
        sun: [0.18, 1, 0.12], sunGlow: 1.2 });
      const t = lt + 0.6;
      // the whale glides over the camera, head first (~3 m/s cruise); seen from below and a little to the side
      const H = new THREE.Vector3(Math.sin(0.5), 0.16, Math.cos(0.5)).normalize();
      const Z = new THREE.Vector3().crossVectors(H, new THREE.Vector3(0, 1, 0)).normalize();
      const Y = new THREE.Vector3().crossVectors(Z, H).normalize();
      whale.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(H, Y, Z));
      whale.rotateX(0.32 + 0.03 * Math.sin(t * 0.7));       // rolled toward the camera: belly pleats and flank both show
      const M = new THREE.Vector3(0, -22.5, -6).addScaledVector(H, 3.0 * (lt - 1.1));
      whale.position.copy(M);
      whale.userData.setSwim(t + 1.2, 5.2);
      whale.updateMatrixWorld(true);
      const dr = drift(ctx.t, 0.15, 7, 0.3);
      const cp = [8.5 + dr[0] - lt * 0.4, -38 + dr[1] + lt * 0.3, 12.5 + dr[2] + lt * 0.5];
      const look = M.clone().addScaledVector(H, 2.0 - 1.5 * easeInOut(Math.min(1, lt / 2.4)));
      place(camera, cp, [look.x, look.y, look.z], -0.12);
      snow.userData.u.uAmb.value = 2.0; snow.userData.u.uCamLight.value = 0.15;
      snow.userData.u.uFocus.value = 6; snow.userData.u.uAperture.value = 4;
      ctx.ov.tag('bw', { kind: 'fact', title: 'Fact', text: 'Blue whales: up to ~30 m (98 ft) and among the loudest animals on Earth', x: 70, y: 215, w: 660,
        a: smooth(range(lt, 0.25, 0.6)) * (1 - range(lt, ctx.dur - 0.05, ctx.dur + 0.3)) });
      ctx.ov.text('bwaudio', { html: 'Audio: real NOAA blue whale call, sped up 10×', x: 72, y: 1400, a: smooth(range(lt, 0.4, 0.8)) * (1 - range(lt, ctx.dur - 0.05, ctx.dur + 0.3)), cls: 'note small' });
      return { fx: { exposure: 1.25, bloom: 0.45, bloomThreshold: 0.85, bloomRadius: 0.65, warp: 0.7, chroma: 0.0018, vignette: 0.58, grain: 0.04,
        contrast: 1.12, lift: [0, 0.004, 0.01], saturation: 0.95 } };
    },
  };
}
