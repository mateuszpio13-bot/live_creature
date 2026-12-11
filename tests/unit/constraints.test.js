// Testy ograniczeń łańcucha (E5-04): twarde pasmo długości segmentów i stożek zgięcia także po
// skrajnym zaburzeniu, podział poprawek według mas, korekta prędkości bez odbicia (energia nie
// rośnie), bezpiecznik wartości nieskończonych, brak ingerencji wewnątrz limitów i powrót do
// spoczynku z dowolnego stanu. Parametry jawne — test nie zależy od strojenia wartości
// w creature-config.js.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSpringChain } from '../../src/creature/physics/springs.js';
import { createChainConstraints } from '../../src/creature/physics/constraints.js';

const SPRINGS = Object.freeze({ structuralStiffness: 400, anchorStiffness: 40, damping: 6, maxSpeed: 3000 });
const TOLERANCE = 0.15;
const MAX_BEND = (80 * Math.PI) / 180;
// Siedem węzłów w pionie co 100 jednostek — jak kręgosłup stworka.
const REST = Object.freeze([500, 100, 500, 200, 500, 300, 500, 400, 500, 500, 500, 600, 500, 700]);

function setup({ masses, rest = REST, iterations = 2 } = {}) {
  const chain = createSpringChain({ rest, ...SPRINGS, masses });
  const constraints = createChainConstraints(chain, {
    stretchTolerance: TOLERANCE,
    maxBend: MAX_BEND,
    iterations,
    masses,
  });
  return { chain, constraints };
}

/** Największy kąt (radiany) między sąsiednimi segmentami. */
function maxTurn(chain) {
  const p = chain.positions;
  let worst = 0;
  for (let i = 1; i < chain.count - 1; i += 1) {
    const ax = p[2 * i] - p[2 * i - 2];
    const ay = p[2 * i + 1] - p[2 * i - 1];
    const bx = p[2 * i + 2] - p[2 * i];
    const by = p[2 * i + 3] - p[2 * i + 1];
    worst = Math.max(worst, Math.abs(Math.atan2(ax * by - ay * bx, ax * bx + ay * by)));
  }
  return worst;
}

/** Największa odległość współrzędnej od pozy spoczynkowej. */
function offRest(chain) {
  let worst = 0;
  for (let i = 0; i < chain.count * 2; i += 1) {
    worst = Math.max(worst, Math.abs(chain.positions[i] - chain.restPose[i]));
  }
  return worst;
}

/** Stosunek długości każdego segmentu do długości spoczynkowej. */
function stretchRatios(chain) {
  const ratios = [];
  for (let i = 0; i < chain.count - 1; i += 1) {
    const length = Math.hypot(
      chain.positions[2 * i + 2] - chain.positions[2 * i],
      chain.positions[2 * i + 3] - chain.positions[2 * i + 1],
    );
    const rest = Math.hypot(
      chain.restPose[2 * i + 2] - chain.restPose[2 * i],
      chain.restPose[2 * i + 3] - chain.restPose[2 * i + 1],
    );
    ratios.push(length / rest);
  }
  return ratios;
}

function assertInBand(chain, what) {
  for (const ratio of stretchRatios(chain)) {
    assert.ok(
      ratio >= 1 - TOLERANCE - 1e-9 && ratio <= 1 + TOLERANCE + 1e-9,
      `${what}: segment o długości ${ratio} × spoczynkowa poza pasmem ±${TOLERANCE}`,
    );
  }
}

function kineticEnergy(chain, masses) {
  let energy = 0;
  for (let i = 0; i < chain.count; i += 1) {
    const mass = masses ? masses[i] : 1;
    energy += 0.5 * mass * (chain.velocities[2 * i] ** 2 + chain.velocities[2 * i + 1] ** 2);
  }
  return energy;
}

