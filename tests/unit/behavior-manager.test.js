// Testy menedżera zachowań (K-4, E6-01) na prawdziwym rig-u: start w spoczynku co do bitu jak sam
// rig, przełączanie (nieznana nazwa, ten sam tryb, wyjście przed wejściem, zwolniony wzrok), płynne
// przejście pokręteł od migawki, waga sił trybu, szybkie przełączanie, błąd trybu → spoczynek
// (wyjątek, wartość nieskończona w łańcuchu, błąd w create), poziomy spoza widełek, wskazanie hosta,
// zmiana trybu do ogłoszenia (takeChange, E6-05), ciało trybu zamrożone w głąb i sprawdzanie rejestru.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDrawing } from '../../src/creature/creature-parser.js';
import { createRig } from '../../src/creature/rig.js';
import { createBehaviorManager } from '../../src/creature/animation/behavior-manager.js';
import { BEHAVIORS } from '../../src/creature/animation/behaviors/registry.js';
import { CREATURE_CONFIG } from '../../src/creature/creature-config.js';

const FRAME_MS = 1000 / 60;
const STEP_S = CREATURE_CONFIG.physics.stepMs / 1000;
const { blendS } = CREATURE_CONFIG.behaviors;
// Największa zmiana wagi przejścia na krok fizyki: smoothstep ma nachylenie najwyżej 1,5.
const MAX_WEIGHT_STEP = (1.5 * STEP_S) / blendS + 1e-12;
// Kroki fizyki pełnego przejścia, z zapasem na zaokrąglenie ułamków.
const BLEND_STEPS = Math.ceil(blendS / STEP_S) + 1;

function segment(x0, y0, x1, y1, n = 9) {
  const points = [];
  for (let i = 0; i < n; i += 1) {
    const f = i / (n - 1);
    points.push(x0 + (x1 - x0) * f, y0 + (y1 - y0) * f);
  }
  return points;
}

/** Opis pionowego stworka: ciało, ukośna kreska i oko-kropka (jak w testach rig-a). */
function describeBody() {
  return parseDrawing({
    version: 1,
    width: 1000,
    height: 1000,
    strokes: [
      { id: 1, points: segment(500, 200, 500, 800, 25), lineWidth: 12 },
      { id: 2, points: segment(420, 400, 580, 480, 9), lineWidth: 9.5 },
      { id: 3, points: [540, 260], lineWidth: 8 },
    ],
  });
}

/** Deterministyczne źródło losowości (mulberry32). */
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

/** Atrapa oczu: zapisuje punkty spojrzenia, liczy zwolnienia wzroku i pamięta kolejność wywołań. */
function spyEyes() {
  const eyes = {
    looks: [],
    releases: 0,
    calls: [],
    lookAt(x, y) {
      eyes.looks.push([x, y]);
      eyes.calls.push('lookAt');
    },
    lookAhead() {
      eyes.releases += 1;
      eyes.calls.push('lookAhead');
    },
  };
  return eyes;
}

/** Dziennik błędów do testu: zbiera wpisy zamiast pisać do konsoli. */
function spyLog() {
  const entries = [];
  return { entries, error: (context, detail) => entries.push([context, detail]) };
}

/**
 * Tryb testowy: stałe poziomy, wejścia i wyjścia we wspólnym dzienniku (`nazwa:enter`), dt i wagi
 * każdego kroku, ciało i konfiguracja z create; opcjonalne działanie w wejściu, kroku i wyjściu.
 */
function probe(name, { sway = 1, breath = 1, girth = null, journal = [], onEnter, onUpdate, onExit } = {}) {
  const spy = { steps: [], weights: [], body: null, config: null };
  spy.definition = {
    name,
    create(body, config) {
      spy.body = body;
      spy.config = config;
      return {
        sway,
        breath,
        girth: girth === null ? null : new Float64Array(body.chain.count).fill(girth),
        enter() {
          journal.push(`${name}:enter`);
          onEnter?.(body);
        },
        update(dt, weight) {
          spy.steps.push(dt);
          spy.weights.push(weight);
          onUpdate?.(body, dt, weight);
        },
        exit() {
          journal.push(`${name}:exit`);
          onExit?.(body);
        },
      };
    },
  };
  return spy;
}

