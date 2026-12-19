// The edit: every shot, its camera move, what happens in it, and the on-screen disclosure labels.
// Shots are anchored to narration words (tl.at('police') is when "police" is spoken), so new narration timing re-cuts the film.
import * as THREE from 'three';
import { cam, place, kf, clamp, smooth, smoother, easeOut, easeIn, easeInOut, handheld, lerp, range, pulse, fbm1, noise1 } from './core/util.js';
import { loadCharacter } from './assets/human.js';
import { buildExterior } from './sets/exterior.js';
import { buildBedroom } from './sets/bedroom.js';
import { buildLanding } from './sets/landing.js';
import { buildLiving } from './sets/living.js';
import { buildDesk } from './sets/desk.js';
import { SAFE } from './core/overlay.js';

export async function buildSets(engine, progress = () => {}) {
  progress('characters');
  const ids = ['janet', 'margaret', 'peggy', 'wpc', 'grosse', 'playfair', 'oldman'];
  const kinds = await Promise.all(ids.map(id => loadCharacter(id)));
  const chars = Object.fromEntries(ids.map((id, i) => [id, kinds[i]]));
  const sets = {};
  progress('street'); sets.exterior = await buildExterior(engine);
  progress('bedroom'); sets.bedroom = await buildBedroom(engine, chars);
  progress('landing'); sets.landing = await buildLanding(engine, chars);
  progress('living room'); sets.living = await buildLiving(engine, chars);
  progress('desk'); sets.desk = await buildDesk(engine, chars);
  return sets;
}

const camera = cam(35, 0.03, 400);
const isKeys = a => Array.isArray(a) && Array.isArray(a[0]) && a[0].length === 2 && Array.isArray(a[0][1]);
/** a camera move: keyframed position/look/fov/roll with optional handheld drift; returns the shared camera */
function move(lt, { pos, look, fov = 35, roll = 0, ease = smoother, hand = 0, handSpeed = 1, t0 = 0 }) {
  const P = isKeys(pos) ? kf(lt, pos, ease) : pos;
  const L = isKeys(look) ? kf(lt, look, ease) : look;
  const F = Array.isArray(fov) ? kf(lt, fov, ease) : fov;
  const R = Array.isArray(roll) ? kf(lt, roll, ease) : roll;
  const h = hand ? handheld(lt + t0, hand, handSpeed) : [0, 0, 0];
  camera.fov = F;
  place(camera, [P[0] + h[0], P[1] + h[1], P[2] + h[2]], [L[0] + h[0] * 0.3, L[1] + h[1] * 0.3, L[2]], R + h[2] * 0.08);
  camera.updateProjectionMatrix();
  camera.userData.look = L;
  return camera;
}
const V = p => (p.isVector3 ? p : new THREE.Vector3(...p));
const focusOn = (c, p) => c.position.distanceTo(V(p));
const focusLook = c => focusOn(c, c.userData.look);

// colour grades
const NIGHT = { sat: 0.78, contrast: 1.12, lift: 0.02, shadowTint: [0.8, 0.95, 1.15], highTint: [1.08, 0.98, 0.88], vignette: 0.7, grain: 0.06, bloom: 0.7, bloomThreshold: 0.8 };
const INTERIOR = { sat: 0.8, contrast: 1.1, lift: 0.025, shadowTint: [0.82, 0.95, 1.12], highTint: [1.1, 1.0, 0.86], vignette: 0.75, grain: 0.065, bloom: 0.6, bloomThreshold: 0.9 };
const COLD = { ...INTERIOR, sat: 0.6, shadowTint: [0.78, 0.92, 1.2], highTint: [0.95, 1.0, 1.08] };

