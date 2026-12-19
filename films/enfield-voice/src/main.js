// The film runtime: builds every set once, then draws any moment t of the film into a 1080x1920 frame
// (3D through the post pipeline, then captions and disclosure labels at full resolution).
// Used by the player (index.html) and by the headless renderer (tools/render.mjs via window.film).
import { Engine } from './core/engine.js';
import { Overlay, loadFonts } from './core/overlay.js';
import { Timeline } from './core/timeline.js';
import { buildSets, makeShots } from './film.js';

export const W = 1080, H = 1920;

export class Film {
  constructor({ scale = 0.5 } = {}) {
    this.glCanvas = document.createElement('canvas');
    this.glCanvas.width = W; this.glCanvas.height = H;
    this.out = document.createElement('canvas');
    this.out.width = W; this.out.height = H;
    this.ctx = this.out.getContext('2d', { willReadFrequently: false });
    this.engine = new Engine(this.glCanvas, { width: W, height: H, scale });
    this.overlay = new Overlay(this.out);
    this.mixCanvas = null;
    this.ready = false;
  }
  async init(words, onProgress = () => {}) {
    await loadFonts();
    onProgress('narration timing');
    this.words = words;
    this.tl = new Timeline(words);
    onProgress('building sets');
    this.sets = await buildSets(this.engine, onProgress);
    this.retime(words);
    // compile every set's shaders up front so playback does not stutter on cuts
    onProgress('compiling shaders');
    for (const s of Object.values(this.sets)) this.engine.renderer.compile(s.scene, this.shots.defaultCamera);
    this.ready = true;
  }
  /** new narration timing (e.g. an imported voice): captions and every shot follow the words */
  retime(words) {
    this.words = words;
    this.tl = new Timeline(words);
    const cut = makeShots(this.sets, this.tl);
    this.cut = cut;
    this.shots = { list: cut.shots, labels: cut.labels, defaultCamera: cut.defaultCamera };
    this.duration = cut.duration;
  }
  setScale(s) { this.engine.setScale(s); }
  cues() {
    const { cuts, knocks, blackAt, lightsOff, kWall, slides, duration } = this.cut;
    return { duration, cuts, knocks, blackAt, lightsOff, kWall, slides, shots: this.shots.list.map(s => ({ s: s.s, e: s.e, set: s.set || 'black', dissolve: s.dissolve || 0 })) };
  }

  _render3D(shot, t) {
    const lt = t - shot.s;
    const f = shot.frame(lt, t);
    const set = this.sets[shot.set];
    set.update(t, f.state || {}, f.camera);
    this.engine.render(set.scene, f.camera, f.fx || {}, t);
    return f;
  }
  /** draw the frame at time t (seconds) into this.out */
  draw(t) {
    const g = this.ctx;
    const list = this.shots.list;
    let i = list.findIndex(s => t >= s.s && t < s.e);
    if (i < 0) i = t < list[0].s ? 0 : list.length - 1;
    const shot = list[i];
    let f;
    if (shot.black) {
      g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
      f = { labels: true };
    } else {
      const dis = shot.dissolve || 0;
      const prev = list[i - 1];
      if (dis > 0 && prev && !prev.black && t - shot.s < dis) {
        // cross-dissolve: the outgoing shot carries on under the incoming one
        this._render3D(prev, t);
        if (!this.mixCanvas) { this.mixCanvas = document.createElement('canvas'); this.mixCanvas.width = W; this.mixCanvas.height = H; }
        this.mixCanvas.getContext('2d').drawImage(this.glCanvas, 0, 0);
        f = this._render3D(shot, t);
        const a = (t - shot.s) / dis, e = a * a * (3 - 2 * a);
        g.globalAlpha = 1; g.drawImage(this.mixCanvas, 0, 0);
        g.globalAlpha = e; g.drawImage(this.glCanvas, 0, 0); g.globalAlpha = 1;
      } else {
        f = this._render3D(shot, t);
        g.drawImage(this.glCanvas, 0, 0);
      }
    }
    if (f.graphic) f.graphic(g, t);
    this.overlay.drawLabels(this.shots.labels, t);
    this.overlay.drawCaption(this.tl.captionAt(t), t);
    return this.out;
  }
}

/** headless hook for tools/render.mjs */
export async function exposeForRender() {
  const q = new URLSearchParams(location.search);
  const film = new Film({ scale: Number(q.get('scale') || 1) });
  const words = await fetch('audio/narration.words.json').then(r => r.json());
  await film.init(words, m => console.log('[init]', m));
  window.film = {
    ready: true, duration: film.duration, film,
    /** every timed event of the edit, for the sound design (tools/sound.py) */
    cues: () => film.cues(),
    async capture(t, url) {
      film.draw(t);
      const px = film.ctx.getImageData(0, 0, W, H).data;
      await fetch(url, { method: 'POST', body: px });
      return true;
    },
  };
}