/** Losowość z ziarnem — testy własności są powtarzalne. */
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('w paśmie tolerancji nic nie zmienia — co do bitu', () => {
  const { chain, constraints } = setup();
  const random = seeded(1);
  for (let i = 0; i < chain.count * 2; i += 1) {
    chain.positions[i] += (random() - 0.5) * 10; // drobne wychylenia: segmenty zostają w ±15%
    chain.velocities[i] = (random() - 0.5) * 400;
  }
  const positions = Array.from(chain.positions);
  const velocities = Array.from(chain.velocities);
  constraints.apply();
  assert.deepEqual(Array.from(chain.positions), positions);
  assert.deepEqual(Array.from(chain.velocities), velocities);
});

test('twarde limity: po dowolnym zaburzeniu każdy segment mieści się w paśmie, a zgięcia w stożku', () => {
  const random = seeded(2);
  for (let trial = 0; trial < 300; trial += 1) {
    // Co drugi przebieg z losowymi masami: gwarancja nie może zależeć od podziału poprawek.
    const masses = trial % 2 === 0 ? undefined : Array.from({ length: 7 }, () => 0.35 + random() * 2.65);
    const { chain, constraints } = setup({ masses });
    const spread = trial % 3 === 0 ? 2000 : 300; // także rozrzut wielokrotnie większy od ciała
    for (let i = 0; i < chain.count * 2; i += 1) chain.positions[i] += (random() - 0.5) * spread;
    constraints.apply();
    assertInBand(chain, `próba ${trial}`);
    assert.ok(maxTurn(chain) <= MAX_BEND + 1e-9, `próba ${trial}: zgięcie ${maxTurn(chain)} rad ponad stożek`);
  }
});

test('ciało złożone w harmonijkę wraca do stożka zgięcia, a długości zostają w paśmie', () => {
  const { chain, constraints } = setup();
  // Węzły 4–6 zawrócone o 180° wzdłuż węzłów 2–0: segment za węzłem 3 biegnie pod prąd ciała.
  for (let i = 4; i < chain.count; i += 1) {
    chain.positions[2 * i] = 520;
    chain.positions[2 * i + 1] = 400 - (i - 3) * 100;
  }
  assert.ok(maxTurn(chain) > 2.5, 'stan wyjściowy ma być złożony');
  constraints.apply();
  assert.ok(maxTurn(chain) <= MAX_BEND + 1e-9, `zgięcie po poprawce: ${maxTurn(chain)} rad`);
  assertInBand(chain, 'po rozłożeniu');
});

test('łańcuch ściśnięty do punktu rozsuwa się wzdłuż kierunku spoczynkowego i wraca do spoczynku', () => {
  const { chain, constraints } = setup();
  for (let i = 0; i < chain.count; i += 1) {
    chain.positions[2 * i] = 500;
    chain.positions[2 * i + 1] = 400;
  }
  constraints.apply();
  for (const value of chain.positions) assert.ok(Number.isFinite(value), `pozycja ${value}`);
  assertInBand(chain, 'po rozsunięciu');
  // Kierunek spoczynkowy jest pionowy: węzły zostają w jednej kolumnie i w kolejności od głowy.
  for (let i = 0; i < chain.count - 1; i += 1) {
    assert.ok(Math.abs(chain.positions[2 * i] - 500) < 1e-9, 'kolumna x');
    assert.ok(chain.positions[2 * i + 3] > chain.positions[2 * i + 1], 'kolejność węzłów zachowana');
  }
  // Bez żadnej asymetrii (wszystko w jednej kolumnie) kotwice i tak rozprowadzają węzły na miejsca.
  for (let step = 0; step < 625; step += 1) {
    chain.step(0.008);
    constraints.apply();
  }
  assert.ok(offRest(chain) < 1, `odchyłka po 5 s: ${offRest(chain)}`);
});

