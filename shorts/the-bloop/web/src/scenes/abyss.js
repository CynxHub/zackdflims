// SCENE 5: back in the dark open ocean at night. The real NOAA recording plays over near-black water.
// Then a lone diver, hanging just under the moonlit surface with a small torch; the camera sinks away
// beneath them, and keeps sinking, until they are a speck of light above an enormous, empty dark.
import * as THREE from 'three';
import { U, setWater, waterBackground, marineSnow, lightShafts, surfaceBelow, pulseShell } from '../lib/water.js';
import { MOON } from '../lib/sea.js';
import { makeDiver, torchBeam } from '../models/diver.js';
import { cam, place, range, smooth, easeIn, easeOut, easeInOut, drift, lerp, kf, clamp } from '../lib/anim.js';

const norm = w => w.toLowerCase().replace(/[^a-z0-9]/g, '');

export function buildAbyss({ assets, TL }) {
  const B = TL.BLOOP;
  const L5 = TL.LINES[4];
  const wt = (text, fb) => (TL.WORDS.find(w => w.line === 4 && norm(w.w) === norm(text)) || { s: fb }).s;
  const T_BUT = L5.s, T_THOUSANDS = wt('thousands', L5.s + 3.3), T_WHAT = wt('what', L5.e - 0.7);

  const scene = new THREE.Scene();
  scene.environment = assets.env; scene.environmentIntensity = 0.25;
  scene.add(waterBackground());
  const surf = surfaceBelow({ sky: 'night', sunDir: [MOON.x, MOON.y, MOON.z], intensity: 1.2, waveAmp: 0.8 });
  scene.add(surf);
  const refr = new THREE.Vector3(-MOON.x, 0, -MOON.z).normalize().multiplyScalar(Math.sin(0.82)).add(new THREE.Vector3(0, -Math.cos(0.82), 0));
  const shafts = lightShafts({ count: 60, area: 90, len: 70, width: [0.2, 1.2], dir: [refr.x, refr.y, refr.z], center: [0, 0], intensity: 0.5,
    color: [0.5, 0.7, 0.9], fall: 2.2, seed: 71, keepOut: 4, nearFade: [3, 10] });
  scene.add(shafts);
  const snow = marineSnow({ count: 18000, box: 16, size: 1.15, fall: 0.015, bright: 1.2, seed: 73 });
  scene.add(snow);
  const moonL = new THREE.DirectionalLight(0x9fb8d8, 0.5); moonL.position.set(-refr.x * 50, -refr.y * 50, -refr.z * 50); scene.add(moonL);
  scene.add(new THREE.HemisphereLight(0x284a66, 0x000000, 0.25));

  const diver = makeDiver();
  const DP = new THREE.Vector3(0, -2.6, 0);
  diver.position.copy(DP);
  scene.add(diver);
  const beam = torchBeam({ length: 20, radius: 2.6, color: [0.85, 0.92, 1.0] });
  scene.add(beam);
  const torchLight = new THREE.SpotLight(0xdfeaff, 40, 30, 0.35, 0.6, 1.6);
  scene.add(torchLight, torchLight.target);
  const shell = pulseShell({ color: [0.45, 0.7, 0.95], segments: 96 });
  scene.add(shell);

  const camera = cam(50, 0.05, 3000);
  const tp = new THREE.Vector3(), tq = new THREE.Quaternion(), td = new THREE.Vector3();

  // loudness of the Bloop excerpt over time, from the real spectrogram (for the image's pulse)
  const spec = assets.spec;
  const env = (t) => {
    const ft = B.src[0] + (t - B.s);
    const c = Math.round((ft - spec.t0) / spec.dt);
    if (t < B.s || t > B.e || c < 0 || c >= spec.cols) return 0;
    let s = 0; for (let r = 2; r < 40; r++) s += spec.data[c][r];
    return clamp((s / 38 / 255 - 0.18) * 2.2);
  };

  return {
    scene, camera,
    update(lt, ctx) {
      const t = ctx.t;
      // the camera: holds below the diver in the dark while the recording plays, then sinks away, slowly at first
      const pullK = range(t, T_BUT - 0.2, TL.CUT);
      const sink = easeIn(pullK) * 0.55 + pullK * 0.45;       // 0..1
      const camY = lerp(-13, -150, sink);
      const back = lerp(4.5, 42, sink);
      const dr = drift(t, 0.25 * (1 - sink) + 0.1, 13, 0.25);
      const cp = [back * 0.55 + dr[0], camY + dr[1], back * 0.84 + dr[2]];
      // look up at the diver; as we sink, let the frame open up to show the dark around them
      const look = [DP.x * 0.8, lerp(DP.y - 1, camY + 45, 0.25 * sink), DP.z];
      place(camera, cp, look, 0.03 * Math.sin(t * 0.4));
      camera.fov = lerp(50, 62, smooth(sink)); camera.updateProjectionMatrix();

      // the diver, treading water, bobbing slightly with the swell
      diver.position.set(DP.x + 0.15 * Math.sin(t * 0.4), DP.y + 0.12 * Math.sin(t * 0.9), DP.z);
      diver.rotation.set(0.25 + 0.05 * Math.sin(t * 0.6), 0.6 + 0.15 * Math.sin(t * 0.21), 0.05 * Math.sin(t * 0.5));
      diver.userData.pose(t);
      diver.updateMatrixWorld(true);
      const torch = diver.userData.torch;
      torch.getWorldPosition(tp); torch.getWorldQuaternion(tq);
      // the torch points down and away from us, into the dark the diver cannot see
      td.set(-0.55 + 0.08 * Math.sin(t * 0.45), -0.32, -0.78 + 0.06 * Math.sin(t * 0.31)).normalize();
      beam.position.copy(tp); beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), td);
      torch.quaternion.copy(tq.invert()).multiply(beam.quaternion);
      torchLight.position.copy(tp); torchLight.target.position.copy(tp).addScaledVector(td, 10);
      snow.userData.u.uLightPos.value.copy(tp); snow.userData.u.uLightDir.value.copy(td);
      snow.userData.u.uLightCol.value.setRGB(2.2, 2.4, 2.6); snow.userData.u.uLightCone.value = 0.93;

      setWater({ color: [0.012, 0.045, 0.08], density: 0.045, abs: [2.8, 1.0, 0.65], surfaceY: 0, depthK: 0.03, up: 2.0, down: 0.05, sunGlow: 1.0 });
      U.uSun.value.set(-refr.x, -refr.y, -refr.z).normalize();
      surf.userData.u.uInt.value = 1.3;
      shafts.userData.u.uInt.value = 0.55 * Math.exp(-(-camY) * 0.02);
      snow.userData.u.uAmb.value = 1.4; snow.userData.u.uCamLight.value = 0.35 * (1 - sink);
      snow.userData.u.uFocus.value = lerp(6, 3, sink); snow.userData.u.uAperture.value = 5;

      // the Bloop, audible now: the whole image breathes with it
      const e = env(t);
      const bloopOn = smooth(range(t, B.s - 0.1, B.s + 0.25)) * (1 - smooth(range(t, B.e - 0.2, B.e + 0.3)));
      ctx.ov.tag('bloop', { kind: 'audio', title: 'Real NOAA recording · 1997', text: 'The "Bloop", sped up 16× so humans can hear it', x: 70, y: 215, w: 700, a: bloopOn });
      ctx.ov.spectro('bloopspec', { spec, x: 180, y: 1120, a: bloopOn, progress: range(t, B.s, B.e), from: B.src[0] / 10.34, to: B.src[1] / 10.34,
        title: 'Bloop', sub: 'NOAA PMEL' });
      // the depth below: the Pacific averages about 4,000 m (13,000 ft)
      const dFt = Math.max(0, -camY - 13) * 3.28084 * 22 + 40;
      ctx.ov.depth('adepth', { value: dFt, a: smooth(range(t, T_THOUSANDS - 0.5, T_THOUSANDS)) * (1 - range(t, TL.CUT - 0.01, TL.CUT)), x: 70, y: 300 });
      ctx.ov.text('pacific', { html: 'Average depth of the Pacific: ~13,000 ft (4,000 m)', x: 72, y: 1400,
        a: smooth(range(t, T_THOUSANDS + 0.6, T_THOUSANDS + 1.1)) * (1 - range(t, TL.CUT - 0.01, TL.CUT)), cls: 'note small' });

      // one faint wavefront rising through the dark, on "what made it" (no shock, just pressure)
      const wR = (t - T_WHAT) * 40;
      if (wR > 0 && wR < 220) {
        shell.visible = true; shell.position.set(cp[0], camY - 60, cp[2]); shell.userData.u.uR.value = wR + 0.5;
        shell.userData.u.uI.value = 0.35 * smooth(range(wR, 0, 30)) * (1 - range(wR, 120, 220));
        U.uPulse.value.set(cp[0], camY - 60, cp[2], wR); U.uPulseP.value.set(3, 0.25);
      } else { shell.visible = false; U.uPulse.value.w = -1; }
      const ringK = range(wR, 50, 80);
      const fadeIn = smooth(range(lt, 0, 0.35));
      return {
        fx: {
          exposure: 1.35 * (0.25 + 0.75 * fadeIn) * (1 + 0.25 * e), bloom: 0.6, bloomThreshold: 0.7, bloomRadius: 0.75,
          warp: 0.8 + 2.2 * e, chroma: 0.002 + 0.004 * e, vignette: 0.7 + 0.1 * sink, grain: 0.05, contrast: 1.15,
          lift: [0.0, 0.002, 0.006], saturation: 0.85,
          ring: ringK > 0 && ringK < 1 ? [0.5, 1.2 - ringK * 1.7, 0.6, 0.1] : null, ringAmp: 0.018 * Math.sin(Math.PI * ringK),
          shakeUV: [Math.sin(t * 47) * 0.0018 * e, Math.cos(t * 41) * 0.0022 * e],
        },
      };
    },
  };
}