/** Stworek z menedżerem trybów: prawdziwy rig, atrapa oczu. */
function setup(behaviors, { random, log } = {}) {
  const description = describeBody();
  const rig = createRig(description);
  const eyes = spyEyes();
  const manager = createBehaviorManager({ rig, eyes, description, behaviors, random, log });
  return { description, rig, eyes, manager };
}

/** Pokrętła po każdym z `steps` kroków zachowań: [sway, breath, girth[node]]. */
function track(rig, manager, steps, node = 0) {
  const trace = [];
  for (let i = 0; i < steps; i += 1) {
    manager.step(STEP_S);
    trace.push([rig.controls.sway, rig.controls.breath, rig.controls.girth[node]]);
  }
  return trace;
}

/** Przebieg jednego pokrętła od `from` do `to`: monotoniczny, bez skoku, na końcu dokładnie `to`. */
function assertGlide(values, from, to, label) {
  const limit = MAX_WEIGHT_STEP * Math.abs(to - from) + 1e-12;
  let previous = from;
  for (let i = 0; i < values.length; i += 1) {
    const change = (values[i] - previous) * Math.sign(to - from);
    assert.ok(change >= -1e-12 && change <= limit, `${label}, krok ${i}: zmiana ${change}, limit ${limit}`);
    previous = values[i];
  }
  assert.equal(values.at(-1), to, `${label}: wartość końcowa`);
  // Pełne przejście trwa blendS (± krok na zaokrąglenia).
  const reached = values.indexOf(to) + 1;
  assert.ok(Math.abs(reached * STEP_S - blendS) <= 2 * STEP_S, `${label}: przejście trwało ${reached * STEP_S} s`);
}

test('spoczynek: stworek z rejestrem trybów startuje w idle i porusza się co do bitu jak sam rig (E6-01)', () => {
  const alone = createRig(describeBody());
  const { rig, manager } = setup(BEHAVIORS);
  assert.equal(manager.current(), 'idle');
  for (let frame = 0; frame < 600; frame += 1) {
    alone.update(FRAME_MS);
    rig.update(FRAME_MS, manager.step);
  }
  assert.equal(rig.controls.sway, 1);
  assert.equal(rig.controls.breath, 1);
  assert.ok(rig.controls.girth.every((value) => value === 1));
  alone.pose();
  rig.pose();
  assert.deepEqual(Array.from(rig.chain.positions), Array.from(alone.chain.positions));
  rig.strokes.forEach((stroke, s) => {
    assert.deepEqual(Array.from(stroke.points), Array.from(alone.strokes[s].points), `kreska ${s}`);
  });
});

test('select: nieznana nazwa nic nie zmienia, ten sam tryb trwa, nowy — wyjście, wejście i wolny wzrok (E6-01)', () => {
  const journal = [];
  const { manager, eyes } = setup([
    probe('idle', { journal }).definition,
    probe('alpha', { journal }).definition,
    probe('beta', { journal }).definition,
  ]);
  assert.deepEqual(journal, ['idle:enter']);
  for (const name of ['nope', undefined, 42, 'constructor', '__proto__', 'Alpha']) {
    assert.equal(manager.select(name), false, String(name));
  }
  assert.equal(manager.select('idle'), true, 'tryb, który już trwa');
  assert.equal(manager.current(), 'idle');
  assert.deepEqual(journal, ['idle:enter']);
  assert.equal(eyes.releases, 0);

  assert.equal(manager.select('alpha'), true);
  assert.equal(manager.select('alpha'), true);
  assert.equal(manager.select('beta'), true);
  assert.equal(manager.current(), 'beta');
  assert.deepEqual(journal, ['idle:enter', 'idle:exit', 'alpha:enter', 'alpha:exit', 'beta:enter']);
  assert.equal(eyes.releases, 2, 'każde przełączenie zwalnia wzrok');
});

