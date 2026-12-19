// 2D layer drawn over the 3D frame: word-by-word captions locked to the narration's forced-alignment
// timestamps, documentary labels (place/date, "as reported", theories, the speculation warning),
// map labels and measurement callouts. Drawn on the output canvas, so preview and export match.
import { clamp, easeOut, range, smooth } from './engine/util.js';

export const SAFE = { left: 96, right: 960, captionY: 1205, top: 230 }; // YouTube Shorts-safe placement (1080x1920)
const CAPTION_LAG = 0.03; // a word appears 30 ms after it starts in the audio: never ahead of the narrator

// group words into chunks of 2-4 that fit on one caption line, breaking after punctuation
const MAX_CHARS = 14;
const WEAK = /^(the|a|an|to|of|so|that|their|all|and|on|in|by|was|had|have|been|is)$/i;
export function buildChunks(words) {
  const chunks = [];
  let cur = [];
  const flush = () => { if (cur.length) chunks.push(cur); cur = []; };
  const len = (arr) => arr.map((x) => x.w).join(' ').length;
  words.forEach((w, i) => {
    cur.push(w);
    const next = words[i + 1];
    const punct = /[,.;:!?]$/.test(w.w);
    const lineEnd = !next || next.line !== w.line;
    if (lineEnd) return flush();
    if (punct && cur.length >= 2) return flush();
    if (punct && cur.length === 1 && next.s - w.e > 0.35) return flush();
    const wouldBe = len([...cur, next]);
    if (cur.length >= 4 || (cur.length >= 2 && wouldBe > MAX_CHARS)) {
      // never end a chunk on a dangling "the / a / of": carry it into the next chunk
      if (WEAK.test(w.w)) {
        if (cur.length > 2) { cur.pop(); flush(); cur.push(w); return; }
        if (wouldBe <= 19) return; // keep "the Devil" together on a slightly longer line
      }
      return flush();
    }
  });
  flush();
  // merge single-word chunks into a neighbour on the same narration line
  for (let i = 0; i < chunks.length; i++) {
    if (chunks[i].length !== 1) continue;
    const nx = chunks[i + 1], pv = chunks[i - 1];
    if (nx && nx[0].line === chunks[i][0].line && nx.length < 4) { chunks[i + 1] = [...chunks[i], ...nx]; chunks.splice(i, 1); i--; }
    else if (pv && pv[0].line === chunks[i][0].line && pv.length < 4) { chunks[i - 1] = [...pv, ...chunks[i]]; chunks.splice(i, 1); i--; }
  }
  return chunks.map((c) => ({ words: c, s: c[0].s, e: c[c.length - 1].e }));
}

export class Overlay {
  constructor(ctx, timing) {
    this.ctx = ctx;
    this.timing = timing;
    this.chunks = buildChunks(timing.words);
  }

  // ---------- captions ----------
  captions(t) {
    const ctx = this.ctx;
    // current chunk: the last one whose first word has started; hidden 0.6 s after its last word
    let cur = null;
    for (let i = 0; i < this.chunks.length; i++) {
      const c = this.chunks[i];
      const next = this.chunks[i + 1];
      const start = c.s + CAPTION_LAG;
      const end = next ? Math.min(next.s + CAPTION_LAG, c.e + 0.7) : c.e + 0.7;
      if (t >= start && t < end) { cur = c; break; }
    }
    if (!cur) return;
    const words = cur.words.filter((w) => t >= w.s + CAPTION_LAG);
    if (!words.length) return;
    let size = 84;
    ctx.save();
    ctx.textBaseline = 'alphabetic';
    const font = (s) => `800 ${s}px Montserrat, 'Arial Black', sans-serif`;
    // layout uses all words of the chunk, so revealed words never shift position
    const all = cur.words.map((w) => w.w.toUpperCase().replace(/[.,;:]$/, ''));
    ctx.font = font(size);
    let space = size * 0.28;
    let widths = all.map((w) => ctx.measureText(w).width);
    let total = widths.reduce((a, b) => a + b, 0) + space * (all.length - 1);
    const maxW = SAFE.right - SAFE.left - 40;
    let lines = [[0, all.length]];
    if (total > maxW && total < maxW * 1.32) {
      // slightly too wide: shrink to one line rather than wrap
      size = Math.floor(size * maxW / total); ctx.font = font(size); space = size * 0.28;
      widths = all.map((w) => ctx.measureText(w).width);
    } else if (total > maxW) {
      // two lines, balanced
      let best = 1, bestD = 1e9;
      for (let k = 1; k < all.length; k++) {
        const a = widths.slice(0, k).reduce((x, y) => x + y, 0) + space * (k - 1);
        const b = widths.slice(k).reduce((x, y) => x + y, 0) + space * (all.length - k - 1);
        const d = Math.max(a, b);
        if (d < bestD) { bestD = d; best = k; }
      }
      lines = [[0, best], [best, all.length]];
      if (bestD > maxW) { size = Math.floor(size * maxW / bestD); ctx.font = font(size); widths = all.map((w) => ctx.measureText(w).width); }
    }
    const lineH = size * 1.12;
    const cx = (SAFE.left + SAFE.right) / 2;
    const y0 = SAFE.captionY - (lines.length - 1) * lineH / 2;
    lines.forEach(([a, b], li) => {
      const lw = widths.slice(a, b).reduce((x, y) => x + y, 0) + space * (b - a - 1);
      let x = cx - lw / 2;
      for (let i = a; i < b; i++) {
        const w = cur.words[i];
        const age = t - (w.s + CAPTION_LAG);
        if (age >= 0) {
          const k = easeOut(age / 0.14);
          const sc = 0.78 + 0.22 * k + Math.sin(clamp(age / 0.2) * Math.PI) * 0.06;
          ctx.save();
          ctx.globalAlpha = clamp(age / 0.07);
          ctx.translate(x + widths[i] / 2, y0 + li * lineH);
          ctx.scale(sc, sc);
          ctx.font = font(size);
          ctx.textAlign = 'center';
          ctx.lineJoin = 'round'; ctx.miterLimit = 2;
          ctx.shadowColor = 'rgba(0,0,0,0.75)'; ctx.shadowBlur = 18; ctx.shadowOffsetY = 5;
          ctx.lineWidth = size * 0.2;
          ctx.strokeStyle = '#000';
          ctx.strokeText(all[i], 0, 0);
          ctx.shadowColor = 'transparent';
          if (w.hi) {
            ctx.fillStyle = '#b3141c';
            ctx.fillText(all[i], 0, 0);
            ctx.globalAlpha *= 0.35; ctx.fillStyle = '#ff5a4a';
            ctx.fillText(all[i], 0, -size * 0.04);
          } else {
            ctx.fillStyle = '#ffffff';
            ctx.fillText(all[i], 0, 0);
          }
          ctx.restore();
        }
        x += widths[i] + space;
      }
    });
    ctx.restore();
  }

