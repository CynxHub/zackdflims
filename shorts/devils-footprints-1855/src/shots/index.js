// The edit. Shot boundaries are anchored to words in the narration (src/timing.json),
// so the picture is cut to the voice rather than to guessed times.
import timing from '../timing.json';
export { at, line, cam } from './common.js';
import { buildVillage } from '../worlds/village.js';
import { buildInterior } from '../worlds/interior.js';
import { buildField } from '../worlds/field.js';
import { buildMap } from '../worlds/map.js';
import { scene1 } from './scene1.js';
import { scene2 } from './scene2.js';
import { scene3 } from './scene3.js';
import { scene4 } from './scene4.js';
import { scene5 } from './scene5.js';

export const DURATION = 40.0;

export const WORLDS = { village: buildVillage, field: buildField, interior: buildInterior, map: buildMap };

export { FINAL_STEP, CUT_TO_BLACK } from './timing-marks.js';

export const SHOTS = [...scene1(), ...scene2(), ...scene3(), ...scene4(), ...scene5()];
// make shots contiguous: each ends where the next begins
for (let i = 0; i < SHOTS.length - 1; i++) SHOTS[i].end = SHOTS[i + 1].start;
SHOTS[SHOTS.length - 1].end = DURATION;

