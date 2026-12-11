// Testy tempa życia (E5-03, wspólny wzór od E6-02): stworek o osi odniesienia ma tempo 1, mniejszy —
// szybsze, większy — wolniejsze, zawsze w widełkach z grupy idle.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lifeTempo } from '../../src/creature/animation/tempo.js';
import { CREATURE_CONFIG } from '../../src/creature/creature-config.js';

const { idle } = CREATURE_CONFIG;

test('tempo życia: 1 przy osi odniesienia, √ stosunku osi poza nią, widełki na skrajach (E6-02)', () => {
  assert.equal(lifeTempo(idle.referenceAxisLength, idle), 1);
  assert.ok(Math.abs(lifeTempo(idle.referenceAxisLength / 1.21, idle) - 1.1) < 1e-12);
  assert.ok(Math.abs(lifeTempo(idle.referenceAxisLength * 1.44, idle) - 1 / 1.2) < 1e-12);
  // Maleńki i olbrzymi stworek — granice widełek.
  assert.equal(lifeTempo(1, idle), idle.frequencyScaleMax);
  assert.equal(lifeTempo(1e6, idle), idle.frequencyScaleMin);
});

test('tempo życia maleje z wielkością stworka (E6-02)', () => {
  let previous = Infinity;
  for (let axis = 20; axis <= 4000; axis *= 1.3) {
    const tempo = lifeTempo(axis, idle);
    assert.ok(tempo <= previous, `oś ${axis.toFixed(0)}: ${tempo} > ${previous}`);
    previous = tempo;
  }
});
