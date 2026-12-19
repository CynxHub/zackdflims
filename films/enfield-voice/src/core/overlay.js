// 2D layer drawn over the 3D frame at full output resolution (1080x1920):
// word-synced captions, and the labels that tell the viewer what kind of image they are looking at.
import { clamp, smooth, easeOut } from './util.js';

export const FONTS = [
  ['Cap', 'assets/fonts/montserrat-latin-800-normal.woff2', 800],
  ['Ui', 'assets/fonts/inter-700-normal.woff2', 700],
  ['Ui', 'assets/fonts/inter-600-normal.woff2', 600],
  ['Mono', 'assets/fonts/jetbrains-mono-latin-500-normal.woff2', 500],
  ['Serif', 'assets/fonts/Newsreader-500-normal.woff2', 500],
];
export async function loadFonts(base = '') {
  await Promise.all(FONTS.map(async ([fam, url, w]) => {
    const f = new FontFace(fam, `url(${base}${url})`, { weight: String(w) });
    await f.load(); document.fonts.add(f);
  }));
}

// YouTube Shorts safe area (1080x1920): keep text clear of the top bar, the right-hand buttons and the bottom title block
export const SAFE = { top: 220, bottom: 1440, left: 70, right: 930 };
const CAP = { size: 82, lineH: 92, maxW: 840, y: 1236, red: '#ff2d2d' };

function backOut(t) { const c1 = 1.9, c3 = c1 + 1; t = clamp(t); return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); }

export class Overlay {
  constructor(canvas) {
    this.c = canvas; this.g = canvas.getContext('2d');
    this.W = canvas.width; this.H = canvas.height;
    this.layouts = new Map();
  }
  clear() { this.g.clearRect(0, 0, this.W, this.H); }

  _layout(group) {
    if (this.layouts.has(group)) return this.layouts.get(group);
    const g = this.g;
    g.font = `800 ${CAP.size}px Cap`;
    const space = g.measureText(' ').width * 0.9;
    const items = group.words.map(w => {
      const text = w.w.toUpperCase().replace(/[.,;:]+$/, '');
      return { w, text, width: g.measureText(text).width };
    });
    // greedy line breaking, then balance two lines
    const lines = [[]];
    let lw = 0;
    for (const it of items) {
      if (lines[lines.length - 1].length && lw + space + it.width > CAP.maxW) { lines.push([]); lw = 0; }
      lines[lines.length - 1].push(it); lw += (lw ? space : 0) + it.width;
    }
    if (lines.length === 2 && lines[0].length > 1) {
      const wid = l => l.reduce((n, it) => n + it.width, 0) + space * (l.length - 1);
      while (lines[0].length > 1 && wid(lines[0]) - lines[0][lines[0].length - 1].width > wid(lines[1]) + lines[0][lines[0].length - 1].width) {
        lines[1].unshift(lines[0].pop());
      }
    }
    const y0 = CAP.y - (lines.length - 1) * CAP.lineH / 2;
    lines.forEach((l, li) => {
      const total = l.reduce((n, it) => n + it.width, 0) + space * (l.length - 1);
      let x = this.W / 2 - total / 2;
      for (const it of l) { it.x = x + it.width / 2; it.y = y0 + li * CAP.lineH; x += it.width + space; }
    });
    this.layouts.set(group, items);
    return items;
  }

  drawCaption(group, t) {
    if (!group) return;
    const g = this.g;
    const items = this._layout(group);
    const out = clamp((group.e - t) / 0.12);  // quick fade as the group leaves
    g.save();
    g.font = `800 ${CAP.size}px Cap`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineJoin = 'round'; g.miterLimit = 2;
    for (const it of items) {
      const lt = t - it.w.s + 0.02; // pops on the word's first syllable
      if (lt < 0) continue;
      const k = backOut(lt / 0.2);
      const sc = 0.72 + 0.28 * k;
      const a = clamp(lt / 0.05) * out;
      const dy = (1 - easeOut(lt / 0.24)) * 16;
      g.save();
      g.globalAlpha = a;
      g.translate(it.x, it.y + dy);
      g.scale(sc, sc);
      g.shadowColor = 'rgba(0,0,0,0.65)'; g.shadowBlur = 22; g.shadowOffsetY = 6;
      g.strokeStyle = '#000'; g.lineWidth = 17; g.strokeText(it.text, 0, 0);
      g.shadowColor = 'transparent';
      g.fillStyle = it.w.key ? CAP.red : '#ffffff';
      g.fillText(it.text, 0, 0);
      g.restore();
    }
    g.restore();
  }

