// Testy wejścia kontraktu K-3 (czysta logika — bez DOM, D-16). Cykl życia stworka na prawdziwej
// stronie sprawdza scenariusz przeglądarkowy tests/browser/sandbox.json (browser-check).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCreature } from '../../src/creature/creature.js';
import { CREATURE_CONFIG } from '../../src/creature/creature-config.js';

const SNAPSHOT = Object.freeze({
  version: 1,
  width: 1000,
  height: 1500,
  strokes: [{ id: 1, points: [100, 100, 200, 200], lineWidth: 9.5 }],
});

test('rysunek bez kresek to błąd programisty (K-3): OŻYW ma sprawdzić przed wywołaniem', () => {
  const container = {};
  assert.throws(() => createCreature(undefined, { container }), TypeError);
  assert.throws(() => createCreature({}, { container }), TypeError);
  assert.throws(() => createCreature({ version: 1, width: 1000, height: 1000, strokes: [] }, { container }), TypeError);
});

test('brak kontenera sceny to błąd programisty (K-3)', () => {
  assert.throws(() => createCreature(SNAPSHOT, {}), TypeError);
  assert.throws(() => createCreature(SNAPSHOT), TypeError);
});

test('parametry stworka są zamrożone, pogrupowane i mają zapasowy atrament (§4.5, K-3)', () => {
  assert.ok(Object.isFrozen(CREATURE_CONFIG));
  assert.ok(Object.isFrozen(CREATURE_CONFIG.scene));
  assert.match(CREATURE_CONFIG.scene.fallbackInk, /^#[0-9a-f]{6}$/);
});
