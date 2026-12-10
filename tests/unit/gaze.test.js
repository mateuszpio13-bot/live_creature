// Testy wzroku (E5-07): spojrzenie zaczyna na wprost, dogania cel szybko, ale gładko, zostaje
// w kole jednostkowym, patrzy na wskazany punkt, za ruchem głowy i zerka samo w spoczynku —
// w tej kolejności ważności. Parametry jawne, losowość ze skryptu: test nie zależy od strojenia
// wartości w creature-config.js.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGaze } from '../../src/creature/animation/gaze.js';

const OPTIONS = Object.freeze({
  responseS: 0.07,
  glanceMinGapS: 1.5,
  glanceMaxGapS: 5,
  glanceMinReach: 0.45,
  glanceMinHoldS: 0.4,
  glanceMaxHoldS: 1.4,
  followMinSpeedAxes: 0.2,
  followFullSpeedAxes: 1.2,
  targetReachAxes: 0.5,
});
const DT = 1 / 60;

/** Źródło „losowości” ze skryptu: kolejne wywołania oddają kolejne wartości, ostatnia się powtarza. */
function scripted(...values) {
  let next = 0;
  return () => values[Math.min(next++, values.length - 1)];
}

// Kolejność losowań w gaze.js: przerwa do pierwszego zerknięcia; na jego początku kąt, zasięg
// i czas trzymania; na końcu przerwa do następnego. Same jedynki: pierwsze zerknięcie po 5 s.
const QUIET = () => scripted(1);

function run(gaze, seconds, { motion = [0, 0], target = null, dt = DT } = {}) {
  for (let i = 0; i < Math.round(seconds / dt); i += 1) {
    gaze.update(dt, motion[0], motion[1], target !== null, target ? target[0] : 0, target ? target[1] : 0);
  }
}

test('na początku wzrok jest na wprost', () => {
  const gaze = createGaze(OPTIONS, { random: QUIET() });
  assert.equal(gaze.x, 0);
  assert.equal(gaze.y, 0);
});

test('wskazany punkt: wzrok dogania go szybko, ale nie skokiem, i nie przekracza pełnego wychylenia', () => {
  const gaze = createGaze(OPTIONS, { random: QUIET() });
  const far = [2, 0]; // dwie długości osi w prawo od oczu
  gaze.update(DT, 0, 0, true, far[0], far[1]);
  assert.ok(gaze.x > 0.1 && gaze.x < 0.5, `po jednej klatce wzrok dopiero rusza: ${gaze.x}`);
  let widest = 0;
  for (let i = 0; i < 30; i += 1) {
    gaze.update(DT, 0, 0, true, far[0], far[1]);
    widest = Math.max(widest, Math.hypot(gaze.x, gaze.y));
  }
  assert.ok(gaze.x > 0.99, `po pół sekundy wzrok na celu: ${gaze.x}`);
  assert.ok(Math.abs(gaze.y) < 1e-12, 'bez odchylenia w bok');
  assert.ok(widest <= 1 + 1e-12, `wychylenie ponad pełne: ${widest}`);
});

test('bliski punkt daje wychylenie proporcjonalne do odległości', () => {
  const gaze = createGaze(OPTIONS, { random: QUIET() });
  run(gaze, 1, { target: [0, -OPTIONS.targetReachAxes / 2] }); // w połowie zasięgu, w górę
  assert.ok(Math.abs(gaze.y + 0.5) < 1e-4, `połowa wychylenia w górę: ${gaze.y}`);
  assert.ok(Math.abs(gaze.x) < 1e-12);
});

test('ruch głowy: poniżej progu bez reakcji, powyżej wzrok zwraca się w stronę ruchu', () => {
  const slow = createGaze(OPTIONS, { random: QUIET() });
  run(slow, 1, { motion: [OPTIONS.followMinSpeedAxes / 2, 0] });
  assert.equal(Math.hypot(slow.x, slow.y), 0, 'wolny ruch (jak falowanie) nie rusza wzroku');

  const fast = createGaze(OPTIONS, { random: QUIET() });
  run(fast, 1, { motion: [0, 2 * OPTIONS.followFullSpeedAxes] });
  assert.ok(fast.y > 0.99 && Math.abs(fast.x) < 1e-12, `szybki ruch w dół: (${fast.x}, ${fast.y})`);

  const medium = createGaze(OPTIONS, { random: QUIET() });
  const halfway = (OPTIONS.followMinSpeedAxes + OPTIONS.followFullSpeedAxes) / 2;
  run(medium, 1, { motion: [-halfway, 0] });
  assert.ok(Math.abs(medium.x + 0.5) < 1e-4, `w połowie między progami — połowa wychylenia: ${medium.x}`);
});