test('przejście: pokrętła płyną gładko do poziomów trybu i z powrotem, na końcach dokładnie (E6-01)', () => {
  const { rig, manager } = setup([
    probe('idle').definition,
    probe('still', { sway: 0, breath: 0.5, girth: 1.3 }).definition,
  ]);
  manager.select('still');
  const there = track(rig, manager, BLEND_STEPS + 5);
  assertGlide(there.map(([sway]) => sway), 1, 0, 'falowanie');
  assertGlide(there.map(([, breath]) => breath), 1, 0.5, 'oddech');
  assertGlide(there.map(([, , girth]) => girth), 1, 1.3, 'grubość');
  assert.ok(rig.controls.girth.every((value) => value === 1.3), 'grubość trybu w każdym węźle');

  manager.select('idle');
  const back = track(rig, manager, BLEND_STEPS + 5);
  assertGlide(back.map(([sway]) => sway), 0, 1, 'falowanie z powrotem');
  assertGlide(back.map(([, breath]) => breath), 0.5, 1, 'oddech z powrotem');
  assertGlide(back.map(([, , girth]) => girth), 1.3, 1, 'grubość z powrotem');
  assert.ok(rig.controls.girth.every((value) => value === 1));
});

test('waga sił trybu: rośnie gładko od ~0 do dokładnie 1 w blendS; krok dostaje tylko wybrany tryb (E6-01)', () => {
  const idle = probe('idle');
  const alpha = probe('alpha');
  const { manager } = setup([idle.definition, alpha.definition]);
  for (let i = 0; i < 10; i += 1) manager.step(STEP_S);
  manager.select('alpha');
  for (let i = 0; i < BLEND_STEPS + 10; i += 1) manager.step(STEP_S);

  assert.deepEqual(idle.weights, new Array(10).fill(1), 'spoczynek na starcie bez przejścia — pełna waga');
  assert.ok(idle.steps.every((dt) => dt === STEP_S));
  const { weights } = alpha;
  assert.equal(weights.length, BLEND_STEPS + 10, 'po przełączeniu krok dostaje tylko nowy tryb');
  assert.ok(weights[0] > 0 && weights[0] < 0.01, `pierwsza waga ${weights[0]}`);
  for (let i = 1; i < weights.length; i += 1) {
    const change = weights[i] - weights[i - 1];
    assert.ok(change >= 0 && change <= MAX_WEIGHT_STEP, `krok ${i}: zmiana wagi ${change}`);
  }
  const full = weights.indexOf(1) + 1;
  assert.ok(full > 0 && Math.abs(full * STEP_S - blendS) <= 2 * STEP_S, `pełna waga po ${full * STEP_S} s`);
});

test('poziomy zmieniane w każdym kroku: po przejściu pokrętła są nimi dokładnie, po wyjściu zamierają (E6-01)', () => {
  let ticks = 0;
  let instance = null;
  const pulse = {
    name: 'pulse',
    create(body) {
      const girth = new Float64Array(body.chain.count).fill(1);
      instance = {
        sway: 1,
        breath: 1,
        girth,
        enter() {},
        update() {
          ticks += 1;
          instance.sway = 0.5 + 0.5 * Math.sin(ticks / 10);
          instance.breath = 0.5 + 0.5 * Math.cos(ticks / 13);
          girth.fill(1 + 0.2 * Math.sin(ticks / 7));
        },
        exit() {},
      };
      return instance;
    },
  };
  const { rig, manager } = setup([probe('idle').definition, pulse]);
  manager.select('pulse');
  track(rig, manager, BLEND_STEPS);
  for (let i = 0; i < 200; i += 1) {
    manager.step(STEP_S);
    assert.equal(rig.controls.sway, instance.sway, `krok ${i}`);
    assert.equal(rig.controls.breath, instance.breath, `krok ${i}`);
    assert.ok(rig.controls.girth.every((value) => value === instance.girth[0]), `krok ${i}`);
  }
  // Wyjście: puls staje w migawce i stamtąd płynie do spoczynku — bez skoku.
  const frozen = rig.controls.girth[0];
  assert.ok(Math.abs(frozen - 1) > 0.05, `puls w chwili wyjścia: ${frozen}`);
  manager.select('idle');
  const back = track(rig, manager, BLEND_STEPS + 2);
  assertGlide(back.map(([, , girth]) => girth), frozen, 1, 'grubość po wyjściu z pulsu');
  assert.equal(ticks, BLEND_STEPS + 200, 'tryb po wyjściu nie dostaje kroków');
});

