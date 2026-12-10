// Testy squash & stretch (E5-05): grubość ciała odpowiada na wydłużenie kręgosłupa z zachowaniem
// pola, goni cel sprężyście (opóźnienie i przestrzelenie w granicach), w spoczynku stoi dokładnie
// na 1 i nigdy nie opuszcza widełek. Parametry jawne — test nie zależy od strojenia wartości
// w creature-config.js.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSpringChain } from '../../src/creature/physics/springs.js';
import { createSquashStretch } from '../../src/creature/animation/squash-stretch.js';

const SPRINGS = Object.freeze({ structuralStiffness: 400, anchorStiffness: 40, damping: 6, maxSpeed: 3000 });
const OPTIONS = Object.freeze({ gain: 1.25, stiffness: 300, damping: 12, minScale: 0.7, maxScale: 1.45 });
const DT = 0.008;
// Siedem węzłów w pionie co 100 jednostek — jak kręgosłup stworka.
const REST = Object.freeze([500, 100, 500, 200, 500, 300, 500, 400, 500, 500, 500, 600, 500, 700]);

function setup(options = {}) {
  const chain = createSpringChain({ rest: REST, ...SPRINGS });
  const squash = createSquashStretch(chain, { ...OPTIONS, ...options });
  return { chain, squash };
}

/** Rozciąga cały łańcuch równomiernie wzdłuż osi (y) o podany czynnik — bez kroku fizyki. */
function stretchAll(chain, factor) {
  for (let i = 0; i < chain.count; i += 1) chain.positions[2 * i + 1] = 100 + i * 100 * factor;
}

function run(squash, seconds) {
  for (let i = 0; i < Math.round(seconds / DT); i += 1) squash.update(DT);
}

test('w spoczynku grubość stoi dokładnie na 1 — bez dryfu', () => {
  const { squash } = setup();
  run(squash, 60);
  assert.deepEqual(Array.from(squash.scales), new Array(7).fill(1));
});

test('rozciągnięte ciało chudnie, ściśnięte grubieje — z zachowaniem pola przy gain = 1', () => {
  for (const factor of [1.15, 0.85]) {
    const { chain, squash } = setup({ gain: 1 });
    stretchAll(chain, factor);
    run(squash, 3);
    for (const scale of squash.scales) {
      assert.ok(Math.abs(scale * factor - 1) < 1e-6, `skala ${scale} × wydłużenie ${factor} ≠ 1`);
    }
  }
});

test('gain większy od 1 przerysowuje odpowiedź w obie strony', () => {
  const thin = setup();
  stretchAll(thin.chain, 1.15);
  run(thin.squash, 3);
  assert.ok(thin.squash.scales[3] < 1 / 1.15, `rozciągnięty: ${thin.squash.scales[3]}`);
  const fat = setup();
  stretchAll(fat.chain, 0.85);
  run(fat.squash, 3);
  assert.ok(fat.squash.scales[3] > 1 / 0.85, `ściśnięty: ${fat.squash.scales[3]}`);
});

test('odpowiedź jest lokalna: rozciągnięty ogon nie zmienia grubości głowy', () => {
  const { chain, squash } = setup();
  chain.positions[13] += 15; // ostatni węzeł dalej o 15%: rozciągnięty tylko ostatni segment
  run(squash, 3);
  assert.ok(squash.scales[6] < 0.9, `koniec ogona: ${squash.scales[6]}`);
  assert.ok(squash.scales[5] < 0.97, `sąsiad widzi średnią swoich segmentów: ${squash.scales[5]}`);
  for (let i = 0; i <= 4; i += 1) assert.equal(squash.scales[i], 1);
});

test('grubość goni cel sprężyście: spóźnia się, lekko przestrzeliwuje i uspokaja się', () => {
  const { chain, squash } = setup();
  stretchAll(chain, 1.15);
  const target = Math.pow(1.15, -OPTIONS.gain);
  squash.update(DT);
  // Po pierwszym kroku skala dopiero rusza: opóźnienie, nie skok.
  assert.ok(squash.scales[3] > 0.99, `skok zamiast opóźnienia: ${squash.scales[3]}`);
  let lowest = 1;
  for (let i = 0; i < Math.round(1.5 / DT); i += 1) {
    squash.update(DT);
    lowest = Math.min(lowest, squash.scales[3]);
  }
  const overshoot = (target - lowest) / (1 - target);
  assert.ok(overshoot > 0.05 && overshoot < 0.6, `przestrzelenie ${overshoot} poza oczekiwanym zakresem`);
  assert.ok(Math.abs(squash.scales[3] - target) < 1e-3, `po 1,5 s skala ${squash.scales[3]} ≠ cel ${target}`);
});

test('skala nie opuszcza widełek nawet przy absurdalnym stanie łańcucha', () => {
  const { chain, squash } = setup();
  // Łańcuch ściśnięty do punktu, potem rozrzucony po kartce — moduł sam nie zakłada ograniczeń.
  for (let i = 0; i < chain.count * 2; i += 1) chain.positions[i] = 400;
  run(squash, 2);
  for (const scale of squash.scales) {
    assert.ok(scale >= OPTIONS.minScale && scale <= OPTIONS.maxScale, `skala ${scale} poza widełkami`);
  }
  for (let i = 0; i < chain.count; i += 1) chain.positions[2 * i + 1] = 100 + i * 5000;
  run(squash, 2);
  for (const scale of squash.scales) {
    assert.ok(scale >= OPTIONS.minScale && scale <= OPTIONS.maxScale, `skala ${scale} poza widełkami`);
  }
});

test('wartość nieskończona w łańcuchu nie wchodzi do stanu grubości', () => {
  const { chain, squash } = setup();
  chain.positions[6] = Number.NaN;
  chain.positions[9] = Number.POSITIVE_INFINITY;
  run(squash, 1);
  for (const scale of squash.scales) assert.ok(Number.isFinite(scale), `skala ${scale}`);
});

test('moduł tylko czyta łańcuch: pozycje i prędkości zostają nietknięte', () => {
  const { chain, squash } = setup();
  stretchAll(chain, 1.1);
  chain.velocities[4] = 123;
  const positions = Array.from(chain.positions);
  const velocities = Array.from(chain.velocities);
  run(squash, 1);
  assert.deepEqual(Array.from(chain.positions), positions);
  assert.deepEqual(Array.from(chain.velocities), velocities);
});
