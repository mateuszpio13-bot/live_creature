// Testy śladu ciała (E6-07, body-trail.js): droga środka kręgosłupa od chwili pozy, którą widział gość —
// o tyle silnik przesuwa szturchnięcie z opóźnionego lustra (K-3 wersja 6, poke z seenAt).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBodyTrail } from '../../src/creature/body-trail.js';

// Kręgosłup z trzech węzłów symetrycznie wokół (cx, cy): środek ciała to średnia węzłów.
const spine = (cx, cy) => [cx - 100, cy - 10, cx, cy, cx + 100, cy + 10];

function near(actual, expected, label) {
  const ok = Math.abs(actual.x - expected.x) < 1e-9 && Math.abs(actual.y - expected.y) < 1e-9;
  assert.ok(ok, `${label}: ${JSON.stringify(actual)} zamiast ${JSON.stringify(expected)}`);
}

test('droga środka ciała od widzianej chwili do ostatniej klatki; między klatkami — liniowo', () => {
  const trail = createBodyTrail(16);
  near(trail.shiftSince(100), { x: 0, y: 0 }, 'pusty ślad');
  // Stworek idzie w prawo i w górę: 3 i 1 jednostka na klatkę (60 Hz).
  for (let f = 0; f <= 10; f += 1) trail.record(1000 + f * 16, spine(500 + 3 * f, 300 - f));
  near(trail.shiftSince(1000 + 160), { x: 0, y: 0 }, 'ostatnia klatka');
  near(trail.shiftSince(5000), { x: 0, y: 0 }, 'chwila po ostatniej klatce');
  near(trail.shiftSince(1000 + 4 * 16), { x: 18, y: -6 }, 'klatka 4');
  near(trail.shiftSince(1000 + 4.5 * 16), { x: 16.5, y: -5.5 }, 'między klatkami 4 i 5');
  near(trail.shiftSince(1000), { x: 30, y: -10 }, 'pierwsza klatka');
  near(trail.shiftSince(10), { x: 30, y: -10 }, 'chwila sprzed śladu — od najstarszej klatki');
  near(trail.shiftSince(Number.NaN), { x: 0, y: 0 }, 'czas nieskończony');
});

test('pierścień: najstarsze klatki wypadają, a wyszukiwanie po zawinięciu zostaje poprawne', () => {
  const trail = createBodyTrail(8);
  for (let f = 0; f < 30; f += 1) trail.record(f * 10, spine(f * 2, 0));
  // Zostaje 8 ostatnich klatek: 220…290 ms, środek x 44…58.
  near(trail.shiftSince(0), { x: 14, y: 0 }, 'od najstarszej z zostających (220 ms)');
  near(trail.shiftSince(255), { x: 7, y: 0 }, 'między 250 a 260 ms');
  for (let t = 220; t <= 290; t += 10) near(trail.shiftSince(t), { x: 58 - t / 5, y: 0 }, `klatka ${t} ms`);
});

test('ta sama chwila zastępuje klatkę, cofnięty zegar zaczyna ślad od nowa, wartości nieskończone przepadają', () => {
  const trail = createBodyTrail(8);
  trail.record(100, spine(0, 0));
  trail.record(116, spine(10, 0));
  trail.record(116, spine(20, 0));
  near(trail.shiftSince(100), { x: 20, y: 0 }, 'ta sama chwila — nowsza wartość');
  trail.record(132, [Number.NaN, 0, 1, 1]);
  near(trail.shiftSince(100), { x: 20, y: 0 }, 'NaN w węzłach nie trafia do śladu');
  trail.record(50, spine(0, 0));
  near(trail.shiftSince(10), { x: 0, y: 0 }, 'cofnięty zegar — ślad od nowa');
  trail.record(66, spine(5, 5));
  near(trail.shiftSince(50), { x: 5, y: 5 }, 'nowy ślad');
  assert.throws(() => createBodyTrail(1), TypeError);
});
