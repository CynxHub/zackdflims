// The final, unexplained footstep and the cut to black (shared by the edit, the shots and the sound mix).
import timing from '../timing.json';
export const DURATION = 40.0;
export const FINAL_STEP = Math.min(DURATION - 0.9, timing.speechEnd + 0.75);
export const CUT_TO_BLACK = FINAL_STEP + 0.42;