test('szybkie przełączanie w połowie przejść: pokrętła ciągłe, w widełkach poziomów, bez NaN (E6-01)', () => {
  const { rig, manager } = setup([
    probe('idle').definition,
    probe('alpha', { sway: 0, breath: 0.5, girth: 1.4 }).definition,
    probe('beta', { sway: 0.4, breath: 0, girth: 0.8 }).definition,
  ]);
  const names = ['idle', 'alpha', 'beta'];
  const random = seeded(11);
  // Najwyższa zmiana na krok: rozpiętość poziomów razy największa zmiana wagi — przełączenie samo
  // niczego nie zmienia, bo przejście zaczyna od migawki.
  const limits = [1, 1, 0.6].map((spread) => spread * MAX_WEIGHT_STEP + 1e-12);
  let switches = 0;
  let previous = [1, 1, 1];
  for (let i = 0; i < 3000; i += 1) {
    if (random() < 0.15) {
      manager.select(names[Math.floor(random() * names.length)]);
      switches += 1;
    }
    manager.step(STEP_S);
    const now = [rig.controls.sway, rig.controls.breath, rig.controls.girth[3]];
    now.forEach((value, k) => {
      assert.ok(Math.abs(value - previous[k]) <= limits[k], `krok ${i}, pokrętło ${k}: skok ${value - previous[k]}`);
    });
    assert.ok(now[0] >= 0 && now[0] <= 1 && now[1] >= 0 && now[1] <= 1, `krok ${i}: ${now}`);
    assert.ok(now[2] >= 0.8 - 1e-12 && now[2] <= 1.4 + 1e-12, `krok ${i}: grubość ${now[2]}`);
    previous = now;
  }
  assert.ok(switches > 300, `przełączeń: ${switches}`);
  manager.select('idle');
  track(rig, manager, BLEND_STEPS);
  assert.deepEqual([rig.controls.sway, rig.controls.breath], [1, 1]);
  assert.ok(rig.controls.girth.every((value) => value === 1), 'po uspokojeniu znów dokładnie spoczynek');
});

test('błąd w kroku trybu: wpis w dzienniku, płynny powrót do spoczynku, animacja trwa (E6-01)', () => {
  const log = spyLog();
  const failure = new Error('awaria trybu');
  let updates = 0;
  const broken = probe('broken', {
    girth: 1.4,
    onUpdate: () => {
      updates += 1;
      if (updates === 30) throw failure;
    },
  });
  const { rig, manager } = setup([probe('idle').definition, broken.definition], { log });
  manager.select('broken');
  track(rig, manager, 29);
  const reached = rig.controls.girth[0];
  assert.ok(reached > 1.05 && reached < 1.4, `grubość w połowie przejścia: ${reached}`);

  assert.doesNotThrow(() => manager.step(STEP_S));
  assert.equal(manager.current(), 'idle');
  assert.deepEqual(log.entries, [['behavior:broken', failure]]);
  assert.equal(rig.controls.girth[0], reached, 'powrót zaczyna od bieżącej grubości — bez skoku');
  const back = track(rig, manager, BLEND_STEPS + 2);
  assertGlide(back.map(([, , girth]) => girth), reached, 1, 'grubość po błędzie');
  assert.equal(updates, 30, 'zepsuty tryb już nie działa');

  for (let frame = 0; frame < 120; frame += 1) rig.update(FRAME_MS, manager.step);
  rig.pose();
  for (const stroke of rig.strokes) assert.ok(stroke.points.every(Number.isFinite));
});