  // ---------- labels ----------
  // spec: {kind, text, sub, t0, t1, x, y, align}
  labels(t, list = []) {
    for (const L of list) {
      const a = Math.min(easeOut(range(t, L.t0, L.t0 + 0.35)), 1 - smooth(range(t, L.t1 - 0.3, L.t1)));
      if (a <= 0) continue;
      const fn = this[L.kind];
      if (fn) fn.call(this, L, a, t);
    }
  }

  place(L, a) { // stacked place / date card, top-left
    const ctx = this.ctx;
    ctx.save();
    ctx.globalAlpha = a;
    const x = L.x ?? SAFE.left, y = (L.y ?? 300) + (1 - a) * 14;
    ctx.fillStyle = 'rgba(232, 222, 205, 0.92)';
    ctx.font = `500 30px 'JetBrains Mono', monospace`;
    ctx.shadowColor = 'rgba(0,0,0,0.8)'; ctx.shadowBlur = 14;
    ctx.fillText(spaced(L.text), x, y);
    ctx.fillStyle = '#b3141c';
    ctx.fillRect(x, y + 20, 90 * a, 4);
    ctx.fillStyle = 'rgba(245, 240, 230, 0.96)';
    ctx.font = `500 50px Newsreader, Georgia, serif`;
    ctx.fillText(L.sub, x, y + 82);
    ctx.restore();
  }

  chip(L, a) { // "REPORTED" / "THEORY" / "RECONSTRUCTION" tags
    const ctx = this.ctx;
    ctx.save();
    ctx.globalAlpha = a;
    const x = L.x ?? SAFE.left, y = (L.y ?? 360) + (1 - a) * 12;
    const tagCol = L.color || 'rgba(232, 222, 205, 0.95)';
    ctx.font = `700 26px Inter, sans-serif`;
    const tag = spaced(L.tag || 'REPORTED');
    const tw = ctx.measureText(tag).width;
    ctx.font = `500 40px Newsreader, Georgia, serif`;
    const lines = wrap(ctx, L.text, (L.w ?? 760) - 40);
    const bw = Math.max(tw + 44, ...lines.map((l) => ctx.measureText(l).width + 44));
    const bh = 64 + lines.length * 50 + (L.sub ? 40 : 0);
    ctx.fillStyle = 'rgba(8, 10, 14, 0.62)';
    roundRect(ctx, x, y, bw, bh, 10); ctx.fill();
    ctx.strokeStyle = L.border || 'rgba(232, 222, 205, 0.35)'; ctx.lineWidth = 2;
    roundRect(ctx, x, y, bw, bh, 10); ctx.stroke();
    ctx.fillStyle = tagCol;
    ctx.font = `700 26px Inter, sans-serif`;
    ctx.fillText(tag, x + 22, y + 42);
    ctx.fillStyle = '#f3eee6';
    ctx.font = `500 40px Newsreader, Georgia, serif`;
    lines.forEach((l, i) => ctx.fillText(l, x + 22, y + 92 + i * 50));
    if (L.sub) {
      ctx.fillStyle = 'rgba(232, 222, 205, 0.7)';
      ctx.font = `500 26px Inter, sans-serif`;
      ctx.fillText(L.sub, x + 22, y + 92 + lines.length * 50 + 6);
    }
    ctx.restore();
  }

