// SCENE 4: the explanation NOAA settled on. Under an Antarctic tabular iceberg: a wall of ice that drops out of
// sight into the dark. Then the wide view: a crack runs down the face, a slab hinges away, ice fragments float
// up, a plume of released air rises, and the fracture's sound spreads out through the water as wavefronts.
import * as THREE from 'three';
import { U, setWater, waterBackground, marineSnow, lightShafts, surfaceBelow, bubbles, pulseShell } from '../lib/water.js';
import { makeIceberg, iceShards, crackX, CRACK } from '../models/iceberg.js';
import { cam, place, range, smooth, easeIn, easeOut, easeInOut, drift, lerp, rng } from '../lib/anim.js';

const norm = w => w.toLowerCase().replace(/[^a-z0-9]/g, '');
const wordT = (TL, li, text, fb) => (TL.WORDS.find(w => w.line === li && norm(w.w) === norm(text)) || { s: fb }).s;

// one shared world for both shots (built once)
let WORLD = null;
function world({ assets, TL }) {
  if (WORLD) return WORLD;
  const scene = new THREE.Scene();
  scene.environment = assets.env;
  scene.environmentIntensity = 0.45;
  scene.add(waterBackground());
  const surf = surfaceBelow({ sky: 'day', sunDir: [0.5, 0.55, 0.35], intensity: 0.4, waveAmp: 0.5 });
  scene.add(surf);
  const ice = makeIceberg();
  scene.add(ice);
  const front = ice.userData.front;
  const shafts = lightShafts({ count: 40, area: 500, len: 160, width: [2, 9], dir: [-0.3, -1, -0.2], center: [-60, 300], intensity: 0.5,
    color: [0.6, 0.85, 1.0], fall: 1.4, seed: 52, keepOut: 30, nearFade: [20, 60] });
  scene.add(shafts);
  const snow = marineSnow({ count: 14000, box: 16, size: 1.1, fall: 0.012, bright: 1.0, seed: 51 });
  scene.add(snow);
  const sun = new THREE.DirectionalLight(0xdff2ff, 2.6); sun.position.set(-200, 400, 300); sun.target.position.set(0, -80, 0);
  scene.add(sun, sun.target);
  scene.add(new THREE.HemisphereLight(0x7cc4e4, 0x06202c, 0.9));

  const CR = wordT(TL, 3, 'cracking', 22.9);
  const tCrack = CR - 0.05;            // the crack starts running as the word lands
  const tOpen = tCrack + 0.45;         // the slab starts to hinge away
  const crackMid = new THREE.Vector3(crackX(-70), -70, front - 6);
  // fragments: knocked loose along the crack; ice is lighter than seawater, so they drift up
  const r = rng(61);
  const shards = iceShards(160, (i) => {
    const y = lerp(CRACK.yTop - 5, CRACK.yBot + 10, r() ** 0.8);
    return {
      t0: tCrack + (CRACK.yTop - y) / (CRACK.yTop - CRACK.yBot) * 0.4 + r() * 0.3,
      p: [crackX(y) + (r() - 0.5) * 8, y, front - 2 + r() * 6],
      v: [(r() - 0.5) * 6, (r() - 0.3) * 4, 4 + r() * 10],
      sink: -(0.6 + r() * 1.2),
      size: 0.6 + r() ** 3 * 6,
      r: [r() * 6, r() * 6, r() * 6], w: [(r() - 0.5) * 1.5, (r() - 0.5) * 1.5, (r() - 0.5) * 1.5],
    };
  });
  scene.add(shards);
  // released air: a plume of large bubbles from the fracture
  const plume = bubbles(900, (i, rr) => {
    const y = lerp(CRACK.yTop - 5, CRACK.yBot + 5, rr() ** 0.7);
    return {
      t0: tCrack + (CRACK.yTop - y) / (CRACK.yTop - CRACK.yBot) * 0.4 + rr() * 1.2,
      p: [crackX(y) + (rr() - 0.5) * 6, y, front + 1 + rr() * 5],
      v: [(rr() - 0.5) * 5, (rr() - 0.5) * 3, 3 + rr() * 9],
      radius: 0.12 + rr() ** 2 * 0.9, rise: 2.5 + rr() * 3.5, drag: 1.8, life: 12,
    };
  }, { light: [0.75, 0.9, 1.0], bright: 0.7, seed: 63 });
  scene.add(plume);
  // the sound: wavefronts spreading from the fracture
  // each wavefront is a short train of compressions, so it reads as a sound wave rather than a bubble
  const TRAIN = [[0, 1.0], [0.06, 0.55], [0.12, 0.3], [0.55, 0.6], [0.61, 0.3]];
  const shells = TRAIN.map(() => { const s = pulseShell({ color: [0.6, 0.88, 1.0], segments: 128 }); s.position.copy(crackMid); scene.add(s); return s; });
  const C = 230;    // drawn wavefront speed, m/s (real sound in seawater: ~1,450-1,500 m/s; slowed so it can be seen)

  function step(t) {
    U.uTime.value = t;
    const u = ice.userData.u;
    u.uCrack.value = easeOut(range(t, tCrack, tCrack + 0.45));
    u.uOpen.value = 0.075 * easeInOut(range(t, tOpen, tOpen + 5.5)) + 0.004 * smooth(range(t, tCrack + 0.1, tOpen));
    u.uDrop.value = 6 * easeIn(range(t, tOpen, tOpen + 5));
    // a brief brightening of the fracture as it snaps
    u.uGlow.value = 1 + 1.6 * Math.exp(-(((t - tCrack - 0.2) / 0.25) ** 2));
    shards.userData.update(t);
    let firstR = -1;
    shells.forEach((s, k) => {
      const t0 = tCrack + 0.1 + TRAIN[k][0];
      const R = (t - t0) * C;
      s.visible = R > 1;
      s.userData.u.uR.value = Math.max(1, R);
      s.userData.u.uI.value = 1.3 * TRAIN[k][1] * smooth(range(R, 0, 25)) * Math.exp(-Math.max(0, R) / 700);
      s.userData.u.uSeed.value = k * 7.3;
      if (k === 0) firstR = R;
    });
    if (firstR > 0) { U.uPulse.value.set(crackMid.x, crackMid.y, crackMid.z, firstR); U.uPulseP.value.set(6, 0.5); }
    else U.uPulse.value.w = -1;
    return firstR;
  }
  WORLD = { scene, ice, snow, shafts, surf, step, tCrack, tOpen, crackMid, C, front };
  return WORLD;
}

