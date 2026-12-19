// Turns the aligned narration (audio/narration.words.json) into everything time-based:
// scene anchors (shots cut on spoken words) and caption groups (2-4 words, each word timed on its own).

const SMALL = new Set(['a', 'an', 'the', 'of', 'in', 'on', 'to', 'and', 'that', 'its', 'from', 'with', 'who', 'had', 'were', 'when']);
const clean = w => w.toLowerCase().replace(/[^a-z0-9'-]/g, '');

export class Timeline {
  constructor(data, { tail = 2.1 } = {}) {
    this.words = data.words.map((w, i) => ({ ...w, i, c: clean(w.w) }));
    this.sentences = data.sentences;
    this.voiceEnd = this.words[this.words.length - 1].e;
    // the film ends a beat after the last word: silence, three knocks, cut to black
    this.duration = Math.max(this.voiceEnd + tail, 38);
    this.groups = makeGroups(this.words);
  }
  /** start time of a word: at('police'), at('janet', 2) (second time it is said), or at('s4') for a sentence */
  at(word, nth = 1) {
    const sent = this.sentences.find(s => s.id === word);
    if (sent) return sent.s;
    let n = 0;
    for (const w of this.words) if (w.c === clean(word) && ++n === nth) return w.s;
    throw new Error(`timeline: no word "${word}" #${nth}`);
  }
  end(word, nth = 1) {
    const sent = this.sentences.find(s => s.id === word);
    if (sent) return sent.e;
    let n = 0;
    for (const w of this.words) if (w.c === clean(word) && ++n === nth) return w.e;
    throw new Error(`timeline: no word "${word}" #${nth}`);
  }
  /** the caption group on screen at t, with the time each word pops in */
  captionAt(t) {
    for (const g of this.groups) if (t >= g.s && t < g.e) return g;
    return null;
  }
}

function makeGroups(words) {
  const groups = [];
  let cur = [];
  const explicit = words.some(w => w.brk);
  const chars = ws => ws.reduce((n, w) => n + w.w.length + 1, 0);
  for (let i = 0; i < words.length; i++) {
    const w = words[i], next = words[i + 1];
    cur.push(w);
    let close;
    if (explicit) close = !!w.brk;
    else {
      // fallback for an edited script: break at punctuation, pauses and sentence ends; 2-4 words; never end on "the"
      const dangling = SMALL.has(w.c) && next && next.sid === w.sid;
      close = !next || next.sid !== w.sid || /[.,;:!?]$/.test(w.w) || next.s - w.e > 0.3 ||
        cur.length >= 4 || (cur.length >= 2 && chars(cur) >= 16 && !dangling);
    }
    if (close) { groups.push(cur); cur = []; }
  }
  if (cur.length) groups.push(cur);
  return groups.map((ws, i) => {
    const nx = groups[i + 1];
    const last = ws[ws.length - 1];
    // a group stays up until the next one starts, but clears during long pauses
    const e = nx ? Math.min(nx[0].s, last.e + 0.55) : last.e + 0.6;
    return { words: ws, s: ws[0].s, e, text: ws.map(w => w.w).join(' ') };
  });
}
