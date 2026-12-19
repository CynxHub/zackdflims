// Helpers shared by the scene files: word anchors from the forced alignment, cameras, state presets.
import * as THREE from 'three';
import timing from '../timing.json';

// start time of a word in the narration (k-th occurrence), e.g. at('devil', 1)
export function at(text, k = 0, prop = 's') {
  const ws = timing.words.filter((w) => w.w.toLowerCase().replace(/[^a-z0-9]/g, '') === text.toLowerCase());
  if (!ws[k]) throw new Error('no word ' + text + ' #' + k);
  return ws[k][prop];
}
export const line = (i) => timing.lines[i];
export const speechEnd = timing.speechEnd;

export function cam(fov = 35, near = 0.03, far = 600) {
  return new THREE.PerspectiveCamera(fov, 1080 / 1920, near, far);
}