function water(density) {
  setWater({ color: [0.022, 0.095, 0.125], density, abs: [2.6, 1.0, 0.72], surfaceY: 0, depthK: 0.008, up: 2.6, down: 0.06,
    sun: [0.45, 0.8, 0.35], sunGlow: 1.0 });
}

// 4a: along the wall
export function buildIceberg(opts) {
  const W = world(opts);
  const camera = cam(58, 0.1, 4000);
  return {
    scene: W.scene, camera,
    update(lt, ctx) {
      W.step(ctx.t);
      water(0.016);
      const k = lt / ctx.dur;
      const dr = drift(ctx.t, 0.25, 3, 0.3);
      // gliding along the front face, just off it, then tipping down to see it drop into the dark
      const cp = [-150 + lt * 7 + dr[0], -26 - lt * 2.5 + dr[1], W.front + 26 + dr[2] - lt * 0.8];
      const look = [cp[0] + 60, lerp(-4, -95, easeInOut(k)), W.front - 28];
      place(camera, cp, look, 0.05 - 0.04 * k);
      W.snow.userData.u.uAmb.value = 2.2; W.snow.userData.u.uCamLight.value = 0.2;
      W.snow.userData.u.uFocus.value = 4; W.snow.userData.u.uAperture.value = 5;
      W.shafts.userData.u.uInt.value = 0.55;
      const CS = wordT(ctx.TL, 3, 'consistent', 21.2);
      ctx.ov.tag('icefact', { kind: 'fact', title: 'NOAA', text: 'The 1997 sound matches "icequakes": large icebergs cracking and breaking apart', x: 70, y: 215, w: 700,
        a: smooth(range(ctx.t, CS - 0.05, CS + 0.3)) });
      return { fx: { exposure: 1.2, bloom: 0.45, bloomThreshold: 0.85, bloomRadius: 0.6, warp: 0.7, chroma: 0.0018, vignette: 0.6, grain: 0.04,
        contrast: 1.1, lift: [0.0, 0.004, 0.009], saturation: 0.92 } };
    },
  };
}

