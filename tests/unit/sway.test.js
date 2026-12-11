// Testy falowania spoczynkowego (animation/sway.js; E4-05, E5-03, wydzielone z rig.js w E6-01):
// poziom z pokręteł zachowań skaluje siłę, zero niczego nie pisze, cięższy węzeł dostaje mniej,
// a siła działa w poprzek bieżącego ciała (E6-01) — po obrocie i zgięciu fala zostaje boczna.
// Moduł nie ma stanu. Ruch całego stworka sprawdza rig.test.js.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSway } from '../../src/creature/animation/sway.js';
import { CREATURE_CONFIG } from '../../src/creature/creature-config.js';

// Pionowa oś rysunku: normalna (−dirY, dirX) leży w poziomie.
const AXIS = Object.freeze({ length: 600, dirX: 0, dirY: 1, normX: -1, normY: 0, elongation: 3 });
const EVEN = Object.freeze([1, 1, 1, 1, 1, 1, 1]);
const DT = CREATURE_CONFIG.physics.stepMs / 1000;

/** Proste ciało wzdłuż osi rysunku: węzły co 100 jednostek w dół. */
const STRAIGHT = Object.freeze(EVEN.flatMap((_, i) => [0, 100 * i]));
/** To samo ciało obrócone o 90°: leży w poziomie, głową w lewo. */
const ROTATED = Object.freeze(EVEN.flatMap((_, i) => [100 * i, 0]));

/** Prędkości łańcucha po jednym doliczeniu siły falowania. */
function pushed(level, { masses = EVEN, positions = STRAIGHT, time = 0.37, config = CREATURE_CONFIG, start = 0 } = {}) {
  const chain = {
    count: masses.length,
    positions: Float64Array.from(positions),
    velocities: new Float64Array(2 * masses.length).fill(start),
  };
  createSway(chain, { masses, axis: AXIS, tempo: 1 }, config).apply(DT, time, level);
  return chain.velocities;
}

test('poziom 0 i falowanie wyłączone w konfiguracji nie piszą do prędkości', () => {
  const off = Object.freeze({ ...CREATURE_CONFIG, idle: Object.freeze({ ...CREATURE_CONFIG.idle, swayFraction: 0 }) });
  assert.deepEqual(Array.from(pushed(0, { start: 3 })), new Array(14).fill(3));
  assert.deepEqual(Array.from(pushed(1, { start: 3, config: off })), new Array(14).fill(3));
});

test('poziom skaluje siłę liniowo', () => {
  const full = pushed(1);
  const half = pushed(0.5);
  assert.ok(full.some((value) => Math.abs(value) > 1e-3), 'pełne falowanie w ogóle pcha węzły');
  for (let i = 0; i < full.length; i += 1) {
    assert.ok(Math.abs(half[i] - full[i] / 2) <= 1e-12 * Math.abs(full[i]), `węzeł ${i >> 1}: ${half[i]} wobec ${full[i]}`);
  }
});

test('na prostym ciele siła działa w poprzek osi, a cięższy węzeł dostaje proporcjonalnie mniej (E5-03)', () => {
  const light = pushed(1);
  const heavy = pushed(1, { masses: EVEN.map(() => 2) });
  for (let i = 0; i < EVEN.length; i += 1) {
    assert.equal(light[2 * i + 1], 0, `węzeł ${i}: wzdłuż osi nic`);
    assert.ok(Math.abs(heavy[2 * i] - light[2 * i] / 2) <= 1e-12 * Math.abs(light[2 * i]), `węzeł ${i}`);
  }
});

test('obrócone ciało faluje w poprzek siebie, nie wzdłuż — jak stojące (E6-01)', () => {
  const upright = pushed(1);
  const lying = pushed(1, { positions: ROTATED });
  for (let i = 0; i < EVEN.length; i += 1) {
    // Normalna obróconego ciała to normalna osi obrócona o 90°: (−1, 0) → (0, 1).
    assert.equal(lying[2 * i], 0, `węzeł ${i}: wzdłuż leżącego ciała nic`);
    assert.ok(Math.abs(lying[2 * i + 1] + upright[2 * i]) <= 1e-12 * Math.abs(upright[2 * i]), `węzeł ${i}`);
  }
});

test('na zgiętym ciele siła w każdym węźle jest prostopadła do ciała w tym miejscu (E6-01)', () => {
  // Łuk: kierunek skręca o 20° na węzeł.
  const positions = [0, 0];
  let angle = Math.PI / 2;
  for (let i = 1; i < EVEN.length; i += 1) {
    positions.push(positions[2 * i - 2] + 100 * Math.cos(angle), positions[2 * i - 1] + 100 * Math.sin(angle));
    angle += (20 * Math.PI) / 180;
  }
  const v = pushed(1, { positions });
  for (let i = 0; i < EVEN.length; i += 1) {
    const prev = Math.max(0, i - 1);
    const next = Math.min(EVEN.length - 1, i + 1);
    const tx = positions[2 * next] - positions[2 * prev];
    const ty = positions[2 * next + 1] - positions[2 * prev + 1];
    const along = (v[2 * i] * tx + v[2 * i + 1] * ty) / Math.hypot(tx, ty);
    assert.ok(Math.abs(along) <= 1e-12 * Math.hypot(v[2 * i], v[2 * i + 1]), `węzeł ${i}: składowa wzdłuż ciała ${along}`);
  }
});

test('węzły bez kierunku (w jednym punkcie albo z NaN) falują w poprzek osi rysunku', () => {
  const upright = pushed(1);
  const collapsed = pushed(1, { positions: new Array(14).fill(250) });
  const poisoned = pushed(1, { positions: new Array(14).fill(Number.NaN) });
  assert.deepEqual(Array.from(collapsed), Array.from(upright));
  assert.deepEqual(Array.from(poisoned), Array.from(upright));
});

test('wynik zależy tylko od czasu i kształtu: moduł nie ma stanu, więc kolejność wywołań go nie zmienia', () => {
  const chain = { count: EVEN.length, positions: Float64Array.from(STRAIGHT), velocities: new Float64Array(2 * EVEN.length) };
  const sway = createSway(chain, { masses: EVEN, axis: AXIS, tempo: 1 }, CREATURE_CONFIG);
  for (const time of [5, 0.1, 12.3]) sway.apply(DT, time, 1);
  chain.velocities.fill(0);
  sway.apply(DT, 0.37, 1);
  assert.deepEqual(Array.from(chain.velocities), Array.from(pushed(1)));
});