test('z dowolnego stanu łańcuch wraca z fizyką do pozy spoczynkowej — bez zakleszczenia', () => {
  const random = seeded(11);
  for (let trial = 0; trial < 60; trial += 1) {
    const masses = trial % 2 === 0 ? undefined : Array.from({ length: 7 }, () => 0.35 + random() * 2.65);
    const { chain, constraints } = setup({ masses });
    const spread = trial % 3 === 0 ? 2000 : 400;
    for (let i = 0; i < chain.count * 2; i += 1) chain.positions[i] += (random() - 0.5) * spread;
    for (let step = 0; step < 2500; step += 1) {
      chain.step(0.008);
      constraints.apply();
    }
    assert.ok(offRest(chain) < 1, `próba ${trial}: odchyłka po 20 s: ${offRest(chain)}`);
  }
});

test('poprawkę bierze lżejszy węzeł: ciężki prawie stoi', () => {
  const masses = [10, 0.1];
  const { chain, constraints } = setup({ rest: [0, 0, 0, 100], masses });
  chain.positions[3] = 200; // segment rozciągnięty do 200% — limit to 115
  constraints.apply();
  const heavyMove = Math.abs(chain.positions[1] - 0);
  const lightMove = Math.abs(chain.positions[3] - 200);
  assert.ok(heavyMove < lightMove * 0.05, `ciężki przesunął się o ${heavyMove}, lekki o ${lightMove}`);
  assertInBand(chain, 'po poprawce');
});

test('korekta prędkości: na brzegu pasma znika składowa rozciągająca, reszta ruchu zostaje', () => {
  const { chain, constraints } = setup({ rest: [0, 0, 0, 100] });
  chain.positions[3] = 130; // ponad limit 115 — projekcja ustawi segment na brzegu
  chain.velocities[2] = 30; // w poprzek segmentu: ma zostać
  chain.velocities[3] = 200; // wzdłuż, rozciągająca: ma zniknąć jako prędkość względna
  constraints.apply();
  const relative = chain.velocities[3] - chain.velocities[1];
  assert.ok(Math.abs(relative) < 1e-9, `prędkość względna wzdłuż segmentu: ${relative}`);
  assert.equal(chain.velocities[2], 30);
  assert.equal(chain.velocities[0], 0);
  // Pęd zachowany: przy równych masach oba węzły niosą po połowie dawnej prędkości.
  assert.ok(Math.abs(chain.velocities[1] + chain.velocities[3] - 200) < 1e-9, 'pęd wzdłuż segmentu');
});

test('korekta prędkości nie hamuje powrotu: prędkość skracająca za długi segment zostaje', () => {
  const { chain, constraints } = setup({ rest: [0, 0, 0, 100] });
  chain.positions[3] = 130;
  chain.velocities[3] = -200; // węzeł już wraca ku sąsiadowi
  constraints.apply();
  assert.equal(chain.velocities[3], -200);
  assert.equal(chain.velocities[1], 0);
});

test('ograniczenia nigdy nie dodają energii kinetycznej', () => {
  const random = seeded(3);
  for (let trial = 0; trial < 300; trial += 1) {
    const masses = Array.from({ length: 7 }, () => 0.35 + random() * 2.65);
    const { chain, constraints } = setup({ masses });
    for (let i = 0; i < chain.count * 2; i += 1) {
      chain.positions[i] += (random() - 0.5) * 300;
      chain.velocities[i] = (random() - 0.5) * 4000;
    }
    const before = kineticEnergy(chain, masses);
    constraints.apply();
    const after = kineticEnergy(chain, masses);
    assert.ok(after <= before * (1 + 1e-12) + 1e-9, `próba ${trial}: energia ${before} → ${after}`);
  }
});

test('bezpiecznik: NaN i nieskończoność wracają do pozy spoczynkowej z zerową prędkością', () => {
  const { chain, constraints } = setup();
  chain.positions[4] = Number.NaN; // węzeł 2, x
  chain.velocities[9] = Number.POSITIVE_INFINITY; // węzeł 4, vy
  chain.positions[13] = Number.NEGATIVE_INFINITY; // węzeł 6, y
  assert.equal(constraints.apply(), 3, 'bezpiecznik zgłasza, ile węzłów naprawił');
  assert.equal(constraints.apply(), 0, 'zdrowy stan: nic do naprawy');
  for (const value of chain.positions) assert.ok(Number.isFinite(value), `pozycja ${value}`);
  for (const value of chain.velocities) assert.ok(Number.isFinite(value), `prędkość ${value}`);
  for (const node of [2, 4, 6]) {
    assert.equal(chain.positions[2 * node], chain.restPose[2 * node]);
    assert.equal(chain.positions[2 * node + 1], chain.restPose[2 * node + 1]);
    assert.equal(chain.velocities[2 * node], 0);
    assert.equal(chain.velocities[2 * node + 1], 0);
  }
});

