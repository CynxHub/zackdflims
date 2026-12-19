// The people in the reconstruction. They are period types, not likenesses of the real family or investigators.
// Each is built offline by tools/build_characters.mjs into assets/characters/<id>.{json,bin}.
export const CAST = {
  janet: {
    name: 'janet', height: 1.45, sex: 'f', age: 11, build: 0.92, skin: [0.86, 0.66, 0.57], tris: 110000,
    hair: { style: 'long', color: [0.25, 0.15, 0.08], brow: [0.2, 0.13, 0.08] },
    eyes: [0.32, 0.22, 0.12],
    outfit: [
      { type: 'top', name: 'jumper', color: [0.56, 0.42, 0.2], fabric: 'knit', thick: 0.011, collar: 'roll', cuff: 0.01 },
      { type: 'trousers', name: 'cords', color: [0.3, 0.2, 0.13], fabric: 'cord', flare: true },
      { type: 'socks', color: [0.8, 0.78, 0.72] },
    ],
  },
  margaret: {
    name: 'margaret', height: 1.55, sex: 'f', age: 13, build: 0.95, skin: [0.85, 0.65, 0.56], tris: 70000,
    hair: { style: 'bob', color: [0.16, 0.1, 0.06] },
    eyes: [0.25, 0.17, 0.1],
    outfit: [
      { type: 'top', name: 'nightie', color: [0.52, 0.58, 0.7], fabric: 'brushed', thick: 0.014, collar: 'roll', fold: 0.0024 },
      { type: 'skirt', name: 'nightie', color: [0.52, 0.58, 0.7], hem: 0.16 * 1.55 },
      { type: 'trousers', name: 'nightie', color: [0.52, 0.58, 0.7], fabric: 'brushed' },
    ],
  },
  peggy: {
    name: 'peggy', height: 1.6, sex: 'f', age: 47, build: 1.1, skin: [0.82, 0.62, 0.53], tris: 80000,
    hair: { style: 'perm', color: [0.2, 0.14, 0.09], brow: [0.18, 0.12, 0.08] },
    eyes: [0.28, 0.2, 0.12],
    outfit: [
      { type: 'top', name: 'cardigan', color: [0.5, 0.42, 0.31], fabric: 'knit', thick: 0.014, collar: 'open', shirtColor: [0.82, 0.78, 0.7], buttons: [0.35, 0.28, 0.2] },
      { type: 'trousers', name: 'slacks', color: [0.17, 0.17, 0.21], fabric: 'woven' },
      { type: 'shoes', name: 'slippers', color: [0.32, 0.13, 0.12], fabric: 'felt', rough: 0.9 },
    ],
  },
  wpc: {
    name: 'wpc', height: 1.66, sex: 'f', age: 26, build: 0.96, skin: [0.84, 0.64, 0.55], tris: 80000,
    hair: { style: 'bun', color: [0.3, 0.19, 0.1] },
    eyes: [0.25, 0.3, 0.35],
    outfit: [
      { type: 'top', name: 'tunic', color: [0.045, 0.05, 0.085], fabric: 'serge', thick: 0.012, collar: 'shirt', shirtColor: [0.88, 0.88, 0.86], tie: [0.02, 0.02, 0.025], buttons: [0.72, 0.72, 0.74], lapels: true, hem: 0.47 * 1.66 },
      { type: 'skirt', color: [0.045, 0.05, 0.085], hem: 0.3 * 1.66 },
      { type: 'tights', color: [0.08, 0.075, 0.08] },
      { type: 'shoes', color: [0.02, 0.02, 0.02], rough: 0.25 },
      { type: 'policeHat' },
    ],
  },
  grosse: {
    name: 'grosse', height: 1.72, sex: 'm', age: 58, build: 1.08, skin: [0.8, 0.6, 0.5], tris: 80000, glasses: true,
    hair: { style: 'balding', color: [0.5, 0.48, 0.45], brow: [0.35, 0.33, 0.3] },
    eyes: [0.3, 0.25, 0.18],
    outfit: [
      { type: 'top', name: 'jacket', color: [0.33, 0.27, 0.2], fabric: 'tweed', thick: 0.016, collar: 'shirt', shirtColor: [0.82, 0.82, 0.78], tie: [0.32, 0.1, 0.08], lapels: true, hem: 0.47 * 1.72 },
      { type: 'trousers', name: 'flannel', color: [0.27, 0.26, 0.25], fabric: 'woven' },
      { type: 'shoes', color: [0.15, 0.08, 0.04], rough: 0.35 },
    ],
  },
  playfair: {
    name: 'playfair', height: 1.8, sex: 'm', age: 42, build: 0.98, skin: [0.8, 0.6, 0.5], tris: 80000,
    hair: { style: 'swept', color: [0.11, 0.08, 0.06] },
    eyes: [0.2, 0.15, 0.1],
    outfit: [
      { type: 'top', name: 'polo', color: [0.17, 0.2, 0.17], fabric: 'knit', thick: 0.012, collar: 'roll' },
      { type: 'trousers', name: 'cords', color: [0.42, 0.33, 0.22], fabric: 'cord' },
      { type: 'shoes', color: [0.2, 0.11, 0.05], rough: 0.4 },
    ],
  },
  oldman: {
    name: 'oldman', height: 1.7, sex: 'm', age: 76, build: 0.92, skin: [0.78, 0.6, 0.52], tris: 60000,
    hair: { style: 'thin', color: [0.78, 0.77, 0.74], brow: [0.6, 0.58, 0.55] },
    eyes: [0.3, 0.3, 0.3],
    outfit: [
      { type: 'top', name: 'cardigan', color: [0.38, 0.37, 0.35], fabric: 'knit', thick: 0.014, collar: 'shirt', shirtColor: [0.7, 0.7, 0.66], buttons: [0.3, 0.25, 0.2] },
      { type: 'trousers', color: [0.25, 0.24, 0.23], fabric: 'woven' },
      { type: 'shoes', name: 'slippers', color: [0.25, 0.16, 0.1], fabric: 'felt', rough: 0.9 },
    ],
  },
};