test('błąd w wejściu albo wyjściu trybu: wpis w dzienniku, przełączenie się kończy; tryb, który nie wszedł, nie dostaje exit (E6-01)', () => {
  const log = spyLog();
  const journal = [];
  const locked = new Error('zamknięte');
  const stuck = new Error('zacięte');
  const { manager, eyes } = setup(
    [
      probe('idle', { journal }).definition,
      probe('door', {
        journal,
        onEnter: (body) => {
          body.lookAt(1, 2);
          throw locked;
        },
      }).definition,
      probe('trap', {
        onExit: () => {
          throw stuck;
        },
      }).definition,
    ],
    { log },
  );
  assert.equal(manager.select('door'), true, 'nazwa znana — wybór przyjęty, choć wejście zawiodło');
  assert.equal(manager.current(), 'idle');
  assert.deepEqual(journal, ['idle:enter', 'idle:exit', 'door:enter', 'idle:enter'], 'bez door:exit');
  assert.equal(eyes.calls.at(-1), 'lookAhead', 'wzrok ustawiony przez nieudane wejście wraca do stworka');
  assert.equal(manager.select('trap'), true);
  assert.equal(manager.current(), 'trap');
  assert.equal(manager.select('idle'), true);
  assert.equal(manager.current(), 'idle');
  assert.deepEqual(log.entries, [
    ['behavior:door', locked],
    ['behavior:trap', stuck],
  ]);
});

test('wartość nieskończona wpisana przez tryb do łańcucha to błąd trybu: łańcuch sprzed wywołania, dziennik, spoczynek', () => {
  const log = spyLog();
  let updates = 0;
  const spoiler = probe('spoiler', {
    onUpdate: (body) => {
      updates += 1;
      if (updates === 10) {
        body.chain.velocities[3] += 5; // zmiana sprzed błędu też wraca
        body.chain.velocities[5] = Number.NaN;
        body.chain.positions[0] = Infinity;
      }
    },
  });
  const sloppy = probe('sloppy', {
    onEnter: (body) => {
      body.chain.positions[2] = Number.NaN;
    },
  });
  const { rig, manager } = setup([probe('idle').definition, spoiler.definition, sloppy.definition], { log });
  manager.select('spoiler');
  for (let i = 0; i < 9; i += 1) rig.update(CREATURE_CONFIG.physics.stepMs, manager.step);
  assert.equal(updates, 9);
  const positions = Array.from(rig.chain.positions);
  const velocities = Array.from(rig.chain.velocities);
  manager.step(STEP_S);
  assert.equal(manager.current(), 'idle');
  assert.equal(log.entries.length, 1);
  assert.equal(log.entries[0][0], 'behavior:spoiler');
  assert.ok(log.entries[0][1] instanceof RangeError);
  assert.deepEqual(Array.from(rig.chain.positions), positions, 'położenia sprzed kroku trybu');
  assert.deepEqual(Array.from(rig.chain.velocities), velocities, 'prędkości sprzed kroku trybu');

  // To samo w wejściu: wybór kończy się w spoczynku, łańcuch bez zmian.
  assert.equal(manager.select('sloppy'), true);
  assert.equal(manager.current(), 'idle');
  assert.equal(log.entries.at(-1)[0], 'behavior:sloppy');
  assert.deepEqual(Array.from(rig.chain.positions), positions);

  // Wartość nieskończona sprzed kroku (np. z fizyki) nie jest winą trybu — naprawia ją bezpiecznik rig-a.
  rig.chain.velocities[1] = Number.NaN;
  manager.step(STEP_S);
  assert.equal(log.entries.length, 2);
  for (let frame = 0; frame < 30; frame += 1) rig.update(FRAME_MS, manager.step);
  assert.ok(rig.chain.positions.every(Number.isFinite) && rig.chain.velocities.every(Number.isFinite));
  assert.equal(updates, 10, 'zepsuty tryb już nie działa');
});