  speculation(L, a, t) { // unmistakable warning over supernatural imagery
    const ctx = this.ctx;
    ctx.save();
    const pulse = 0.85 + 0.15 * Math.sin(t * 6);
    ctx.globalAlpha = a;
    const x = SAFE.left, y = (L.y ?? 330) + (1 - a) * 12, w = SAFE.right - SAFE.left - 40;
    ctx.fillStyle = 'rgba(20, 2, 4, 0.72)';
    roundRect(ctx, x, y, w, 200, 12); ctx.fill();
    ctx.strokeStyle = `rgba(214, 30, 38, ${0.9 * pulse})`; ctx.lineWidth = 4;
    roundRect(ctx, x, y, w, 200, 12); ctx.stroke();
    ctx.fillStyle = '#e0262f';
    ctx.font = `800 52px Montserrat, sans-serif`;
    ctx.fillText('SPECULATION', x + 30, y + 72);
    ctx.fillStyle = '#f3eee6';
    ctx.font = `500 36px Newsreader, Georgia, serif`;
    ctx.fillText(L.text || 'What some feared in 1855 \u2014 not evidence.', x + 30, y + 126);
    ctx.fillStyle = 'rgba(243, 238, 230, 0.7)';
    ctx.font = `500 25px Inter, sans-serif`;
    ctx.fillText(L.sub || 'An artist\u2019s depiction of a superstition, not of any recorded sighting.', x + 30, y + 172);
    ctx.restore();
  }

  source(L, a) { // small citation line
    const ctx = this.ctx;
    ctx.save();
    ctx.globalAlpha = a * 0.9;
    ctx.fillStyle = 'rgba(235, 228, 214, 0.85)';
    ctx.font = `italic 500 28px Newsreader, Georgia, serif`;
    ctx.shadowColor = 'rgba(0,0,0,0.9)'; ctx.shadowBlur = 10;
    const lines = wrap(ctx, L.text, L.w ?? 820);
    lines.forEach((l, i) => ctx.fillText(l, L.x ?? SAFE.left, (L.y ?? 1560) + i * 36));
    ctx.restore();
  }

  mapPin(L, a) { // town label at a projected screen position
    const ctx = this.ctx;
    if (!L.screen) return;
    const [sx, sy] = L.screen;
    ctx.save();
    ctx.globalAlpha = a;
    const r = 9 + 5 * (1 - a);
    ctx.fillStyle = '#d8232c';
    ctx.shadowColor = 'rgba(255,60,50,0.9)'; ctx.shadowBlur = 18;
    ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 3; ctx.stroke();
    ctx.font = `700 34px Inter, sans-serif`;
    ctx.textAlign = L.align || 'left';
    const dx = L.align === 'right' ? -22 : 22;
    ctx.lineWidth = 8; ctx.strokeStyle = 'rgba(0,0,0,0.85)'; ctx.lineJoin = 'round';
    ctx.strokeText(L.text, sx + dx, sy + 12);
    ctx.fillStyle = '#f5f0e8';
    ctx.fillText(L.text, sx + dx, sy + 12);
    ctx.restore();
  }

  measure(L, a) { // dimension callout between two projected points
    const ctx = this.ctx;
    if (!L.p0 || !L.p1) return;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.strokeStyle = 'rgba(245, 240, 232, 0.95)'; ctx.lineWidth = 3;
    ctx.shadowColor = 'rgba(0,0,0,0.9)'; ctx.shadowBlur = 8;
    const [x0, y0] = L.p0, [x1, y1] = L.p1;
    const k = easeOut(a);
    const xm = x0 + (x1 - x0) * k, ym = y0 + (y1 - y0) * k;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(xm, ym); ctx.stroke();
    const ang = Math.atan2(y1 - y0, x1 - x0), nx = -Math.sin(ang) * 14, ny = Math.cos(ang) * 14;
    ctx.beginPath(); ctx.moveTo(x0 - nx, y0 - ny); ctx.lineTo(x0 + nx, y0 + ny); ctx.moveTo(xm - nx, ym - ny); ctx.lineTo(xm + nx, ym + ny); ctx.stroke();
    ctx.font = `700 34px Inter, sans-serif`;
    ctx.fillStyle = '#f5f0e8';
    ctx.textAlign = 'center';
    ctx.fillText(L.text, (x0 + x1) / 2 + (L.dx ?? 0), (y0 + y1) / 2 + (L.dy ?? -26));
    ctx.restore();
  }
}

function spaced(s) { return s.toUpperCase().split('').join('\u200A'); }
function wrap(ctx, text, maxW) {
  const words = text.split(' ');
  const lines = [];
  let cur = '';
  for (const w of words) {
    const tryL = cur ? cur + ' ' + w : w;
    if (ctx.measureText(tryL).width > maxW && cur) { lines.push(cur); cur = w; } else cur = tryL;
  }
  if (cur) lines.push(cur);
  return lines;
}
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
