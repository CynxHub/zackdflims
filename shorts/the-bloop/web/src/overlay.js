// DOM overlay drawn over the 1080x1920 frame: captions (word-timed), fact/speculation tags, map pins,
// the hydrophone spectrogram readout and a depth gauge. Immediate-mode: shots describe what to show each
// frame; anything not described is hidden. No CSS transitions, so a frame depends only on t.
import { WORDS, CAPTIONS } from './timeline.js';

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const easeOutBack = x => { const c1 = 1.9, c3 = c1 + 1; x = clamp(x); return 1 + c3 * (x - 1) ** 3 + c1 * (x - 1) ** 2; };

export class Overlay {
  constructor(root, TL) {
    this.root = root;
    this.cut = TL.CUT;
    this.pool = new Map();
    this.used = new Set();
    // captions: one element per caption group, one span per word (unspoken words keep their space, invisible)
    this.capRoot = document.createElement('div');
    this.capRoot.className = 'caps';
    root.appendChild(this.capRoot);
    this.capEls = CAPTIONS.map((c) => {
      const el = document.createElement('div');
      el.className = 'cap';
      el.style.display = 'none';
      c.w.forEach((wi, k) => {
        const w = WORDS[wi];
        const sp = document.createElement('span');
        sp.className = 'w' + (w.hl ? ' hl-' + w.hl : '');
        sp.textContent = w.w.replace(/[.,;:]+$/, '');
        el.appendChild(sp);
        if (k < c.w.length - 1) el.appendChild(document.createTextNode(' '));
      });
      this.capRoot.appendChild(el);
      return el;
    });
  }

  frame(t) { this.t = t; this.used.clear(); }

  el(id, cls, make) {
    let e = this.pool.get(id);
    if (!e) {
      e = document.createElement('div');
      e.className = cls;
      if (make) make(e);
      this.root.appendChild(e);
      this.pool.set(id, e);
    }
    this.used.add(id);
    e.style.display = '';
    return e;
  }

  // A labelled tag. kind: 'fact' (verified), 'spec' (speculation), 'audio' (real recording), 'note'
  tag(id, { kind = 'fact', title, text, x = 70, y = 250, a = 1, w }) {
    const e = this.el(id, 'tag tag-' + kind, (e) => {
      e.innerHTML = `<div class="tag-k"></div><div class="tag-t"></div><div class="tag-s"></div>`;
    });
    e.children[0].textContent = title;
    e.children[1].textContent = text || '';
    e.children[1].style.display = text ? '' : 'none';
    e.style.left = x + 'px'; e.style.top = y + 'px';
    if (w) e.style.width = w + 'px';
    const k = clamp(a);
    e.style.opacity = k;
    e.style.transform = `translateY(${(1 - easeOutBack(k)) * 26}px)`;
  }

  // A pin on a projected 3D point: dot + line + label
  pin(id, { x, y, text, sub, a = 1, side = 'right', color = '#fff', dy = -70, dx = 60 }) {
    const e = this.el(id, 'pin', (e) => { e.innerHTML = `<svg class="pin-svg" width="1080" height="1920"><line/><circle r="9"/><circle r="20" class="halo"/></svg><div class="pin-l"><b></b><i></i></div>`; });
    const svg = e.children[0], lab = e.children[1];
    const lx = x + (side === 'right' ? dx : -dx), ly = y + dy;
    const ln = svg.children[0];
    ln.setAttribute('x1', x); ln.setAttribute('y1', y); ln.setAttribute('x2', lx); ln.setAttribute('y2', ly);
    ln.setAttribute('stroke', color);
    for (const c of [svg.children[1], svg.children[2]]) { c.setAttribute('cx', x); c.setAttribute('cy', y); }
    svg.children[1].setAttribute('fill', color);
    svg.children[2].setAttribute('stroke', color);
    lab.children[0].textContent = text; lab.children[1].textContent = sub || '';
    lab.style.left = (side === 'right' ? lx + 10 : lx - 10) + 'px';
    lab.style.top = (ly - 30) + 'px';
    lab.style.transform = side === 'right' ? '' : 'translateX(-100%)';
    lab.style.textAlign = side === 'right' ? 'left' : 'right';
    e.style.opacity = clamp(a);
  }

