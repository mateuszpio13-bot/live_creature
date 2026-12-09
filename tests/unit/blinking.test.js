// Testy oczu i mrugania (E4-05): wybór narysowanych oczu (para przy głowie, rola „eye”, cyklop),
// odrzucanie pyłu po gumce, dorysowanie oczu, mruganie z wstrzykniętym źródłem losowości
// i jazda oczu za szkieletem. Opis postaci i szkielet są prawdziwe (parser + rig).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDrawing } from '../../src/creature/creature-parser.js';
import { createRig } from '../../src/creature/rig.js';
import { createEyes } from '../../src/creature/animation/blinking.js';
import { CREATURE_CONFIG } from '../../src/creature/creature-config.js';

function segment(x0, y0, x1, y1, n = 13) {
  const points = [];
  for (let i = 0; i < n; i += 1) {
    const f = i / (n - 1);
    points.push(x0 + (x1 - x0) * f, y0 + (y1 - y0) * f);
  }
  return points;
}

/** Pionowe ciało (głowa u góry) plus podane kreski. */
function bodyWith(...strokes) {
  return parseDrawing({
    version: 1,
    width: 1000,
    height: 1000,
    strokes: [
      { id: 1, points: segment(500, 200, 500, 800, 25), lineWidth: 12 },
      ...strokes.map((stroke, i) => ({ id: i + 2, lineWidth: 10, ...stroke })),
    ],
  });
}

function eyesFor(description, options) {
  const rig = createRig(description);
  return { rig, eyes: createEyes(description, rig, CREATURE_CONFIG, options) };
}

test('dwie kropki przy głowie po obu stronach osi to prawdziwe oczy', () => {
  const description = bodyWith({ points: [470, 300] }, { points: [530, 300] });
  const { eyes } = eyesFor(description);
  assert.deepEqual(eyes.eyes.map((eye) => eye.strokeIndex).sort(), [1, 2]);
  for (const eye of eyes.eyes) {
    assert.equal(eye.openness, 1);
    assert.ok(Math.abs(eye.y - 300) < 1e-6, `oko na wysokości kropki: ${eye.y}`);
    assert.ok(Math.abs(Math.abs(eye.x - 500) - 30) < 1e-6, `oko w miejscu kropki: ${eye.x}`);
  }
});

test('rysunek bez oczu dostaje dwa dorysowane, w skali ciała, przy głowie', () => {
  const description = bodyWith();
  const { eyes } = eyesFor(description);
  const [left, right] = [...eyes.eyes].sort((a, b) => a.x - b.x);
  assert.equal(left.strokeIndex, -1);
  assert.equal(right.strokeIndex, -1);
  const length = description.axis.length;
  assert.ok(Math.abs(right.x - left.x - CREATURE_CONFIG.eyes.spacingFraction * length) < 1e-6, 'rozstaw oczu');
  assert.ok(Math.abs(left.y - (200 + CREATURE_CONFIG.eyes.placement * length)) < 1e-6, `wysokość oczu: ${left.y}`);
  assert.ok(Math.abs(left.radius - CREATURE_CONFIG.eyes.radiusFraction * length) < 1e-9, 'promień oka');
});

test('jedyny mały ślad rysunku przy głowie to celowe pojedyncze oko (cyklop)', () => {
  const description = bodyWith({ points: [480, 280] });
  const { eyes } = eyesFor(description);
  assert.equal(eyes.eyes.length, 1);
  assert.equal(eyes.eyes[0].strokeIndex, 1);
});

test('dwie plamki po jednej stronie osi (pył po gumce) nie są parą — oczy zostają dorysowane', () => {
  const description = bodyWith({ points: [410, 300] }, { points: [420, 310] });
  const { eyes } = eyesFor(description);
  assert.deepEqual(eyes.eyes.map((eye) => eye.strokeIndex), [-1, -1]);
});

test('para o bardzo różnych rozmiarach nie jest oczami', () => {
  const description = bodyWith({ points: [470, 300], lineWidth: 6 }, { points: [530, 300], lineWidth: 36 });
  const { eyes } = eyesFor(description);
  assert.deepEqual(eyes.eyes.map((eye) => eye.strokeIndex), [-1, -1]);
});

test('rola „eye” wygrywa z heurystyką — także dla dużej kreski', () => {
  const description = bodyWith({ points: segment(380, 320, 620, 320, 9), lineWidth: 12, role: 'eye' });
  const { eyes } = eyesFor(description);
  assert.deepEqual(eyes.eyes.map((eye) => eye.strokeIndex), [1]);
});

test('mruganie: losowy odstęp, płynne domknięcie do szparki i powrót; cykl się powtarza', () => {
  const description = bodyWith();
  const { eyes } = eyesFor(description, { random: () => 0 });
  const { minGapS, durationS } = CREATURE_CONFIG.blinking;
  eyes.update(minGapS - 0.05);
  assert.equal(eyes.eyes[0].openness, 1, 'przed mrugnięciem otwarte');
  eyes.update(minGapS); // start mrugnięcia
  eyes.update(minGapS + durationS / 2);
  assert.ok(Math.abs(eyes.eyes[0].openness - CREATURE_CONFIG.eyes.minOpen) < 1e-9, 'w połowie szparka');
  assert.equal(eyes.eyes[0].openness, eyes.eyes[1].openness, 'oba oczy naraz');
  eyes.update(minGapS + durationS + 0.01);
  assert.equal(eyes.eyes[0].openness, 1, 'po mrugnięciu otwarte');
  // Następne mrugnięcie po kolejnym odstępie od końca poprzedniego (start w pierwszym
  // wywołaniu za progiem, domknięcie w następnym).
  const second = minGapS + durationS + 0.01 + minGapS;
  eyes.update(second);
  eyes.update(second + durationS / 2);
  assert.ok(eyes.eyes[0].openness < 1, 'drugie mrugnięcie');
});

test('oczy jadą za szkieletem: przesunięcie węzła głowy przesuwa dorysowane oczy', () => {
  const description = bodyWith();
  const { rig, eyes } = eyesFor(description);
  const before = eyes.eyes.map((eye) => eye.x);
  rig.chain.positions[0] += 80; // węzeł głowy w bok, bez fizyki
  rig.chain.positions[2] += 80; // i następny — oczy leżą na pierwszym odcinku
  eyes.update(0.001);
  for (let i = 0; i < eyes.eyes.length; i += 1) {
    assert.ok(eyes.eyes[i].x > before[i] + 40, `oko ${i} nie pojechało za głową: ${eyes.eyes[i].x}`);
  }
});