// 4b: wide, as the iceberg fractures
export function buildIceWide(opts) {
  const W = world(opts);
  const camera = cam(62, 0.5, 6000);
  return {
    scene: W.scene, camera,
    update(lt, ctx) {
      const R = W.step(ctx.t);
      water(0.0042);
      const dr = drift(ctx.t, 0.6, 5, 0.25);
      const pull = easeOut(range(ctx.t, W.tCrack, W.tCrack + 3.0));
      // from below and in front: the iceberg hangs overhead like a ceiling, its face dropping into the dark
      const cp = [-120 - pull * 40 + dr[0], -175 - pull * 25 + dr[1], W.front + 190 + pull * 100 + dr[2]];
      const look = [W.crackMid.x + 10, -70 + pull * 10, W.front - 40];
      // the shock as the fracture lets go, then the wavefront rolling past the camera
      const sh = Math.exp(-(((ctx.t - W.tCrack - 0.15) / 0.3) ** 2));
      place(camera, cp, look, -0.03 + 0.01 * Math.sin(ctx.t * 1.3));
      W.snow.userData.u.uAmb.value = 1.8; W.snow.userData.u.uCamLight.value = 0.1;
      W.snow.userData.u.uFocus.value = 6; W.snow.userData.u.uAperture.value = 6;
      W.shafts.userData.u.uInt.value = 0.35;
      const dCam = camera.position.distanceTo(W.crackMid);
      const pass = R > 0 ? Math.exp(-(((R - dCam) / 40) ** 2)) : 0;
      ctx.ov.tag('icefact', { kind: 'fact', title: 'NOAA', text: 'The 1997 sound matches "icequakes": large icebergs cracking and breaking apart', x: 70, y: 215, w: 700,
        a: 1 - range(lt, ctx.dur - 0.25, ctx.dur) });
      ctx.ov.text('icenote', { html: 'Wavefronts slowed down to be visible (real sound in water: ~1.5 km/s).<br>Audio: real NOAA recording of an iceberg breaking up, sped up 3×', x: 72, y: 1400, a: smooth(range(ctx.t, W.tCrack + 0.5, W.tCrack + 0.9)) * (1 - range(lt, ctx.dur - 0.25, ctx.dur)), cls: 'note small' });
      return { fx: { exposure: 1.25, bloom: 0.55, bloomThreshold: 0.8, bloomRadius: 0.7, warp: 0.8 + 2.5 * pass, chroma: 0.002 + 0.004 * pass, vignette: 0.62, grain: 0.045,
        contrast: 1.12, lift: [0.0, 0.004, 0.01], saturation: 0.92,
        ring: pass > 0.02 ? [0.5, 0.5, 0.9 - 0.6 * range(R - dCam, -40, 40), 0.1] : null, ringAmp: 0.02 * pass,
        shakeUV: [Math.sin(ctx.t * 57) * 0.004 * (sh + pass), Math.cos(ctx.t * 49) * 0.005 * (sh + pass)],
        flash: sh * 0.12, flashColor: [0.6, 0.85, 1.0] } };
    },
  };
}
