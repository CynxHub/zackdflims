// SCENE 1: night. Above a moonlit swell, the camera dives through the surface and sinks into the dark.
// A low-frequency pulse rolls through the water (particles shiver, the image refracts) as the narration begins.
import * as THREE from 'three';
import { U, uw, setWater, waterBackground, marineSnow, lightShafts, surfaceBelow, bubbles, pulseShell } from '../lib/water.js';
import { nightSkyDome, oceanAbove, MOON } from '../lib/sea.js';
import { cam, place, kf, range, smooth, easeIn, easeOut, easeInOut, drift, clamp, lerp } from '../lib/anim.js';

export const PLUNGE = 0.56;   // seconds: camera crosses the surface

export function buildDescent({ TL }) {
  const dw = TL.WORDS.find(w => w.line === 0 && w.w.toLowerCase().startsWith('depths'));
  const DEPTHS = dw ? dw.s : 4.2;
  // ---------------- above
  const above = new THREE.Scene();
  const sky = nightSkyDome();
  const sea = oceanAbove();
  above.add(sky, sea);

  // ---------------- below
  const below = new THREE.Scene();
  below.add(waterBackground());
  const surf = surfaceBelow({ sky: 'night', sunDir: [MOON.x, MOON.y, MOON.z], intensity: 1.4 });
  below.add(surf);
  // the moon's light refracts toward the vertical: Snell, 78 deg zenith angle in air -> ~47 deg in water
  const refr = new THREE.Vector3(-MOON.x, -0.0, -MOON.z).normalize().multiplyScalar(Math.sin(0.82)).add(new THREE.Vector3(0, -Math.cos(0.82), 0));
  const shafts = lightShafts({ count: 90, area: 120, len: 120, width: [0.25, 1.6], dir: [refr.x, refr.y, refr.z], center: [0, -10], intensity: 1, color: [0.5, 0.7, 0.9], fall: 2.0, seed: 21, keepOut: 9, nearFade: [5, 16] });
  below.add(shafts);
  const snow = marineSnow({ count: 22000, box: 16, size: 1.25, fall: 0.02, bright: 1.4, seed: 4 });
  below.add(snow);
  // plunge bubbles: a burst at the entry point, trailing the camera down for a moment
  const bub = bubbles(420, (i, r) => {
    const big = r() < 0.05;
    const t0 = PLUNGE + r() * 0.35 * (big ? 0.3 : 1);
    const d = camPath(t0);
    const a = r() * Math.PI * 2, rad = 0.45 + r() * 1.4;
    return {
      t0, p: [d.pos[0] + Math.cos(a) * rad, d.pos[1] - 0.5 - r() * 1.5, d.pos[2] + Math.sin(a) * rad - 0.8],
      v: [(r() - 0.5) * 1.2, -1.5 - r() * 2.5, (r() - 0.5) * 1.2],
      radius: big ? 0.012 + r() * 0.02 : 0.0015 + r() ** 2 * 0.008, rise: 0.4 + r() * 0.9, drag: 2.2, life: 6,
    };
  }, { light: [0.6, 0.75, 0.95], bright: 0.3, seed: 9 });
  below.add(bub);
  const shell = pulseShell({ color: [0.45, 0.7, 0.95] });
  below.add(shell);

  const camera = cam(52, 0.03, 3000);

  // camera path: returns position, look target and roll
  function camPath(t) {
    if (t < PLUNGE) {
      const k = t / PLUNGE;
      const y = lerp(3.4, 0.0, easeIn(k) * 0.55 + k * 0.45);
      const z = -t * 6.5;
      const pitch = lerp(-0.12, -0.95, easeIn(k));
      return { pos: [0, y, z], look: [0, y + Math.sin(pitch) * 10, z - Math.cos(pitch) * 10], roll: lerp(0, -0.06, k) };
    }
    const u = t - PLUNGE;
    // sinking: the dive's momentum, then a steady descent that keeps speeding up a little (~50 m by the end)
    const y = -0.05 - (u * 5.5 + 2.2 * (1 - Math.exp(-u * 4.0))) - u * u * 1.3;
    const z = -PLUNGE * 6.5 - 3.0 * (1 - Math.exp(-u * 2.0)) - u * 0.8;
    // pitch: pull out of the dive to look ahead and down, then slowly tip toward the abyss as the light dies
    // recover from the dive, then slowly look up at the moonlit surface shrinking away above,
    // then tip down into the black on "depths"
    const dk = DEPTHS - PLUNGE;
    const pitch = kf(u, [[0, -0.95], [0.85, -0.3], [dk - 0.9, 0.62], [dk + 0.45, -1.25], [dk + 3, -1.35]], easeInOut) + Math.sin(u * 0.6) * 0.03;
    const yaw = 0.25 * Math.sin(u * 0.3) + u * 0.05;
    const dr = drift(t, 0.2, 1);
    const fwd = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
    const p = [dr[0], y + dr[1], z + dr[2]];
    return { pos: p, look: [p[0] + fwd[0] * 10, p[1] + fwd[1] * 10, p[2] + fwd[2] * 10], roll: Math.sin(u * 0.5) * 0.04 };
  }

  // the low-frequency sound: it reaches the camera here (a second after the plunge, before the first word)
  const SOUND = 1.05;

  return {
    camera,
    update(lt, ctx) {
      const t = lt;
      const c = camPath(t);
      place(camera, c.pos, c.look, c.roll);
      if (t < PLUNGE) {
        sky.userData.u.uTime.value = t; sea.userData.u.uTime.value = t + 40;
        const k = t / PLUNGE;
        return {
          scene: above,
          fx: { exposure: 0.85, bloom: 0.5, bloomThreshold: 0.9, vignette: 0.55, warp: 0, chroma: 0.002, grain: 0.04,
            lift: [0.0, 0.004, 0.01], contrast: 1.1, flash: smooth(range(t, PLUNGE - 0.07, PLUNGE)) * 0.25, flashColor: [0.6, 0.72, 0.85] },
        };
      }
      const u = t - PLUNGE;
      const depth = -camera.position.y;
      // the water darkens as we sink: ambient dies faster than physics would, for the feeling of the deep
      // story depth (time-compressed, shown on the gauge): the light has to die with it
      const dFt = Math.max(0, u - 0.3) ** 1.6 * 240;
      const dark = 0.1 + 0.9 * Math.exp(-dFt * 0.3048 / 230);
      setWater({ color: [0.02, 0.075, 0.12], density: 0.04, abs: [2.8, 1.0, 0.62], surfaceY: 0, depthK: 0.024, up: 2.4 * dark, down: 0.12 * (0.4 + 0.6 * dark),
        sunGlow: 1.1 * dark });
      U.uSun.value.set(-refr.x, -refr.y, -refr.z).normalize();
      surf.userData.u.uInt.value = 0.7 * dark;
      shafts.userData.u.uInt.value = 1.3 * Math.exp(-depth * 0.022) * dark * smooth(range(u, 0.15, 1.0));
      snow.userData.u.uCamLight.value = 1.1;
      snow.userData.u.uAmb.value = 2.6 * (0.3 + 0.7 * dark);
      snow.userData.u.uFocus.value = 1.6; snow.userData.u.uAperture.value = 7.0;
      // the pulse: a wavefront coming up from below, passing the camera at SOUND
      const pr = (t - SOUND) * 22 + 18;     // radius from a centre 18 m below at t = SOUND
      const pc = [camera.position.x + 2, camera.position.y - 18, camera.position.z - 4];
      if (t > SOUND - 0.5 && t < SOUND + 2.5) {
        U.uPulse.value.set(pc[0], pc[1], pc[2], pr);
        U.uPulseP.value.set(2.2, 0.35 * (1 - range(t, SOUND + 0.5, SOUND + 2.5)));
        shell.position.set(...pc); shell.userData.u.uR.value = Math.max(0.1, pr);
        shell.userData.u.uI.value = 0.3 * range(t, SOUND - 0.35, SOUND - 0.05) * (1 - range(t, SOUND + 0.2, SOUND + 1.6));
        shell.visible = true;
      } else { U.uPulse.value.w = -1; shell.visible = false; }
      // the ring passes over the screen from bottom to top as the wavefront crosses the camera plane
      const ringK = range(t, SOUND - 0.25, SOUND + 0.9);
      const sh = Math.exp(-(((t - SOUND - 0.05) / 0.35) ** 2));
      const shake = [Math.sin(t * 61) * 0.0016 * sh, Math.cos(t * 53) * 0.0022 * sh];
      // overlay: a depth gauge (story time is compressed: the descent continues toward the sound channel)
      ctx.ov.depth('depth', { value: dFt, a: range(u, 0.9, 1.4) * (1 - range(lt, ctx.dur - 0.3, ctx.dur)), x: 70, y: 300 });
      return {
        scene: below,
        fx: {
          exposure: 1.5, bloom: 0.55, bloomThreshold: 0.6, bloomRadius: 0.7,
          warp: 0.9 + 1.8 * Math.exp(-u * 3.0), chroma: 0.0025, vignette: 0.62, grain: 0.045,
          lift: [0.0, 0.004, 0.009], contrast: 1.12, saturation: 0.95,
          flash: Math.exp(-u * 9.0) * 0.2, flashColor: [0.55, 0.72, 0.9],
          ring: ringK > 0 && ringK < 1 ? [0.5, 1.15 - ringK * 1.6, 0.65, 0.09] : null, ringAmp: 0.022 * Math.sin(Math.PI * ringK),
          shakeUV: shake,
        },
      };
    },
  };
}