export function makeShots(sets, tl) {
  const at = (w, n) => tl.at(w, n), end = (w, n) => tl.end(w, n);
  const D = tl.duration;
  const ex = sets.exterior.anchors, br = sets.bedroom.anchors, la = sets.landing.anchors, lv = sets.living.anchors, dk = sets.desk.anchors;
  const bw = ex.bedroomWindow;

  // cut points, all from the narration
  const c = {};
  c.s1b = at('reported') - 0.15;
  c.s2a = at('furniture') - 0.25;
  c.s2a2 = at('moved') - 0.12;
  c.s2b = at('strange') - 0.12;
  c.s2c = at('and') - 0.06;
  c.s3a = at('but') - 0.08;
  c.s3b = at('when') - 0.1;
  c.s3c = at('in', 3) - 0.05;
  c.s4a = at('s4') - 0.3;
  c.s4b = at('who') - 0.1;
  c.s4c = at('investigators') - 0.2;
  c.s5a = at('janet', 2) - 0.25;
  c.s5b = at('but', 2) - 0.1;
  c.s5c = at('recordings') - 0.25;
  const lightsOff = tl.voiceEnd + 0.38;
  const knocks = [tl.voiceEnd + 0.8, tl.voiceEnd + 1.2, tl.voiceEnd + 1.6];
  const blackAt = knocks[2] + 0.3;
  const kWall = [at('knocking') + 0.08, at('walls') - 0.02];

  const shots = [
    { // 1A: the street at night, a slow push towards the house
      s: 0, e: c.s1b, set: 'exterior',
      frame: lt => {
        const cm = move(lt, { pos: [[0, [11.5, 2.2, 15.5]], [c.s1b, [8.2, 2.9, 9.8]]], look: [[0, [1.5, 3.6, -4]], [c.s1b, [2.6, 4.0, -4]]], fov: 34, hand: 0.03, ease: t => t });
        return { camera: cm, fx: { ...NIGHT, exposure: 1.1, fade: 1 - smooth(lt / 1.2), dof: { focus: focusLook(cm), aperture: 0.35, maxBlur: 5 } }, state: { lightsOn: 1 } };
      },
    },
    { // 1B: in towards the lit bedroom window; a shadow crosses the curtain; push through into the room
      s: c.s1b, e: c.s2a, set: 'exterior',
      frame: lt => {
        const len = c.s2a - c.s1b;
        const cm = move(lt, { pos: [[0, [bw.x + 1.6, bw.y - 1.2, bw.z + 7.5]], [len, [bw.x + 0.2, bw.y - 0.1, bw.z + 0.9]]], look: [[0, [bw.x, bw.y - 0.2, bw.z]], [len, [bw.x, bw.y, bw.z]]], fov: [[0, 30], [len, 36]], hand: 0.015, ease: easeIn });
        return {
          camera: cm,
          fx: { ...NIGHT, exposure: 1.15 + smooth((lt - len + 0.5) / 0.5) * 1.5, dof: { focus: focusOn(cm, bw), aperture: 0.8, maxBlur: 8 }, fade: smooth((lt - len + 0.18) / 0.18) },
          state: { lightsOn: 1, figure: pulse(lt, 1.3, 2.7, 0.4, 0.5) * 0.6, figureX: lerp(-0.5, 0.45, range(lt, 1.3, 2.7)) },
        };
      },
    },
    { // 2A: "Furniture supposedly..." low on the chest of drawers as it lurches off the wall
      s: c.s2a, e: c.s2a2, set: 'bedroom',
      frame: (lt, t) => {
        const ch = br.chest;
        const cm = move(lt, { pos: [[0, [ch.x - 1.4, 0.26, ch.z + 0.62]], [1.4, [ch.x - 1.25, 0.24, ch.z + 0.52]]], look: [ch.x - 0.35, 0.3, ch.z - 0.1], fov: 46, hand: 0.012 });
        const slide = 0.22 * smooth(range(t, at('furniture') + 0.25, at('furniture') + 0.55));
        return { camera: cm, fx: { ...COLD, exposure: 1.15, fade: 1 - smooth(lt / 0.15), dof: { focus: focusOn(cm, [ch.x - 0.2, 0.3, ch.z]), aperture: 2.2, maxBlur: 10 } },
          state: { mode: 'night', chestSlide: slide, chestShake: pulse(t, at('furniture') + 0.2, at('furniture') + 0.6, 0.05, 0.1), fear: 0.4 } };
      },
    },
    { // 2A2: "...moved on its own" over the chest towards the girls in their beds as it slides again
      s: c.s2a2, e: c.s2b, set: 'bedroom',
      frame: (lt, t) => {
        const cm = move(lt, { pos: [[0, [1.62, 1.32, 1.5]], [c.s2b - c.s2a2, [1.5, 1.18, 1.3]]], look: [[0, [-0.2, 0.62, -0.9]], [c.s2b - c.s2a2, [-0.1, 0.6, -0.9]]], fov: 38, hand: 0.02 });
        const slide = 0.22 + 0.7 * smooth(range(t, at('moved') + 0.05, at('own') + 0.2));
        return { camera: cm, fx: { ...COLD, exposure: 1.15, dof: { focus: focusOn(cm, [-0.1, 0.8, -1.1]), aperture: 1.2, maxBlur: 8 } },
          state: { mode: 'night', chestSlide: slide, chestShake: pulse(t, at('moved'), at('own') + 0.25, 0.05, 0.15), fear: 1, lookChest: 1 } };
      },
    },
    { // 2B: the landing, Peggy with a torch; the wall knocks and the picture jumps
      s: c.s2b, e: c.s2c, set: 'landing',
      frame: (lt, t) => {
        const len = c.s2c - c.s2b;
        const cm = move(lt, { pos: [[0, [0.3, 1.2, 1.95]], [len, [0.25, 1.25, 1.75]]], look: [[0, [-0.05, 1.35, -1.0]], [kWall[0] - c.s2b + 0.3, [-0.1, 1.38, -0.6]], [len, [-0.5, 1.48, la.pic.z]]], fov: [[0, 42], [len, 38]], hand: 0.03, handSpeed: 1.6 });
        const since = kWall.filter(k => t >= k).map(k => t - k);
        const knock = since.length ? Math.min(...since) : -1;
        const shake = knock >= 0 ? Math.exp(-knock * 10) * 0.02 : 0;
        cm.position.x += shake * Math.sin(t * 80); cm.updateMatrixWorld();
        const pz = lerp(-1.45, -0.55, smooth(range(t, c.s2b, kWall[1] + 0.2)));
        return { camera: cm, fx: { ...INTERIOR, exposure: 1.15, dof: { focus: focusOn(cm, [0.12, 1.4, pz]), aperture: 1.0, maxBlur: 8 } },
          state: { peggyZ: pz, walkPhase: (t - c.s2b) * 0.75, walkAmt: knock >= 0 && knock < 0.6 ? 0.1 : 0.5, knock, peggyYaw: 24 + 18 * smooth(range(t, kWall[0], kWall[0] + 0.4)), torchAt: [-0.57, 1.45 + 0.1 * Math.sin(t * 1.3), la.pic.z + 0.25 * Math.sin(t * 0.9)] } };
      },
    },
    { // 2C: the living room; a police officer in the doorway; the chair slides across the carpet
      s: c.s2c, e: c.s3a, set: 'living',
      frame: (lt, t) => {
        const len = c.s3a - c.s2c;
        const cm = move(lt, { pos: [[0, [1.45, 1.0, -1.05]], [len, [1.3, 1.02, -0.8]]], look: [[0, [-0.45, 0.82, 1.5]], [len, [-0.6, 0.9, 1.65]]], fov: 40, hand: 0.018 });
        const slide = smooth(range(t, at('police') + 0.15, at('involved') + 0.2));
        return { camera: cm, fx: { ...INTERIOR, exposure: 1.1, dof: { focus: focusOn(cm, [-0.6, 1.0, 1.9]), aperture: 0.8, maxBlur: 7 } },
          state: { wpc: 1, chairSlide: slide, fire: 0.9, lamp: 0.5 } };
      },
    },
    { // 3A: "But things became even stranger" the investigators record Janet in the bedroom
      s: c.s3a, e: c.s3b, set: 'bedroom',
      frame: (lt, t) => {
        const len = c.s3b - c.s3a;
        const ang = lerp(-0.25, 0.12, smoother(lt / len));
        const r = 1.75, cx = 0.05, cz = -0.45;  // the front wall is at z = 1.7: stay inside the room
        const cm = move(lt, { pos: [cx + Math.sin(ang) * r * 0.6 + 0.55, 1.42 - lt * 0.05, cz + Math.cos(ang) * r], look: [cx - 0.05, 0.78, cz - 0.15], fov: 40, hand: 0.01 });
        return { camera: cm, fx: { ...INTERIOR, exposure: 1.05, flash: Math.exp(-(t - at('but')) * 12) * 0.35 * (t > at('but') ? 1 : 0), dof: { focus: focusOn(cm, [-0.2, 0.9, -0.5]), aperture: 0.7, maxBlur: 6 } },
          state: { mode: 'session', level: 0.15 + 0.1 * Math.abs(noise1(t * 6)), speak: 0 } };
      },
    },
    { // 3B: Janet close: she begins to speak
      s: c.s3b, e: c.s3c, set: 'bedroom',
      frame: (lt, t) => {
        const len = c.s3c - c.s3b;
        const hd = sets.bedroom.anchors.janetHead();
        const face = [hd.x + 0.07, hd.y + 0.05, hd.z];
        const micHead = [-0.02, 1.12, -0.82];
        // over the microphone towards Janet; focus pulls from the mic to her as she starts to speak
        // three-quarter front on Janet past the microphone (soft in the foreground); slow push in
        const cm = move(lt, { pos: [[0, [face[0] + 0.95, face[1] + 0.03, face[2] - 0.6]], [len, [face[0] + 0.72, face[1], face[2] - 0.44]]], look: [[0, [face[0] + 0.02, face[1] - 0.06, face[2]]], [len, [face[0] + 0.04, face[1] - 0.04, face[2] + 0.02]]], fov: 32, hand: 0.004 });
        const sp = smooth(range(t, at('speaking') - 0.05, at('speaking') + 0.25));
        const pull = smooth(range(t, c.s3b, c.s3b + 0.7));
        return { camera: cm, fx: { ...INTERIOR, exposure: 0.95, vignette: 0.9, dof: { focus: lerp(focusOn(cm, micHead), focusOn(cm, face), pull), aperture: 1.2, maxBlur: 9 } },
          state: { mode: 'session', speak: sp, rate: 3.0, level: 0.1 + sp * 0.5 * Math.abs(noise1(t * 9)), brow: -0.1, frown: 0.5, janetLook: [1.6, 0.95, -0.42] } };
      },
    },
    { // 3C: push in on the recorder; reels and needles; the illustrative waveform turns deep and rough
      s: c.s3c, e: c.s4a, set: 'bedroom',
      frame: (lt, t) => {
        const len = c.s4a - c.s3c;
        const rc = br.recorder;
        const cm = move(lt, { pos: [[0, [rc.x - 0.15, rc.y + 0.5, rc.z + 0.75]], [len, [rc.x - 0.05, rc.y + 0.2, rc.z + 0.36]]], look: [[0, [rc.x, rc.y - 0.02, rc.z]], [len, [rc.x + 0.02, rc.y - 0.04, rc.z + 0.05]]], fov: 36, hand: 0.004, ease: easeOut });
        const deep = smooth(range(t, at('deep') - 0.05, at('deep') + 0.35));
        return {
          camera: cm,
          fx: { ...INTERIOR, exposure: 1.05, ca: 0.0025 + deep * 0.002, dof: { focus: focusOn(cm, rc), aperture: 1.4, maxBlur: 9 } },
          state: { mode: 'session', speak: 1, rate: 2.2, level: 0.35 + deep * 0.45 + 0.2 * Math.abs(noise1(t * 7)) },
          graphic: (g, tt) => waveform(g, tt, deep, lt, len),
        };
      },
    },
    { // 4A: the living room, the empty armchair by the gas fire
      s: c.s4a, e: c.s4b, set: 'living',
      frame: (lt, t) => {
        const len = c.s4b - c.s4a;
        const ch = lv.chair;
        const cm = move(lt, { pos: [[0, [ch.x - 2.1, 1.25, ch.z + 2.6]], [len, [ch.x - 1.55, 1.12, ch.z + 1.95]]], look: [[0, [ch.x - 0.3, 0.78, ch.z]], [len, [ch.x - 0.12, 0.75, ch.z]]], fov: 38, hand: 0.008, ease: t => t });
        return { camera: cm, fx: { ...INTERIOR, exposure: 1.1, fade: 1 - smooth(lt / 0.25), dof: { focus: focusOn(cm, ch), aperture: 0.8, maxBlur: 7 } },
          state: { fire: 1, lamp: 0.0, hall: 0, ghost: 0 } };
      },
    },
    { // 4B: a translucent figure in the armchair, briefly: a visualisation of what the voice claimed
      s: c.s4b, e: c.s4c, set: 'living',
      frame: (lt, t) => {
        const ch = lv.chair;
        const cm = move(lt, { pos: [[0, [ch.x - 1.55, 1.12, ch.z + 1.75]], [c.s4c - c.s4b, [ch.x - 1.3, 1.1, ch.z + 1.5]]], look: [ch.x - 0.05, 0.82, ch.z], fov: 36, hand: 0.006, ease: t => t });
        const on = smooth(range(t, at('previously') - 0.1, at('lived') - 0.05)) * (1 - smooth(range(t, end('house') - 0.15, end('house') + 0.25)));
        const flick = on * (0.65 + 0.35 * Math.max(0, noise1(t * 14))) * (noise1(t * 5.3) > -0.75 ? 1 : 0.2);
        return { camera: cm, fx: { ...COLD, exposure: 1.1, ca: 0.003 + on * 0.003, dof: { focus: focusOn(cm, ch), aperture: 0.9, maxBlur: 7 } },
          state: { fire: 1 - on * 0.5, lamp: 0, hall: 0, ghost: flick } };
      },
    },
    { // 4C: hours of tape: the recorder turns, the stack of tape boxes grows, the clock runs on
      s: c.s4c, e: c.s5a, set: 'living',
      frame: (lt, t) => {
        const len = c.s5a - c.s4c;
        const tb = lv.table;
        const cm = move(lt, { pos: [[0, [tb.x + 0.05, tb.y + 1.05, tb.z + 0.42]], [len, [tb.x + 0.18, tb.y + 0.78, tb.z + 0.38]]], look: [[0, [tb.x + 0.08, tb.y, tb.z - 0.08]], [len, [tb.x + 0.22, tb.y, tb.z - 0.1]]], fov: 40, hand: 0.006 });
        const n = 1 + Math.floor(11 * smooth(range(t, at('hours') - 0.1, end('events'))));
        return { camera: cm, fx: { ...INTERIOR, exposure: 1.1, dof: { focus: focusLook(cm), aperture: 0.9, maxBlur: 7 } },
          state: { fire: 0.8, lamp: 1, hall: 0.4, pendant: 1, tapes: n, reelSpeed: 6, level: 0.4 + 0.3 * Math.abs(noise1(t * 11)), clock: 23 + lt * 2.6 } };
      },
    },
    { // 5A: the desk: photographs, a newspaper, notes; Janet's later admission
      s: c.s5a, e: c.s5b, set: 'desk',
      frame: (lt, t) => {
        const len = c.s5b - c.s5a;
        const p = dk.papers;
        const cm = move(lt, { pos: [[0, [p.x - 0.45, p.y + 0.62, p.z + 0.42]], [len, [p.x + 0.18, p.y + 0.5, p.z + 0.38]]], look: [[0, [p.x - 0.25, p.y, p.z + 0.08]], [len, [p.x + 0.14, p.y, p.z + 0.02]]], fov: 38, hand: 0.005, ease: easeInOut });
        return { camera: cm, fx: { ...INTERIOR, exposure: 1.1, fade: 1 - smooth(lt / 0.2), dof: { focus: focusLook(cm), aperture: 1.6, maxBlur: 9 } },
          state: { lamp: 1, level: 0.35 + 0.2 * Math.abs(noise1(t * 5)), reelSpeed: 1 } };
      },
    },
    { // 5B: across the desk to the investigator and the turning reels; the lamp clicks off
      s: c.s5b, e: c.s5c, set: 'desk',
      frame: (lt, t) => {
        const len = c.s5c - c.s5b;
        const rc = dk.rec;
        const cm = move(lt, { pos: [[0, [rc.x + 0.42, rc.y + 0.08, rc.z + 0.62]], [len + 1.0, [rc.x + 0.2, rc.y + 0.14, rc.z + 0.85]]], look: [[0, [rc.x - 0.4, rc.y + 0.3, rc.z - 0.5]], [len + 1.0, [rc.x - 0.5, rc.y + 0.38, rc.z - 0.55]]], fov: 38, hand: 0.006 });
        const lampOn = t > c.s5c + 0.35 ? 0.0 : 1;
        return { camera: cm, fx: { ...INTERIOR, exposure: 1.1, dof: { focus: focusOn(cm, rc), aperture: 1.1, maxBlur: 8 } },
          state: { lamp: lampOn, level: (0.3 + 0.2 * Math.abs(noise1(t * 5))) * lampOn, reelSpeed: lerp(1, 0.2, range(t, c.s5b, c.s5c + 0.6)), grosseNod: 4 * Math.sin(lt * 0.7), grosseYaw: -4 } };
      },
    },
    { // 5C: dissolve back to the empty house; the bedroom light goes out; silence; three knocks
      s: c.s5c, e: blackAt, set: 'exterior', dissolve: 1.1,
      frame: (lt, t) => {
        const cm = move(lt, { pos: [[0, [9.8, 2.0, 13.4]], [blackAt - c.s5c, [9.3, 2.05, 12.5]]], look: [2.4, 3.7, -4], fov: 34, hand: 0.008 });
        const since = knocks.filter(k => t >= k).map(k => t - k);
        const kn = since.length ? Math.min(...since) : 9;
        cm.position.y += Math.exp(-kn * 14) * 0.012 * Math.sin(kn * 90); cm.updateMatrixWorld();
        return { camera: cm, fx: { ...NIGHT, exposure: 1.05, vignette: 0.8, dof: { focus: 17, aperture: 0.3, maxBlur: 5 } }, state: { lightsOn: t < lightsOff ? 1 : 0 } };
      },
    },
    { s: blackAt, e: D + 1, black: true },
  ];

  const labels = [
    { kind: 'recon', s: 0.6, e: c.s2a - 0.05 },
    { kind: 'place', title: 'ENFIELD, NORTH LONDON', sub: 'AUGUST 1977', s: 0.9, e: c.s1b + 1.4, y: 430 },
    { kind: 'recon', sub: "Based on the family's own reports", s: c.s2a + 0.1, e: c.s2c - 0.05 },
    { kind: 'report', sub: 'A police officer signed a statement that a chair moved', s: c.s2c + 0.1, e: c.s3a - 0.05 },
    { kind: 'recon', sub: 'SPR investigators recorded Janet in 1977-78', s: c.s3a + 0.05, e: c.s3c - 0.05 },
    { kind: 'illus', sub: 'Not the actual recording', s: c.s3c + 0.05, e: c.s4a - 0.05 },
    { kind: 'claim', sub: 'What the voice said about itself. Not evidence.', s: at('claimed') - 0.1, e: c.s4c - 0.05 },
    { kind: 'report', sub: 'Investigators logged many hours of audio tape', s: c.s4c + 0.05, e: c.s5a - 0.05 },
    { kind: 'report', sub: 'In a 1980 interview Janet said some events were faked', s: c.s5a + 0.1, e: c.s5b - 0.05 },
    { kind: 'skeptic', sub: 'Some SPR members suspected the voice was faked', s: c.s5b + 0.05, e: c.s5c + 0.6 },
  ];
  // furniture movements (the sound design scrapes on these)
  const slides = {
    chest1: [at('furniture') + 0.25, at('furniture') + 0.55],
    chest2: [at('moved') + 0.05, at('own') + 0.2],
    chair: [at('police') + 0.15, at('involved') + 0.2],
  };
  return { shots, labels, defaultCamera: camera, duration: D, cuts: c, knocks, blackAt, lightsOff, kWall, slides };
}