  /**
   * labels: [{kind, title, sub, s, e}] kinds: recon | report | claim | illus | place
   * Labels stack from the top of the safe area, each fading and sliding in.
   */
  drawLabels(labels, t) {
    let y = SAFE.top + 10;
    for (const L of labels) {
      if (t < L.s - 0.001 || t > L.e) continue;
      const a = Math.min(smooth((t - L.s) / 0.3), smooth((L.e - t) / 0.3));
      if (L.kind === 'place') { this._place(L, t, a); continue; }
      y += this._tag(L, y, a, t) + 14;
    }
  }

  _tag(L, y, a, t) {
    const g = this.g;
    const styles = {
      recon: { accent: '#ffffff', head: 'DRAMATIZED RECONSTRUCTION', dot: true },
      report: { accent: '#f2c14e', head: 'HISTORICAL REPORT' },
      claim: { accent: '#ff3b3b', head: 'VISUALIZATION OF AN UNPROVEN CLAIM' },
      illus: { accent: '#7fd0ff', head: 'ILLUSTRATIVE GRAPHIC' },
      skeptic: { accent: '#9be37a', head: 'DOCUMENTED SKEPTICISM' },
    };
    const st = styles[L.kind];
    const head = L.title || st.head;
    g.save();
    g.globalAlpha = a;
    const x = SAFE.left + (1 - a) * -24;
    g.font = '700 27px Ui';
    const hw = g.measureText(head).width + head.length * 1.6 + (st.dot ? 30 : 0);
    g.font = '600 25px Ui';
    const sw = L.sub ? g.measureText(L.sub).width : 0;
    const w = Math.min(Math.max(hw, sw) + 44, SAFE.right - SAFE.left);
    const h = L.sub ? 88 : 54;
    g.fillStyle = 'rgba(8,8,10,0.62)';
    roundRect(g, x, y, w, h, 8); g.fill();
    g.fillStyle = st.accent; g.fillRect(x, y, 5, h);
    let tx = x + 22;
    if (st.dot) {
      const blink = 0.55 + 0.45 * Math.round((Math.sin(t * Math.PI * 2 * 0.9) + 1) / 2);
      g.fillStyle = `rgba(255,50,50,${blink})`; g.beginPath(); g.arc(tx + 8, y + 27, 8, 0, Math.PI * 2); g.fill();
      tx += 30;
    }
    g.fillStyle = L.kind === 'claim' ? '#ff5a5a' : st.accent === '#ffffff' ? '#fff' : st.accent;
    g.font = '700 27px Ui'; g.textBaseline = 'middle';
    spaced(g, head, tx, y + 28, 1.6);
    if (L.sub) { g.fillStyle = 'rgba(255,255,255,0.88)'; g.font = '600 25px Ui'; g.fillText(L.sub, x + 22, y + 63); }
    g.restore();
    return h;
  }

  /** typewriter place/date card in the lower part of the safe area */
  _place(L, t, a) {
    const g = this.g;
    const lt = t - L.s;
    const lines = [L.title, L.sub].filter(Boolean);
    g.save(); g.globalAlpha = a;
    g.textBaseline = 'alphabetic';
    let y = L.y || 1430;
    let shown = Math.floor(lt / 0.045);
    lines.forEach((line, i) => {
      g.font = i === 0 ? '500 44px Mono' : '500 34px Mono';
      const n = clamp(shown, 0, line.length);
      shown -= line.length + 4;
      const txt = line.slice(0, n);
      g.fillStyle = 'rgba(0,0,0,0.5)'; g.fillText(txt, SAFE.left + 3, y + 3);
      g.fillStyle = i === 0 ? '#f3efe6' : 'rgba(243,239,230,0.8)';
      g.fillText(txt, SAFE.left, y);
      if (n < line.length && n > 0 || (i === lines.length - 1 && n === line.length && Math.floor(t * 2.2) % 2 === 0)) {
        const cw = g.measureText(txt).width;
        g.fillRect(SAFE.left + cw + 6, y - (i === 0 ? 36 : 28), i === 0 ? 22 : 17, i === 0 ? 42 : 33);
      }
      y += i === 0 ? 56 : 46;
    });
    g.restore();
  }

  fade(a) { if (a <= 0) return; this.g.fillStyle = `rgba(0,0,0,${clamp(a)})`; this.g.fillRect(0, 0, this.W, this.H); }
}

function spaced(g, text, x, y, sp) {
  for (const ch of text) { g.fillText(ch, x, y); x += g.measureText(ch).width + sp; }
}
function roundRect(g, x, y, w, h, r) {
  g.beginPath(); g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.quadraticCurveTo(x + w, y, x + w, y + r);
  g.lineTo(x + w, y + h - r); g.quadraticCurveTo(x + w, y + h, x + w - r, y + h); g.lineTo(x + r, y + h);
  g.quadraticCurveTo(x, y + h, x, y + h - r); g.lineTo(x, y + r); g.quadraticCurveTo(x, y, x + r, y); g.closePath();
}
