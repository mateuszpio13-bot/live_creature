// Testy łańcucha sprężyn (E4-03, §4.4): spoczynek bez drgań, gaśnięcie zaburzeń, energia
// nie rośnie, determinizm i limit prędkości. Parametry jawne — test nie zależy od strojenia
// wartości w creature-config.js.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSpringChain } from '../../src/creature/physics/springs.js';

const OPTIONS = Object.freeze({
  structuralStiffness: 400,
  anchorStiffness: 40,
  damping: 6,
  maxSpeed: 3000,
});
const DT = 0.008;

/** Prosty pionowy łańcuch czterech węzłów co 100 jednostek. */
function chainOf(options = {}) {
  return createSpringChain({ rest: [500, 200, 500, 300, 500, 400, 500, 500], ...OPTIONS, ...options });
}

/** Energia całkowita: kinetyczna + kotwic + sprężyn strukturalnych. */
function energyOf(chain, { structuralStiffness, anchorStiffness }) {
  let energy = 0;
  for (let i = 0; i < chain.count; i += 1) {
    energy += 0.5 * (chain.velocities[2 * i] ** 2 + chain.velocities[2 * i + 1] ** 2);
    const dx = chain.positions[2 * i] - chain.restPose[2 * i];
    const dy = chain.positions[2 * i + 1] - chain.restPose[2 * i + 1];
    energy += 0.5 * anchorStiffness * (dx * dx + dy * dy);
  }
  for (let i = 0; i < chain.count - 1; i += 1) {
    const length = Math.hypot(
      chain.positions[2 * i + 2] - chain.positions[2 * i],
      chain.positions[2 * i + 3] - chain.positions[2 * i + 1],
    );
    const restLength = Math.hypot(
      chain.restPose[2 * i + 2] - chain.restPose[2 * i],
      chain.restPose[2 * i + 3] - chain.restPose[2 * i + 1],
    );
    energy += 0.5 * structuralStiffness * (length - restLength) ** 2;
  }
  return energy;
}

function run(chain, seconds) {
  for (let i = 0; i < Math.round(seconds / DT); i += 1) chain.step(DT);
}

test('w spoczynku nic nie drga: pozycje zostają dokładnie pozą spoczynkową', () => {
  const chain = chainOf();
  run(chain, 8);
  assert.deepEqual(Array.from(chain.positions), Array.from(chain.restPose));
  assert.deepEqual(Array.from(chain.velocities), new Array(chain.count * 2).fill(0));
});

test('zaburzenie gaśnie, a energia maleje między próbkami', () => {
  const chain = chainOf();
  chain.positions[2] += 50; // wychylenie drugiego węzła w bok
  const start = energyOf(chain, OPTIONS);
  run(chain, 0.5);
  const early = energyOf(chain, OPTIONS);
  run(chain, 1);
  const middle = energyOf(chain, OPTIONS);
  run(chain, 1.5);
  const late = energyOf(chain, OPTIONS);
  assert.ok(start > early && early > middle && middle > late, `energia: ${start} → ${early} → ${middle} → ${late}`);
  run(chain, 2);
  for (let i = 0; i < chain.count * 2; i += 1) {
    assert.ok(Math.abs(chain.positions[i] - chain.restPose[i]) < 0.5, `węzeł nie wrócił: ${i}`);
  }
});

test('bez tłumienia energia nie rośnie ponad błąd całkowania', () => {
  const options = { ...OPTIONS, damping: 0 };
  const chain = chainOf({ damping: 0 });
  chain.positions[2] += 40;
  const start = energyOf(chain, options);
  let peak = start;
  for (let i = 0; i < Math.round(10 / DT); i += 1) {
    chain.step(DT);
    const now = energyOf(chain, options);
    if (now > peak) peak = now;
    assert.ok(Number.isFinite(now), 'energia nie jest liczbą');
  }
  assert.ok(peak <= start * 1.1, `energia urosła: ${start} → ${peak}`);
});

test('ten sam przebieg daje identyczne liczby — fizyka jest deterministyczna', () => {
  const first = chainOf();
  const second = chainOf();
  for (const chain of [first, second]) {
    chain.positions[0] += 25;
    chain.velocities[5] = 80;
  }
  run(first, 4);
  run(second, 4);
  assert.deepEqual(Array.from(first.positions), Array.from(second.positions));
  assert.deepEqual(Array.from(first.velocities), Array.from(second.velocities));
});

test('limit prędkości: wystrzelony węzeł nie przekracza maxSpeed', () => {
  const chain = chainOf();
  chain.velocities[0] = 1e6;
  chain.velocities[1] = -1e6;
  chain.step(DT);
  for (let i = 0; i < chain.count; i += 1) {
    const speed = Math.hypot(chain.velocities[2 * i], chain.velocities[2 * i + 1]);
    assert.ok(speed <= OPTIONS.maxSpeed + 1e-9, `prędkość ${speed} ponad limit`);
  }
  // Po ograniczeniu prędkości układ dalej wraca do spoczynku.
  run(chain, 6);
  for (let i = 0; i < chain.count * 2; i += 1) {
    assert.ok(Math.abs(chain.positions[i] - chain.restPose[i]) < 1, `węzeł nie wrócił: ${i}`);
  }
});

test('masy węzłów: lekki wraca do kotwicy szybko, ciężki sunie dłużej — oba docierają (E5-03)', () => {
  // Same kotwice (bez sprężyn strukturalnych): dwa węzły wychylone identycznie, różne masy.
  const chain = createSpringChain({
    rest: [0, 0, 0, 100],
    ...OPTIONS,
    structuralStiffness: 0,
    masses: [4, 0.25],
  });
  chain.positions[0] += 50;
  chain.positions[2] += 50;
  run(chain, 0.6);
  const heavy = Math.abs(chain.positions[0]);
  const light = Math.abs(chain.positions[2]);
  assert.ok(light < heavy / 3, `lekki ${light} powinien być znacznie bliżej spoczynku niż ciężki ${heavy}`);
  run(chain, 10);
  assert.ok(Math.abs(chain.positions[0]) < 1, `ciężki nie wrócił: ${chain.positions[0]}`);
  assert.ok(Math.abs(chain.positions[2]) < 1, `lekki nie wrócił: ${chain.positions[2]}`);
});

test('węzły w jednym punkcie nie psują kroku (kierunek odcinka nieokreślony)', () => {
  const chain = createSpringChain({ rest: [500, 500, 500, 500, 500, 600], ...OPTIONS });
  chain.positions[0] += 10;
  run(chain, 2);
  for (const value of chain.positions) assert.ok(Number.isFinite(value), `pozycja ${value}`);
});