/** the illustrative waveform panel (scene 3): a child's voice, then low and rough. Clearly labelled as a graphic. */
function waveform(g, t, deep, lt, len) {
  const x0 = SAFE.left + 40, x1 = SAFE.right - 40, y0 = 830, h = 230, mid = y0 + h / 2;
  const a = smooth(lt / 0.3) * (1 - smooth((lt - len + 0.25) / 0.25));
  if (a <= 0) return;
  g.save();
  g.globalAlpha = a;
  g.fillStyle = 'rgba(4,10,8,0.72)';
  g.beginPath(); g.roundRect(x0 - 16, y0 - 46, x1 - x0 + 32, h + 70, 10); g.fill();
  g.strokeStyle = 'rgba(120,255,170,0.12)'; g.lineWidth = 1;
  for (let i = 0; i <= 8; i++) { const x = x0 + (x1 - x0) * i / 8; g.beginPath(); g.moveTo(x, y0); g.lineTo(x, y0 + h); g.stroke(); }
  for (let i = 0; i <= 4; i++) { const y = y0 + h * i / 4; g.beginPath(); g.moveTo(x0, y); g.lineTo(x1, y); g.stroke(); }
  g.font = '700 22px Ui'; g.fillStyle = deep > 0.5 ? '#ff6a5a' : '#8affc0'; g.textBaseline = 'alphabetic';
  g.fillText(deep > 0.5 ? 'LOW, ROUGH VOICE' : "CHILD'S VOICE", x0, y0 - 14);
  g.fillStyle = 'rgba(255,255,255,0.55)'; g.font = '600 20px Ui'; g.textAlign = 'right';
  g.fillText('ILLUSTRATION', x1, y0 - 14); g.textAlign = 'left';
  const N = 320;
  const col = deep > 0.5 ? [255, 90, 70] : [130, 255, 190];
  g.lineWidth = 3; g.strokeStyle = `rgb(${col.join(',')})`; g.shadowColor = `rgba(${col.join(',')},0.8)`; g.shadowBlur = 14;
  g.beginPath();
  for (let i = 0; i <= N; i++) {
    const u = i / N, x = x0 + (x1 - x0) * u;
    const tt = t * 1.0 - (1 - u) * 0.9;
    const env = 0.35 + 0.65 * Math.abs(fbm1(tt * 3.0 + 7));
    const child = Math.sin(tt * 260) * 0.45 + Math.sin(tt * 530 + 1) * 0.18;
    const low = Math.sin(tt * 75) * 0.75 + Math.sin(tt * 150 + 2) * 0.25 + (noise1(tt * 900) * 0.5) * (0.6 + 0.4 * Math.sin(tt * 37));
    const v = lerp(child * 0.6, low, deep) * env;
    const glitch = deep > 0.05 && deep < 0.95 ? noise1(tt * 2000) * 0.6 : 0;
    const y = mid - (v + glitch) * h * 0.42;
    if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
  }
  g.stroke();
  g.restore();
}
