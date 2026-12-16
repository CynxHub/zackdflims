// The edit. Shot boundaries are tied to words in the narration (from timeline.js), so a new voice take
// re-times the whole film automatically.
import { buildDescent } from './scenes/descent.js';
import { buildHydrophone } from './scenes/hydrophone.js';
import { buildGlobe } from './scenes/globe.js';
import { buildWhale } from './scenes/whale.js';
import { buildUnknown } from './scenes/unknown.js';
import { buildIceberg, buildIceWide } from './scenes/iceberg.js';
import { buildAbyss } from './scenes/abyss.js';

const norm = w => w.toLowerCase().replace(/[^a-z0-9]/g, '');

export function makeShots(TL) {
  const L = TL.LINES;
  // first word matching `text` in line `li`
  const word = (li, text) => {
    const w = TL.WORDS.find(w => w.line === li && norm(w.w) === norm(text));
    if (!w) throw new Error(`word "${text}" not found in line ${li}`);
    return w;
  };
  const cuts = {
    hydro: L[1].s - 0.35,
    globe: word(1, 'more').s - 0.12,
    whale: L[2].s - 0.3,
    unknown: word(2, 'imagine').s - 0.15,
    ice: L[3].s - 0.3,
    icewide: word(3, 'massive').s - 0.1,
    abyss: TL.BLOOP.s - 0.25,
  };
  const S = [
    { name: 'descent', start: 0, end: cuts.hydro, build: buildDescent },
    { name: 'hydrophone', start: cuts.hydro, end: cuts.globe, build: buildHydrophone, transIn: { type: 'fade', dur: 0.45 } },
    { name: 'globe', start: cuts.globe, end: cuts.whale, build: buildGlobe, transIn: { type: 'zoom', dur: 0.5 } },
    { name: 'whale', start: cuts.whale, end: cuts.unknown, build: buildWhale, transIn: { type: 'zoom', dur: 0.45 } },
    { name: 'unknown', start: cuts.unknown, end: cuts.ice, build: buildUnknown, transIn: { type: 'fade', dur: 0.6 } },
    { name: 'iceberg', start: cuts.ice, end: cuts.icewide, build: buildIceberg, transIn: { type: 'whip', dur: 0.4, dir: [0, 1] } },
    { name: 'icewide', start: cuts.icewide, end: cuts.abyss, build: buildIceWide },
    { name: 'abyss', start: cuts.abyss, end: TL.DURATION, build: buildAbyss },
  ];
  return S;
}