test('poziomy trybu spoza widełek są przycinane, a NaN, null i brak to poziom domyślny 1', () => {
  const { minScale, maxScale } = CREATURE_CONFIG.squashStretch;
  const shaped = {
    name: 'shaped',
    create: (body) => {
      const girth = new Float64Array(body.chain.count).fill(3);
      girth[1] = -1;
      girth[2] = Number.NaN;
      return { sway: -1, breath: 5, girth, enter() {}, update() {}, exit() {} };
    },
  };
  // Grubość jako zwykła tablica z dziurami — też bez szkody.
  const blank = {
    name: 'blank',
    create: () => ({ sway: null, breath: undefined, girth: [null, 'gruby'], enter() {}, update() {}, exit() {} }),
  };
  const { rig, manager } = setup([probe('idle').definition, shaped, blank]);
  manager.select('shaped');
  track(rig, manager, BLEND_STEPS + 2);
  assert.deepEqual([rig.controls.sway, rig.controls.breath], [0, 1], 'falowanie −1 → 0, oddech 5 → 1');
  assert.deepEqual(Array.from(rig.controls.girth.slice(0, 4)), [maxScale, minScale, 1, maxScale]);
  manager.select('blank');
  const back = track(rig, manager, BLEND_STEPS + 2);
  // null porównany jak liczba dawał 0 — falowanie gasło całkiem.
  assertGlide(back.map(([sway]) => sway), 0, 1, 'falowanie: null to 1');
  assert.equal(rig.controls.breath, 1);
  assert.ok(rig.controls.girth.every((value) => value === 1));
});

test('wyjątek w create trybu innego niż idle nie blokuje ożywienia: wpis w dzienniku, wybór kończy się w spoczynku', () => {
  const log = spyLog();
  const failure = new Error('rysunek za krótki na ten tryb');
  const fragile = {
    name: 'fragile',
    create() {
      throw failure;
    },
  };
  const { manager } = setup([probe('idle').definition, fragile], { log });
  assert.deepEqual(log.entries, [['behavior:fragile', failure]]);
  assert.equal(manager.select('fragile'), true, 'nazwa znana');
  assert.equal(manager.current(), 'idle');
  assert.deepEqual(log.entries.at(-1), ['behavior:fragile', failure]);
  // Bez idle stworek nie ma spoczynku — wtedy błąd wychodzi.
  const description = describeBody();
  const rig = createRig(description);
  const idleFails = { name: 'idle', create: fragile.create };
  assert.throws(
    () => createBehaviorManager({ rig, eyes: spyEyes(), description, behaviors: [idleFails], log: spyLog() }),
    (error) => error === failure,
  );
});

test('wyjście przed zwolnieniem wzroku: spojrzenie ustawione w exit nie zostaje na stałe', () => {
  const { manager, eyes } = setup([
    probe('idle').definition,
    probe('stare', {
      onExit: (body) => body.lookAt(300, 40),
    }).definition,
  ]);
  manager.select('stare');
  manager.select('idle');
  assert.deepEqual(eyes.looks, [[300, 40]]);
  assert.equal(eyes.calls.at(-1), 'lookAhead', 'po wyjściu wzrok wraca do stworka');
});

test('zmiana trybu do ogłoszenia (K-3 wersja 4): z wyboru i z powrotu do spoczynku po błędzie, każda raz; nieudany wybór to nie zmiana (E6-05)', () => {
  const log = spyLog();
  const locked = new Error('zamknięte');
  const failure = new Error('awaria trybu');
  let updates = 0;
  const { manager } = setup(
    [
      probe('idle').definition,
      probe('walk').definition,
      probe('door', {
        onEnter: () => {
          throw locked;
        },
      }).definition,
      probe('fragile', {
        onUpdate: () => {
          updates += 1;
          if (updates === 3) throw failure;
        },
      }).definition,
    ],
    { log },
  );
  assert.equal(manager.takeChange(), null, 'start w spoczynku — nic do ogłoszenia');
  manager.select('nope');
  assert.equal(manager.takeChange(), null, 'nieznana nazwa');

  manager.select('walk');
  assert.equal(manager.takeChange(), 'walk');
  assert.equal(manager.takeChange(), null, 'zmiana oddana raz');
  manager.select('walk');
  assert.equal(manager.takeChange(), null, 'ten sam tryb trwa dalej');
  manager.select('idle');
  manager.select('walk');
  assert.equal(manager.takeChange(), null, 'tam i z powrotem między odczytami — bez zmiany');

  // Tryb, który nie wszedł, zostawia stworka w spoczynku: z trybu to zmiana (na idle), ze spoczynku — nie.
  manager.select('door');
  assert.equal(manager.takeChange(), 'idle', 'walk → door (nie wszedł) → spoczynek');
  manager.select('door');
  assert.equal(manager.takeChange(), null, 'ze spoczynku do trybu, który nie wchodzi');

  // Powrót do spoczynku po błędzie w kroku — zmiana bez wywołania select z zewnątrz.
  manager.select('fragile');
  assert.equal(manager.takeChange(), 'fragile');
  manager.step(STEP_S);
  manager.step(STEP_S);
  assert.equal(manager.takeChange(), null, 'tryb trwa');
  manager.step(STEP_S);
  assert.equal(manager.current(), 'idle');
  assert.equal(manager.takeChange(), 'idle', 'powrót do spoczynku po błędzie w kroku');
  assert.equal(manager.takeChange(), null);
  assert.deepEqual(log.entries, [
    ['behavior:door', locked],
    ['behavior:door', locked],
    ['behavior:fragile', failure],
  ]);
});

