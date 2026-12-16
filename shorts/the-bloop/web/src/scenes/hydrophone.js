// SCENE 2a: ~1 km down, in the deep sound channel. A NOAA autonomous hydrophone hangs on its mooring under a
// submersible's lights. The wavefront arrives: the line strums, particles are shoved, the image refracts, and the
// instrument's spectrogram (the real 1997 recording) scans in.
import * as THREE from 'three';
import { U, setWater, waterBackground, marineSnow, pulseShell } from '../lib/water.js';
import { makeHydrophone } from '../models/hydrophone.js';
import { cam, place, kf, range, smooth, easeOut, easeInOut, drift, lerp } from '../lib/anim.js';

const norm = w => w.toLowerCase().replace(/[^a-z0-9]/g, '');

export function buildHydrophone({ TL, assets, def }) {
  const scene = new THREE.Scene();
  scene.environment = assets.env;
  scene.environmentIntensity = 0.5;
  scene.add(waterBackground());
  const moor = makeHydrophone({ lineDown: 140 });
  scene.add(moor);
  const snow = marineSnow({ count: 16000, box: 12, size: 0.9, fall: 0.015, bright: 1.0, seed: 12 });
  scene.add(snow);
  const shell = pulseShell({ color: [0.5, 0.8, 1.0] });
  scene.add(shell);

  // lights: a pair of submersible lamps riding with the camera, a cold rim from above, almost no ambient
  const key = new THREE.SpotLight(0xfff1dc, 55, 40, 0.5, 0.75, 2.0);
  const key2 = new THREE.SpotLight(0xdfe8ff, 22, 40, 0.6, 0.9, 2.0);
  scene.add(key, key.target, key2, key2.target);
  const rim = new THREE.DirectionalLight(0x5f9fd0, 0.5); rim.position.set(-2, 6, -4); scene.add(rim);
  const hemi = new THREE.HemisphereLight(0x1b3a52, 0x000000, 0.25); scene.add(hemi);

  const camera = cam(38, 0.03, 600);
  const H = moor.userData.hydrophone;
  const focusY = -1.75;
  // the wave reaches the hydrophone on "powerful"
  const pw = TL.WORDS.find(w => w.line === 1 && norm(w.w) === 'powerful');
  const HIT = (pw ? pw.s : def.start + 1.0) - def.start + 0.05;

  return {
    scene, camera,
    update(lt, ctx) {
      setWater({ color: [0.006, 0.022, 0.04], density: 0.1, abs: [2.4, 1.0, 0.7], surfaceY: 0, depthK: 0, up: 1.7, down: 0.12,
        sun: [0, 1, 0], sunGlow: 0.25 });
      // low, looking up at float and instrument; after the hit, push in toward the hydrophone
      const a = lerp(-0.5, -0.12, easeInOut(lt / 3.6));
      const push = easeInOut(range(lt, HIT - 0.2, HIT + 2.2));
      const dist = lerp(6.6, 4.6, easeOut(lt / 3.6)) - push * 0.8;
      const dr = drift(ctx.t, 0.06, 3, 0.6);
      const hit = lt - HIT;
      const sh = hit > 0 ? Math.exp(-hit * 3.5) : 0;
      const shake = [Math.sin(lt * 57) * 0.05 * sh, Math.cos(lt * 49) * 0.04 * sh, 0];
      const pos = [Math.sin(a) * dist + dr[0] + shake[0], -3.6 + push * 0.9 + dr[1] + shake[1], Math.cos(a) * dist + dr[2]];
      place(camera, pos, [-0.15, lerp(-0.55, -2.15, push), 0]);
      // lamps on the camera, slightly offset
      const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
      key.position.copy(camera.position).addScaledVector(right, -0.9).add(new THREE.Vector3(0, 0.5, 0));
      key.target.position.set(0, focusY + 0.2, 0);
      key2.position.copy(camera.position).addScaledVector(right, 1.1).add(new THREE.Vector3(0, -0.4, 0));
      key2.target.position.set(0, focusY - 0.6, 0);
      // the wavefront: from below-left, passing the mooring at HIT
      const pc = [-30, focusY - 25, -18];
      const dHyd = Math.hypot(0 - pc[0], focusY - pc[1], 0 - pc[2]);
      const R = dHyd + (lt - HIT) * 26;
      if (lt > HIT - 1.4 && lt < HIT + 2.2) {
        U.uPulse.value.set(pc[0], pc[1], pc[2], R);
        U.uPulseP.value.set(1.4, 0.22 * (1 - range(hit, 0.6, 2.0)));
        shell.visible = true; shell.position.set(...pc); shell.userData.u.uR.value = R;
        shell.userData.u.uI.value = 0.35 * (1 - range(hit, 0.2, 1.6));
      } else { U.uPulse.value.w = -1; shell.visible = false; }
      // strumming
      moor.userData.strum.uStrum.value = hit > 0 ? Math.exp(-hit * 1.3) * 2.5 : 0;
      moor.userData.strum.uStrumT.value = lt;
      H.rotation.z = hit > 0 ? Math.sin(hit * 9) * 0.012 * Math.exp(-hit * 1.5) : 0;
      moor.rotation.y = 0.35 + lt * 0.02;
      snow.userData.u.uCamLight.value = 2.2; snow.userData.u.uAmb.value = 0.35;
      snow.userData.u.uFocus.value = 4.6; snow.userData.u.uAperture.value = 5.0;
      // overlay: spectrogram readout of the real recording + the instrument tag
      const pIn = range(lt, HIT - 0.35, HIT + 0.05);
      const pa = smooth(range(lt, HIT - 0.1, HIT + 0.25)) * (1 - range(lt, ctx.dur + 0.1, ctx.dur + 0.4));
      ctx.ov.spectro('spec', {
        spec: assets.spec, x: 70, y: 215, a: pa,
        progress: 0.06 + 0.94 * easeOut(range(lt, HIT - 0.3, HIT + 1.6)), from: 0.12, to: 0.5,
        title: 'NOAA hydrophone', sub: 'REAL 1997 SIGNAL',
      });
      ctx.ov.text('specnote', { html: 'Moored ~1 km deep, in the ocean\'s sound channel', x: 72, y: 548, a: pa, cls: 'note small' });
      // screen ring as the front crosses the camera
      const rk = range(hit, -0.15, 0.5);
      return {
        fx: {
          exposure: 1.15, bloom: 0.35, bloomThreshold: 1.0, bloomRadius: 0.6, warp: 0.6 + 2.5 * sh, chroma: 0.002 + 0.004 * sh,
          vignette: 0.6, grain: 0.045, contrast: 1.1, lift: [0, 0.003, 0.008],
          ring: rk > 0 && rk < 1 ? [0.15, -0.2, 0.2 + rk * 1.6, 0.08] : null, ringAmp: 0.03 * Math.sin(Math.PI * rk),
          flash: sh * 0.12 * pIn, flashColor: [0.4, 0.7, 1.0],
        },
      };
    },
  };
}
