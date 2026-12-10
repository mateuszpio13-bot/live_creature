// Testy oddychania (E5-06): rysunek jest stanem po wydechu (oddech tylko dodaje grubości), profil
// idzie za masami węzłów, wdech jest krótszy od wydechu, tempo zgadza się z konfiguracją i mnożnikiem
// wielkości, kolejne oddechy nie są identyczne, a mimo to przebieg jest gładki i deterministyczny.
// Parametry jawne — test nie zależy od strojenia wartości w creature-config.js.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBreathing } from '../../src/creature/animation/breathing.js';

const OPTIONS = Object.freeze({
  rateHz: 0.3,
  depth: 0.035,
  inhaleFraction: 0.4,
  rateVariation: 0.12,
  depthVariation: 0.2,
  rateDriftRatio: 0.23,
  depthDriftRatio: 0.37,
});
// Bez nieregularności: do testów kształtu i tempa pojedynczego oddechu.
const STEADY = Object.freeze({ ...OPTIONS, rateVariation: 0, depthVariation: 0 });
// Masy jak u stworka z ciężkim tułowiem przy głowie i cienkim ogonem; najcięższy jest węzeł 2.
const MASSES = Object.freeze([0.6, 1.2, 3, 2, 1, 0.5, 0.35]);
const HEAVIEST = 2;
const DT = 0.008;

function setup(options = OPTIONS, tempo = 1) {
  return createBreathing({ masses: MASSES, tempo }, options);
}

/** Szczyty kolejnych oddechów najcięższego węzła: czas i wysokość każdego. */
function breathPeaks(breathing, seconds) {
  const peaks = [];
  let previous = 1;
  let rising = false;
  for (let step = 1; step <= Math.round(seconds / DT); step += 1) {
    breathing.update(DT);
    const now = breathing.scales[HEAVIEST];
    if (rising && now < previous) peaks.push({ time: (step - 1) * DT, height: previous - 1 });
    rising = now > previous;
    previous = now;
  }
  return peaks;
}

test('w chwili ożywienia skala to dokładnie 1 — pierwsza klatka jest rysunkiem', () => {
  const breathing = setup();
  assert.deepEqual(Array.from(breathing.scales), new Array(MASSES.length).fill(1));
});

test('oddech tylko dodaje grubości i mieści się w głębokości z konfiguracji', () => {
  const breathing = setup();
  const ceiling = 1 + OPTIONS.depth * (1 + OPTIONS.depthVariation) + 1e-12;
  let deepest = 1;
  for (let step = 0; step < Math.round(120 / DT); step += 1) {
    breathing.update(DT);
    for (const scale of breathing.scales) {
      assert.ok(scale >= 1 && scale <= ceiling, `skala ${scale} poza zakresem 1…${ceiling}`);
      if (scale > deepest) deepest = scale;
    }
  }
  assert.ok(deepest > 1 + OPTIONS.depth * 0.9, `oddech za płytki, by go widzieć: ${deepest}`);
});

test('najgłębiej oddycha najcięższy węzeł, lżejsze proporcjonalnie słabiej', () => {
  const breathing = setup(STEADY);
  const deepest = new Array(MASSES.length).fill(1);
  for (let step = 0; step < Math.round(10 / DT); step += 1) {
    breathing.update(DT);
    for (let i = 0; i < MASSES.length; i += 1) deepest[i] = Math.max(deepest[i], breathing.scales[i]);
  }
  for (let i = 0; i < MASSES.length; i += 1) {
    const expected = (OPTIONS.depth * MASSES[i]) / MASSES[HEAVIEST];
    assert.ok(Math.abs(deepest[i] - 1 - expected) < OPTIONS.depth * 1e-3, `węzeł ${i}: ${deepest[i] - 1}, oczekiwano ${expected}`);
  }
});

test('wdech jest krótszy niż wydech', () => {
  const breathing = setup(STEADY);
  let rising = 0;
  let falling = 0;
  let previous = 1;
  const period = 1 / OPTIONS.rateHz;
  for (let step = 0; step < Math.round((10 * period) / DT); step += 1) {
    breathing.update(DT);
    const now = breathing.scales[HEAVIEST];
    if (now > previous) rising += 1;
    else if (now < previous) falling += 1;
    previous = now;
  }
  const share = rising / (rising + falling);
  assert.ok(Math.abs(share - OPTIONS.inhaleFraction) < 0.01, `udział wdechu ${share}, oczekiwano ${OPTIONS.inhaleFraction}`);
});

test('tempo: liczba oddechów zgadza się z częstotliwością i mnożnikiem wielkości stworka', () => {
  assert.equal(breathPeaks(setup(STEADY, 1), 60).length, 18); // 0,3 Hz × 60 s
  const quick = breathPeaks(setup(STEADY, 1.6), 60).length; // mały stworek: 0,48 Hz × 60 s = 28,8
  assert.ok(quick === 28 || quick === 29, `mały stworek: ${quick} oddechów`);
  const slow = breathPeaks(setup(STEADY, 0.6), 60).length; // duży stworek: 0,18 Hz × 60 s = 10,8
  assert.ok(slow === 10 || slow === 11, `duży stworek: ${slow} oddechów`);
});

test('kolejne oddechy nie są identyczne jak metronom', () => {
  const peaks = breathPeaks(setup(), 120);
  assert.ok(peaks.length >= 30, `oddechów: ${peaks.length}`);
  const heights = peaks.map((peak) => peak.height);
  const periods = peaks.slice(1).map((peak, i) => peak.time - peaks[i].time);
  const spread = (values) => (Math.max(...values) - Math.min(...values)) / (values.reduce((a, b) => a + b, 0) / values.length);
  assert.ok(spread(heights) > 0.1, `głębokość kolejnych oddechów prawie stała: rozrzut ${spread(heights)}`);
  assert.ok(spread(periods) > 0.05, `długość kolejnych oddechów prawie stała: rozrzut ${spread(periods)}`);
});

test('przebieg jest deterministyczny: dwa egzemplarze oddychają identycznie', () => {
  const first = setup();
  const second = setup();
  for (let step = 0; step < Math.round(90 / DT); step += 1) {
    first.update(DT);
    second.update(DT);
  }
  assert.deepEqual(Array.from(first.scales), Array.from(second.scales));
});

test('bez szarpnięć: skala zmienia się gładko także na granicy oddechów', () => {
  const breathing = setup();
  // Największe nachylenie połówki cosinusa to (π/2)/inhaleFraction na jednostkę fazy.
  const phaseStep = OPTIONS.rateHz * (1 + OPTIONS.rateVariation) * DT;
  const limit = OPTIONS.depth * (1 + OPTIONS.depthVariation) * ((Math.PI / 2) / OPTIONS.inhaleFraction) * phaseStep * 1.2;
  let previous = 1;
  for (let step = 0; step < Math.round(120 / DT); step += 1) {
    breathing.update(DT);
    const now = breathing.scales[HEAVIEST];
    assert.ok(Math.abs(now - previous) <= limit, `krok ${step}: skok o ${Math.abs(now - previous)} ponad ${limit}`);
    previous = now;
  }
});

test('głębokość zero wyłącza oddychanie co do bitu', () => {
  const breathing = setup({ ...OPTIONS, depth: 0 });
  for (let step = 0; step < Math.round(60 / DT); step += 1) breathing.update(DT);
  assert.deepEqual(Array.from(breathing.scales), new Array(MASSES.length).fill(1));
});