test('wejścia trybów (K-4 wersja 2): kanały z nazwą, tryb czyta zamrożoną kopię, błędne wartości pomijane (E6-03)', () => {
  const alpha = probe('alpha');
  const { manager } = setup([probe('idle').definition, alpha.definition]);
  const { body } = alpha;
  assert.equal(body.input('point'), null, 'bez wejścia — null');

  // Wołający może dalej zmieniać swój obiekt — tryb widzi wartość z chwili wywołania i jej nie zmieni.
  const point = { x: 120, y: -40 };
  assert.equal(manager.input('point', point), true);
  point.x = 0;
  assert.deepEqual(body.input('point'), { x: 120, y: -40 });
  assert.ok(Object.isFrozen(body.input('point')));
  assert.throws(() => {
    body.input('point').x = 5;
  }, TypeError);

  // Kanały są niezależne: nowy (np. takt z E8-04) to tylko nowa nazwa, bez zmian w menedżerze.
  assert.equal(manager.input('beat', { phase: 0.25, tempo: 2 }), true);
  assert.deepEqual(body.input('beat'), { phase: 0.25, tempo: 2 });
  assert.deepEqual(body.input('point'), { x: 120, y: -40 });

  // Błędna wartość nie kasuje poprzedniej: np. NaN z przeliczenia punktu przy ukrytej scenie.
  const badValues = [
    { x: Number.NaN, y: 5 },
    { x: 5, y: Infinity },
    { x: '5', y: 1 },
    { x: { y: 1 } },
    { 'bad-key': 1 },
    JSON.parse('{"__proto__": 1, "x": 2}'),
    {},
    Object.fromEntries('abcdefghi'.split('').map((key, index) => [key, index])),
    [1, 2],
    7,
    'x',
    undefined,
  ];
  for (const bad of badValues) assert.equal(manager.input('point', bad), false, JSON.stringify(bad));
  assert.deepEqual(body.input('point'), { x: 120, y: -40 });
  for (const bad of ['', 'Point', '1point', 'point!', 5, null, undefined]) {
    assert.equal(manager.input(bad, { x: 1, y: 1 }), false, String(bad));
  }

  // null — wejścia już nie ma; ostatnią wartość tryb pamięta sam, jeśli jej potrzebuje.
  assert.equal(manager.input('point', null), true);
  assert.equal(body.input('point'), null);
  assert.deepEqual(body.input('beat'), { phase: 0.25, tempo: 2 });
  assert.equal(body.input('nieznany'), null);
  assert.throws(() => {
    body.input = null;
  }, TypeError);
  assert.throws(() => {
    body.chain = null;
  }, TypeError);
});