  // Spectrogram readout of the real recording, drawn up to `progress` (0..1 of the data)
  spectro(id, { spec, x = 70, y = 1460, w = 560, h = 210, a = 1, progress = 1, from = 0, to = 1, title, sub }) {
    const e = this.el(id, 'spec', (e) => {
      e.innerHTML = `<div class="spec-h"><span class="dot"></span><b></b><i></i></div><canvas width="560" height="210"></canvas><div class="spec-ax"><span>50 Hz</span><span>0 Hz</span></div>`;
      e._img = null;
    });
    e.style.left = x + 'px'; e.style.top = y + 'px'; e.style.opacity = clamp(a);
    e.children[0].children[1].textContent = title || '';
    e.children[0].children[2].textContent = sub || '';
    const cv = e.children[1], g = cv.getContext('2d');
    if (!e._img) {
      // pre-render the whole spectrogram once, in an ocean-instrument palette
      const c0 = Math.floor(from * spec.cols), c1 = Math.ceil(to * spec.cols);
      const off = document.createElement('canvas'); off.width = c1 - c0; off.height = spec.rows;
      const og = off.getContext('2d'), im = og.createImageData(off.width, off.height);
      for (let c = c0; c < c1; c++) for (let r = 0; r < spec.rows; r++) {
        const v = spec.data[c][r] / 255, i = ((spec.rows - 1 - r) * off.width + (c - c0)) * 4;
        const q = v ** 1.6;
        im.data[i] = 255 * clamp(q * 2.2 - 0.9); im.data[i + 1] = 255 * clamp(q * 1.6 - 0.25); im.data[i + 2] = 255 * clamp(0.18 + q * 1.4);
        im.data[i + 3] = 255;
      }
      og.putImageData(im, 0, 0);
      e._img = off;
    }
    g.fillStyle = '#02070b'; g.fillRect(0, 0, cv.width, cv.height);
    const p = clamp(progress);
    g.imageSmoothingEnabled = true;
    g.drawImage(e._img, 0, 0, e._img.width * p, e._img.height, 0, 0, cv.width * p, cv.height);
    // scan line
    g.fillStyle = 'rgba(160,230,255,0.85)'; g.fillRect(cv.width * p - 2, 0, 2, cv.height);
    // grid
    g.strokeStyle = 'rgba(120,200,255,0.12)'; g.lineWidth = 1;
    for (let k = 1; k < 5; k++) { g.beginPath(); g.moveTo(0, k * cv.height / 5); g.lineTo(cv.width, k * cv.height / 5); g.stroke(); }
  }

  // Depth gauge on the left edge
  depth(id, { value, unit = 'ft', a = 1, x = 70, y = 330, label = 'DEPTH' }) {
    const e = this.el(id, 'depth', (e) => { e.innerHTML = `<i></i><b></b>`; });
    e.children[0].textContent = label;
    e.children[1].textContent = `${Math.round(value).toLocaleString('en-US')} ${unit}`;
    e.style.left = x + 'px'; e.style.top = y + 'px'; e.style.opacity = clamp(a);
  }

  // Free text block
  text(id, { html, x, y, a = 1, cls = 'note', w }) {
    const e = this.el(id, 'txt ' + cls);
    if (e._html !== html) { e.innerHTML = html; e._html = html; }
    e.style.left = x + 'px'; e.style.top = y + 'px'; e.style.opacity = clamp(a);
    if (w) e.style.width = w + 'px';
  }

  captions(t) {
    // the active caption: the latest one whose first word has started, until the next starts or it lingers too long
    let idx = -1;
    for (let i = 0; i < CAPTIONS.length; i++) if (t >= CAPTIONS[i].s) idx = i;
    this.capEls.forEach((el, i) => {
      if (i !== idx) { if (el.style.display !== 'none') el.style.display = 'none'; return; }
      const c = CAPTIONS[i];
      const next = CAPTIONS[i + 1];
      const hideAt = Math.min(next ? next.s : Infinity, c.e + 0.55);
      if (t >= hideAt || t >= this.cut) { el.style.display = 'none'; return; }
      el.style.display = '';
      const spans = el.querySelectorAll('.w');
      c.w.forEach((wi, k) => {
        const w = WORDS[wi], sp = spans[k];
        const age = t - w.s;
        if (age < 0) { sp.style.visibility = 'hidden'; return; }       // never before the word is spoken
        sp.style.visibility = 'visible';
        const pk = clamp(age / 0.16);
        const s = 0.72 + 0.28 * easeOutBack(pk);
        sp.style.transform = `translateY(${(1 - pk) * 10}px) scale(${s.toFixed(4)})`;
        sp.style.opacity = clamp(age / 0.06).toFixed(3);
      });
    });
  }

  finish(t) {
    this.captions(t);
    for (const [id, e] of this.pool) if (!this.used.has(id) && e.style.display !== 'none') e.style.display = 'none';
  }
}