test('ponowne wywołanie na poprawionym stanie niczego już nie przesuwa', () => {
  const random = seeded(4);
  const { chain, constraints } = setup();
  for (let i = 0; i < chain.count * 2; i += 1) chain.positions[i] += (random() - 0.5) * 500;
  constraints.apply();
  const positions = Array.from(chain.positions);
  constraints.apply();
  assert.deepEqual(Array.from(chain.positions), positions);
});

test('z fizyką: wystrzelony węzeł nie rozrywa łańcucha w żadnym kroku i układ wraca do spoczynku', () => {
  const { chain, constraints } = setup();
  chain.velocities[0] = 1e6;
  chain.velocities[1] = -1e6;
  for (let i = 0; i < 1500; i += 1) {
    chain.step(0.008);
    constraints.apply();
    assertInBand(chain, `krok ${i}`);
  }
  for (let i = 0; i < chain.count * 2; i += 1) {
    assert.ok(Math.abs(chain.positions[i] - chain.restPose[i]) < 1, `węzeł nie wrócił: ${i}`);
  }
});

test('setMaxBend: ostrzejszy limit sprowadza zgięte stawy na brzeg nowego stożka, łagodniejszy niczego nie rusza (E6-04)', () => {
  const { chain, constraints } = setup();
  // Łuk: każdy staw zgięty o 40° (w stożku 80°), segmenty długości spoczynkowej.
  const turn = (40 * Math.PI) / 180;
  for (let i = 1; i < chain.count; i += 1) {
    const angle = (i - 1) * turn;
    chain.positions[2 * i] = chain.positions[2 * i - 2] + 100 * Math.sin(angle);
    chain.positions[2 * i + 1] = chain.positions[2 * i - 1] + 100 * Math.cos(angle);
  }
  const arc = Array.from(chain.positions);
  constraints.apply();
  assert.deepEqual(Array.from(chain.positions), arc, 'łuk w stożku zostaje co do bitu');
  const tight = (20 * Math.PI) / 180;
  assert.equal(constraints.setMaxBend(tight), true);
  constraints.apply();
  assert.ok(Math.abs(maxTurn(chain) - tight) < 1e-9, `zgięcie po zaostrzeniu: ${maxTurn(chain)} rad`);
  assertInBand(chain, 'po zaostrzeniu');
  const straightened = Array.from(chain.positions);
  assert.equal(constraints.setMaxBend(MAX_BEND), true);
  constraints.apply();
  assert.deepEqual(Array.from(chain.positions), straightened, 'łagodniejszy limit niczego nie przesuwa');
});

test('setMaxBend: kąt spoza (0, π/2) albo nieskończony nie zmienia limitu (E6-04)', () => {
  const { chain, constraints } = setup();
  for (const angle of [0, -0.1, Math.PI / 2, 2, Number.NaN, Infinity]) {
    assert.equal(constraints.setMaxBend(angle), false, `kąt ${angle}`);
  }
  // Harmonijka jak wyżej: wraca na brzeg pierwotnego stożka 80°.
  for (let i = 4; i < chain.count; i += 1) {
    chain.positions[2 * i] = 520;
    chain.positions[2 * i + 1] = 400 - (i - 3) * 100;
  }
  constraints.apply();
  assert.ok(Math.abs(maxTurn(chain) - MAX_BEND) < 1e-9, `zgięcie: ${maxTurn(chain)} rad`);
});
