// The film: worlds (built once, lazily), the shot list, transitions, and frame composition.
// renderFrame(t) is deterministic, so live playback, scrubbing and export all show the same frame.
import * as THREE from 'three';
import { Pipeline } from './engine/renderer.js';
import { Overlay } from './overlay.js';
import { SHOTS, WORLDS, DURATION, CUT_TO_BLACK } from './shots/index.js';
import timing from './timing.json';

export const W = 1080, H = 1920;

export class Film {
  constructor(outCanvas, { scale = 1 } = {}) {
    this.out = outCanvas;
    this.out.width = W; this.out.height = H;
    this.ctx = outCanvas.getContext('2d');
    this.overlay = new Overlay(this.ctx, timing);
    this.worlds = {};
    this.duration = DURATION;
    this.setScale(scale);
  }

  setScale(scale) {
    this.scale = scale;
    const w = Math.round(W * scale / 2) * 2, h = Math.round(H * scale / 2) * 2;
    if (this.pipe) this.pipe.renderer.dispose();
    this.gl = document.createElement('canvas');
    this.gl.width = w; this.gl.height = h;
    this.pipe = new Pipeline(this.gl, w, h);
    // materials and textures are re-uploaded to the new context on next render
  }

  world(name) {
    if (!this.worlds[name]) this.worlds[name] = WORLDS[name]();
    return this.worlds[name];
  }

  // build every world and compile shaders up front (avoids hitches during playback)
  async prepare(progress = () => {}) {
    const names = Object.keys(WORLDS);
    for (let i = 0; i < names.length; i++) {
      progress(i / names.length, names[i]);
      await new Promise((r) => setTimeout(r, 0));
      const w = this.world(names[i]);
      const shot = SHOTS.find((s) => s.world === names[i]);
      if (shot) { this.renderShot(shot, shot.start + 0.01, (shot.start + shot.end) / 2); }
    }
    progress(1, 'ready');
  }

  shotAt(t) {
    let idx = SHOTS.findIndex((s) => t >= s.start && t < s.end);
    if (idx < 0) idx = t < 0 ? 0 : SHOTS.length - 1;
    return idx;
  }

  renderShot(shot, t) {
    const w = this.world(shot.world);
    if (w.reset) w.reset();
    const lt = t - shot.start;
    const st = shot.update(w, lt, t, this) || {};
    if (w.update) w.update(t);
    this.pipe.render(w.scene, shot.camera, st, t);
    return st;
  }

  renderFrame(t) {
    const ctx = this.ctx;
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
    if (t >= CUT_TO_BLACK) { this.lastState = null; return; }
    const i = this.shotAt(t);
    const shot = SHOTS[i];
    const st = this.renderShot(shot, t);
    ctx.drawImage(this.gl, 0, 0, W, H);
    // dissolve from the previous shot
    const tr = shot.in;
    if (tr && tr.type === 'dissolve' && t < shot.start + tr.dur && i > 0) {
      const prev = SHOTS[i - 1];
      const a = 1 - (t - shot.start) / tr.dur;
      this.renderShot(prev, t);
      ctx.globalAlpha = a * a * (3 - 2 * a);
      ctx.drawImage(this.gl, 0, 0, W, H);
      ctx.globalAlpha = 1;
    }
    // dips to black at shot boundaries
    let dip = 0;
    if (tr && tr.type === 'dip') dip = Math.max(dip, 1 - (t - shot.start) / tr.dur);
    if (shot.out && shot.out.type === 'dip') dip = Math.max(dip, 1 - (shot.end - t) / shot.out.dur);
    if (st.fade) dip = Math.max(dip, st.fade);
    if (dip > 0) { ctx.fillStyle = `rgba(0,0,0,${Math.min(1, dip)})`; ctx.fillRect(0, 0, W, H); }
    // documentary labels, then captions on top
    this.overlay.labels(t, st.labels || []);
    this.overlay.captions(t);
    this.lastState = { shot: shot.name, i };
  }
}

// project a world point to output-canvas pixels (for labels pinned to 3D things)
export function toScreen(camera, v) {
  const p = v.clone().project(camera);
  return [(p.x * 0.5 + 0.5) * W, (-p.y * 0.5 + 0.5) * H, p.z];
}