test('zerknięcie: po przerwie wzrok ucieka w wylosowaną stronę, trzyma i wraca na wprost', () => {
  // Przerwa minimalna (1,5 s), kąt ćwierć obrotu (w dół), pełny zasięg, trzymanie minimalne (0,4 s), potem długa przerwa.
  const gaze = createGaze(OPTIONS, { random: scripted(0, 0.25, 1, 0, 1) });
  run(gaze, 1.4);
  assert.equal(Math.hypot(gaze.x, gaze.y), 0, 'przed zerknięciem wzrok na wprost');
  run(gaze, 0.4); // do 1,8 s: zerknięcie trwa od 1,5 s
  assert.ok(gaze.y > 0.95 && Math.abs(gaze.x) < 1e-9, `w trakcie zerknięcia: (${gaze.x}, ${gaze.y})`);
  run(gaze, 0.7); // do 2,5 s: zerknięcie skończyło się w 1,9 s
  assert.ok(Math.hypot(gaze.x, gaze.y) < 0.01, `po zerknięciu wzrok wraca na wprost: (${gaze.x}, ${gaze.y})`);
  run(gaze, 3); // do 5,5 s: następne zerknięcie dopiero w 6,9 s
  assert.ok(Math.hypot(gaze.x, gaze.y) < 1e-6, 'do następnego zerknięcia spokój');
});

test('wskazany punkt przesłania zerknięcie, a po zwolnieniu wzrok wraca do własnego rytmu', () => {
  const gaze = createGaze(OPTIONS, { random: scripted(0, 0.25, 1, 0, 1) });
  run(gaze, 1.8, { target: [-3, 0] }); // zerknięcie w dół trwa od 1,5 s, ale punkt jest ważniejszy
  assert.ok(gaze.x < -0.99 && Math.abs(gaze.y) < 1e-9, `wzrok na punkcie: (${gaze.x}, ${gaze.y})`);
  run(gaze, 0.7); // punkt zwolniony; zerknięcie skończyło się w 1,9 s
  assert.ok(Math.hypot(gaze.x, gaze.y) < 0.01, `po zwolnieniu wzrok na wprost: (${gaze.x}, ${gaze.y})`);
});

test('niezależność od klatek: ta sama droga wzroku przy 30 i 120 klatkach na sekundę', () => {
  const coarse = createGaze(OPTIONS, { random: QUIET() });
  const fine = createGaze(OPTIONS, { random: QUIET() });
  run(coarse, 0.2, { target: [1, 1], dt: 1 / 30 });
  run(fine, 0.2, { target: [1, 1], dt: 1 / 120 });
  assert.ok(Math.abs(coarse.x - fine.x) < 1e-9 && Math.abs(coarse.y - fine.y) < 1e-9, `(${coarse.x}, ${coarse.y}) vs (${fine.x}, ${fine.y})`);
});

test('wzrok nigdy nie wychodzi poza pełne wychylenie — także przy dowolnych wejściach', () => {
  let seed = 12345;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const gaze = createGaze(OPTIONS, { random });
  for (let i = 0; i < 6000; i += 1) {
    const hasTarget = random() < 0.3;
    gaze.update(DT * (0.2 + random() * 3), (random() - 0.5) * 8, (random() - 0.5) * 8, hasTarget, (random() - 0.5) * 6, (random() - 0.5) * 6);
    assert.ok(Math.hypot(gaze.x, gaze.y) <= 1 + 1e-9, `krok ${i}: wychylenie ${Math.hypot(gaze.x, gaze.y)}`);
  }
});

test('cel albo ruch z wartością nieskończoną nie wchodzi do stanu wzroku (audyt E5)', () => {
  const gaze = createGaze(OPTIONS, { random: QUIET() });
  gaze.update(DT, 0, 0, true, Number.NaN, 0);
  gaze.update(DT, 0, 0, true, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY);
  gaze.update(DT, Number.NaN, 5, false, 0, 0);
  assert.equal(gaze.x, 0);
  assert.equal(gaze.y, 0);
  run(gaze, 0.5, { target: [2, 0] });
  assert.ok(gaze.x > 0.99, `po błędnych wejściach wzrok działa dalej: ${gaze.x}`);
});
