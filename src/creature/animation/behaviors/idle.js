// Spoczynek (K-4, E6-01): tryb startowy i powrót po błędzie innego trybu. Stworek stoi w swoim
// miejscu i żyje tłem życia: falowaniem (animation/sway.js) i oddechem (animation/breathing.js)
// pełną siłą; własnych sił ani grubości nie ma. Tło życia liczy rig — inne tryby wyciszają je
// swoimi poziomami, a w spoczynku menedżer oddaje rig-owi pokrętła domyślne, więc stworek
// porusza się dokładnie jak sam rig.

/** @type {import('../behavior-manager.js').Behavior} */
export const IDLE = Object.freeze({
  name: 'idle',
  create() {
    return { sway: 1, breath: 1, girth: null, enter() {}, update() {}, exit() {} };
  },
});
