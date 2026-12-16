// Engine entry: renderer, shot sequencing (with transitions), overlay, and window.renderAt(t).
// Everything drawn is a pure function of t, so the live player and the frame-by-frame renderer agree exactly.
import * as THREE from 'three';
import { Post } from './lib/post.js';
import { U } from './lib/water.js';
import { Overlay } from './overlay.js';
import { makeShots } from './shots.js';
import * as TL from './timeline.js';
import { loadAssets } from './assets.js';

const qs = new URLSearchParams(location.search);
const RENDER = qs.has('render');
const W = 1080, H = 1920;
const scale = RENDER ? 1 : Math.max(0.25, Math.min(1, parseFloat(qs.get('q') || '1')));

const canvas = document.getElementById('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(1);
renderer.setSize(W * scale, H * scale, false);
renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // the final pass encodes sRGB itself
renderer.toneMapping = THREE.NoToneMapping;
renderer.autoClear = true;
renderer.setClearColor(0x000000, 1);
const post = new Post(renderer, Math.round(W * scale), Math.round(H * scale), { msaa: RENDER ? 4 : (scale < 1 ? 2 : 4) });

const overlay = new Overlay(document.getElementById('ov'), TL);
const shots = makeShots(TL);
const ctxBase = { renderer, TL, W, H };
const built = new Map();
let assets = null;

function getShot(i) {
  if (!built.has(i)) {
    const s = shots[i];
    built.set(i, s.build({ ...ctxBase, assets, def: s }));
  }
  return built.get(i);
}

function shotIndexAt(t) {
  for (let i = 0; i < shots.length; i++) if (t >= shots[i].start && t < shots[i].end) return i;
  return t < 0 ? 0 : shots.length - 1;
}

function runShot(i, t) {
  const def = shots[i], s = getShot(i);
  U.uTime.value = t;
  const lt = t - def.start;
  const out = s.update(lt, { t, dur: def.end - def.start, ov: overlay, TL, def }) || {};
  return { scene: out.scene || s.scene, camera: out.camera || s.camera, fx: out.fx || {}, shot: s };
}

window.DURATION = TL.DURATION;
window.SHOTS = shots.map(s => ({ name: s.name, start: s.start, end: s.end }));
window.renderAt = (t) => {
  overlay.frame(t);
  const i = shotIndexAt(t);
  const def = shots[i];
  // transitions: the incoming shot mixes with the previous one for transIn.dur seconds
  let a, b = null, mix = null;
  const tr = def.transIn;
  if (i > 0 && tr && t < def.start + tr.dur) {
    const k = (t - def.start) / tr.dur;
    // the outgoing shot keeps running past its end
    const outFx = runShot(i - 1, t);
    a = outFx;
    mix = { k, type: tr.type, dir: tr.dir };
    const fxA = a.fx;
    const inc = { scene: null };
    // render A now, B inside post (so each shot's water uniforms are set right before it renders)
    post.render(a, { scene: { isScene: true }, camera: null }, mix, {
      ...fxA,
      beforeB: () => { const r = runShot(i, t); inc.scene = r.scene; inc.camera = r.camera; inc.fx = r.fx; },
      _lazyB: inc,
    });
    overlay.finish(t);
    return i;
  }
  a = runShot(i, t);
  if (t >= TL.CUT) {                 // the cut to black
    post.render(a, null, null, { ...a.fx, fade: 1 });
  } else {
    post.render(a, null, null, { ...a.fx, time: t });
  }
  overlay.finish(t);
  return i;
};

// ------------------------------------------------------------------ boot
window.ready = (async () => {
  assets = await loadAssets(renderer);
  await document.fonts.ready;
  // build every shot up front when rendering (so no frame pays for construction); lazily in the player
  if (RENDER || qs.has('prebuild')) for (let i = 0; i < shots.length; i++) getShot(i);
  return true;
})();

if (!RENDER) import('./player.js').then(m => m.startPlayer({ renderAt: window.renderAt, ready: window.ready, TL, shots, qs }));
