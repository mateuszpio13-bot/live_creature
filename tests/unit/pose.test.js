// Testy pozy stworka dla lustra u gościa (E6-06, K-3 wersja 5): zaokrąglenie do wysłania (K-2: mała
// wiadomość kilkanaście razy na sekundę) i sprawdzenie pozy z sieci, zanim trafi do bufora i rysowania.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { capturePose, isPose } from '../../src/creature/pose.js';
import { CREATURE_CONFIG } from '../../src/creature/creature-config.js';

const STATE = Object.freeze({
  time: 1234.56789,
  nodes: Float64Array.of(10.04, 20.06, 30.17, 40.12),
  widths: Float64Array.of(1.00004, 0.98767),
  open: 0.12345,
  lookX: 0.33333,
  lookY: -0.66666,
  frame: Object.freeze({ x: -120.04, y: 0, width: 1240.08, height: 1500 }),
});

test('poza do wysłania: zwykłe tablice liczb zaokrąglone do precyzji, której oko nie odróżni (E6-06)', () => {
  const pose = capturePose(STATE);
  assert.deepEqual(pose, {
    time: 1234.6,
    spine: [10, 20.1, 30.2, 40.1],
    girth: [1, 0.9877],
    open: 0.123,
    look: [0.333, -0.667],
    frame: [-120, 0, 1240.1, 1500],
  });
  assert.ok(Array.isArray(pose.spine) && Array.isArray(pose.girth), 'tablice, nie Float64Array — JSON (K-2)');
  assert.deepEqual(JSON.parse(JSON.stringify(pose)), pose, 'bez strat w JSON');
  assert.ok(isPose(pose, 2), 'poza hosta przechodzi sprawdzenie gościa');
});

test('poza stworka ma kilkaset bajtów: kilkanaście wiadomości na sekundę nie zatka łącza (K-2)', () => {
  const count = CREATURE_CONFIG.parser.spinePoints;
  // Najdłuższe liczby: współrzędne czterocyfrowe z ułamkiem, grubość z czterema miejscami po przecinku.
  const nodes = Float64Array.from({ length: 2 * count }, (_, i) => -1234.5678 - i * 101.37);
  const widths = Float64Array.from({ length: count }, (_, i) => 0.87654321 + i * 0.0123);
  const pose = capturePose({
    time: 123456789.123,
    nodes,
    widths,
    open: 0.4567,
    lookX: -0.7654,
    lookY: 0.6432,
    frame: { x: -1234.56, y: -987.65, width: 3456.78, height: 2345.67 },
  });
  const bytes = JSON.stringify(pose).length;
  assert.ok(bytes < 400, `poza: ${bytes} bajtów`);
});

test('sprawdzenie pozy z sieci: każde pole złej długości, typu albo zakresu odrzuca całą pozę (D-02)', () => {
  const good = capturePose(STATE);
  assert.ok(isPose(good, 2));
  assert.ok(!isPose(good, 3), 'poza innego stworka (inna liczba węzłów)');
  const broken = {
    null: null,
    tekst: 'poza',
    'czas NaN': { ...good, time: NaN },
    'czas jako tekst': { ...good, time: '1234' },
    'węzeł nieskończony': { ...good, spine: [10, Infinity, 30, 40] },
    'węzeł NaN': { ...good, spine: [10, 20, NaN, 40] },
    'dziura w węzłach': { ...good, spine: [10, , 30, 40] }, // eslint-disable-line no-sparse-arrays
    'węzły jako tekst': { ...good, spine: ['10', 20, 30, 40] },
    'za mało węzłów': { ...good, spine: [10, 20] },
    'węzły nie są tablicą': { ...good, spine: { length: 4 } },
    'grubość zerowa': { ...good, girth: [1, 0] },
    'grubość ujemna': { ...good, girth: [-1, 1] },
    'grubość nieskończona': { ...good, girth: [1, Infinity] },
    'otwarcie ujemne': { ...good, open: -0.1 },
    'otwarcie ponad 1': { ...good, open: 1.1 },
    'otwarcie NaN': { ...good, open: NaN },
    'spojrzenie poza kołem': { ...good, look: [1.5, 0] },
    'spojrzenie z jedną liczbą': { ...good, look: [0.5] },
    'kadr bez szerokości': { ...good, frame: [0, 0, 0, 100] },
    'kadr z ujemną wysokością': { ...good, frame: [0, 0, 100, -5] },
    'kadr z NaN': { ...good, frame: [NaN, 0, 100, 100] },
    'kadr z trzema liczbami': { ...good, frame: [0, 0, 100] },
  };
  for (const [name, pose] of Object.entries(broken)) assert.ok(!isPose(pose, 2), name);
});