test('ciało trybu: kotwica, łańcuch i wzrok tego stworka, konfiguracja i losowość z menedżera (E6-01)', () => {
  const glide = probe('glide', {
    onEnter: (body) => {
      body.anchor.kick(body.axis.length, 0);
      body.lookAt(10, 20);
    },
  });
  const { rig, eyes, manager, description } = setup([probe('idle').definition, glide.definition], {
    random: () => 0.25,
  });
  const { body } = glide;
  assert.equal(glide.config, CREATURE_CONFIG);
  assert.equal(body.chain.count, rig.chain.count);
  assert.equal(body.chain.positions, rig.chain.positions, 'węzły tego stworka, nie kopia');
  assert.equal(body.chain.velocities, rig.chain.velocities);
  assert.equal(body.anchor, rig.anchor);
  assert.equal(body.time, rig.time);
  assert.deepEqual(body.masses, description.spineMasses);
  assert.deepEqual(body.axis, description.axis);
  assert.equal(body.random(), 0.25);
  // Zamrożone w głąb: łańcuch bez pozy spoczynkowej (pisze ją tylko kotwica) i bez kroku fizyki,
  // masy i oś to kopie (czyta je fizyka), kotwica i jej zakres tylko do odczytu.
  assert.equal('restPose' in body.chain, false);
  assert.equal('step' in body.chain, false);
  assert.notEqual(body.masses, description.spineMasses);
  for (const part of [body, body.chain, body.masses, body.axis, body.anchor, body.anchor.limits]) {
    assert.ok(Object.isFrozen(part));
  }
  assert.throws(() => {
    body.masses[0] = 0;
  }, TypeError);
  assert.throws(() => {
    body.anchor.limits.lowX = -Infinity;
  }, TypeError);
  assert.throws(() => {
    body.anchor.kick = () => true;
  }, TypeError);

  const startX = rig.chain.positions[0];
  manager.select('glide');
  assert.deepEqual(eyes.looks, [[10, 20]]);
  for (let frame = 0; frame < 150; frame += 1) rig.update(FRAME_MS, manager.step);
  const { length } = description.axis;
  // Ślizg z prędkością jednej osi na sekundę przy tarciu 3/s: droga ~1/3 osi.
  assert.ok(rig.anchor.offsetX() > 0.25 * length, `kotwica przesunięta o ${rig.anchor.offsetX()}`);
  assert.ok(rig.chain.positions[0] - startX > 0.2 * length, 'ciało poszło za kotwicą');
});

test('te same wejścia i to samo ziarno losowości — ten sam ruch (E6-01)', () => {
  const run = () => {
    const wander = probe('wander', {
      onUpdate: (body, dt, weight) => {
        if (body.random() < 0.02) body.anchor.kick((body.random() - 0.5) * 400 * weight, 0);
      },
    });
    const { rig, manager } = setup([probe('idle').definition, wander.definition], { random: seeded(5) });
    manager.select('wander');
    for (let frame = 0; frame < 300; frame += 1) rig.update(FRAME_MS, manager.step);
    return Array.from(rig.chain.positions);
  };
  const first = run();
  assert.deepEqual(run(), first);
  assert.ok(first.every(Number.isFinite));
});

test('rejestr: nazwy jak identyfikatory, bez powtórzeń, z idle; tryb ma enter, update i exit (E6-01)', () => {
  const description = describeBody();
  const rig = createRig(description);
  const eyes = spyEyes();
  const make = (behaviors) => () => createBehaviorManager({ rig, eyes, description, behaviors });
  const idle = () => probe('idle').definition;
  assert.throws(make([probe('alpha').definition]), TypeError, 'bez idle');
  assert.throws(make([idle(), idle()]), TypeError, 'powtórzona nazwa');
  for (const name of ['', 'Idle', '2x', 'a b', 'tryb_1']) {
    assert.throws(make([idle(), probe(name).definition]), TypeError, `nazwa „${name}”`);
  }
  assert.throws(make([idle(), { name: 'half', create: () => ({ enter() {}, update() {} }) }]), TypeError, 'bez exit');
  assert.throws(make([idle(), { name: 'none' }]), TypeError, 'bez create');
  assert.throws(make(null), TypeError, 'bez listy');
  // Prawdziwy rejestr spełnia kontrakt.
  assert.ok(Object.isFrozen(BEHAVIORS));
  assert.ok(BEHAVIORS.some(({ name }) => name === 'idle'));
  assert.doesNotThrow(make(BEHAVIORS));
});
