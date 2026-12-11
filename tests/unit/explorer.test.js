// Testy odkrywcy (K-4, E6-02) na prawdziwym rig-u i menedżerze zachowań: tryb w rejestrze i szybki
// start, wyprawy w granicach sceny z zapasem i postojami, rytm kroków, kołysanie w poprzek marszu
// i przyciszone falowanie, ustąpienie szturchnięciu (ster puszczony od razu, potem zwiedzanie dalej),
// ciasna scena, brak granic, zmiana rozmiaru sceny w marszu, waga przejścia, wzrok na cel,
// powtarzalność i brak sterowania po wyjściu z trybu.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDrawing } from '../../src/creature/creature-parser.js';
import { createRig } from '../../src/creature/rig.js';
import { createBehaviorManager } from '../../src/creature/animation/behavior-manager.js';
import { BEHAVIORS } from '../../src/creature/animation/behaviors/registry.js';
import { EXPLORER } from '../../src/creature/animation/behaviors/explorer.js';
import { lifeTempo } from '../../src/creature/animation/tempo.js';
import { CREATURE_CONFIG } from '../../src/creature/creature-config.js';

const FRAME_MS = 1000 / 60;
const STEP_MS = CREATURE_CONFIG.physics.stepMs;
const STEP_S = STEP_MS / 1000;
const SETTINGS = CREATURE_CONFIG.explorer;
const WALK = CREATURE_CONFIG.walk;
// Ślizg kotwicy bez sterowania gaśnie w każdym kroku tym mnożnikiem (physics/anchor.js).
const DECAY = 1 / (1 + CREATURE_CONFIG.anchor.friction * STEP_S);
// Scena szeroka jak ekran laptopa obok pionowej kartki: zakres kotwicy ok. 3,2 × 0,8 osi.
const WIDE = [-700, -200, 1700, 1200];

function segment(x0, y0, x1, y1, n = 9) {
  const points = [];
  for (let i = 0; i < n; i += 1) {
    const f = i / (n - 1);
    points.push(x0 + (x1 - x0) * f, y0 + (y1 - y0) * f);
  }
  return points;
}

/** Opis pionowego stworka: ciało, ukośna kreska i oko-kropka (jak w testach menedżera). */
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

/**
 * Atrapa oczu: punkty spojrzenia z położeniem głowy, przesunięciem kotwicy i czasem wywołania, liczba
 * zwolnień wzroku. Odkrywca patrzy tam, gdzie będzie głowa po dojściu, więc cel to spojrzenie minus
 * głowa plus przesunięcie.
 */
function spyEyes(rig) {
  const eyes = {
    looks: [],
    releases: 0,
    lookAt(x, y) {
      const headX = rig.chain.positions[0];
      const headY = rig.chain.positions[1];
      eyes.looks.push({
        x,
        y,
        headX,
        headY,
        targetX: x - headX + rig.anchor.offsetX(),
        targetY: y - headY + rig.anchor.offsetY(),
        time: rig.time(),
      });
    },
    lookAhead() {
      eyes.releases += 1;
    },
  };
  return eyes;
}

/** Stworek z menedżerem i prawdziwym rejestrem; scena null — kotwica bez granic. */
function setup({ scene = WIDE, config = CREATURE_CONFIG, seed = 1 } = {}) {
  const description = describeBody();
  const rig = createRig(description, config);
  if (scene) rig.setBounds(...scene);
  const eyes = spyEyes(rig);
  const errors = [];
  const manager = createBehaviorManager({
    rig,
    eyes,
    description,
    behaviors: BEHAVIORS,
    config,
    random: seeded(seed),
    log: { error: (context, detail) => errors.push(`${context}: ${detail?.message ?? detail}`) },
  });
  const axisLength = description.axis.length;
  return {
    rig,
    manager,
    eyes,
    errors,
    description,
    axisLength,
    frame: () => rig.update(FRAME_MS, manager.step),
    // Dokładnie jeden krok fizyki: reszta akumulatora zawsze jest krótsza od kroku.
    step: () => rig.update(STEP_MS, manager.step),
    offset: () => [rig.anchor.offsetX(), rig.anchor.offsetY()],
    speed: () => Math.hypot(rig.anchor.velocityX(), rig.anchor.velocityY()) / axisLength,
  };
}

/** Klatki aż do marszu z prędkością co najmniej `speed` osi/s (najwyżej 10 s). */
function walkUntil(creature, speed = 0.3) {
  for (let frame = 0; frame < 600 && creature.speed() < speed; frame += 1) creature.frame();
  assert.ok(creature.speed() >= speed, `stworek nie ruszył w marsz (${creature.speed()} osi/s)`);
}

/** Prędkość kotwicy po n krokach bez sterowania: samo tarcie, z dokładnością rachunku. */
function assertFreeGlide(creature, steps, label) {
  const { rig, axisLength } = creature;
  const vx = rig.anchor.velocityX();
  const vy = rig.anchor.velocityY();
  for (let n = 1; n <= steps; n += 1) {
    creature.step();
    const decay = DECAY ** n;
    const error = Math.hypot(rig.anchor.velocityX() - vx * decay, rig.anchor.velocityY() - vy * decay);
    assert.ok(error < 1e-9 * axisLength, `${label}: krok ${n} — prędkość kotwicy różni się od ślizgu o ${error}`);
  }
}

/** Kontekst ciała jak u menedżera — do wołania trybu wprost, z wybraną wagą przejścia. */
function bodyFor(rig, description, eyes, random) {
  return Object.freeze({
    chain: Object.freeze({ count: rig.chain.count, positions: rig.chain.positions, velocities: rig.chain.velocities }),
    masses: Object.freeze(Array.from(description.spineMasses)),
    axis: Object.freeze({ ...description.axis }),
    anchor: rig.anchor,
    time: rig.time,
    random,
    lookAt: eyes.lookAt,
    lookAhead: eyes.lookAhead,
    input: () => null,
  });
}

test('odkrywca w rejestrze: menedżer wybiera „explorer”, stworek rusza po krótkim odpoczynku i rozejrzeniu się (E6-02)', () => {
  assert.ok(BEHAVIORS.some(({ name }) => name === 'explorer'));
  const creature = setup();
  for (let frame = 0; frame < 30; frame += 1) creature.frame();
  assert.equal(creature.manager.select('explorer'), true);
  assert.equal(creature.manager.current(), 'explorer');
  let started = -1;
  for (let frame = 1; frame <= 180 && started < 0; frame += 1) {
    creature.frame();
    if (creature.rig.anchor.moving()) started = frame / 60;
  }
  const earliest = SETTINGS.firstRestS + SETTINGS.scoutMinHoldS;
  const latest = SETTINGS.firstRestS + SETTINGS.scoutMaxLooks * SETTINGS.scoutMaxHoldS + 2 / 60;
  assert.ok(started >= earliest - 1 / 60 && started <= latest, `ruszył po ${started} s, oczekiwane ${earliest}…${latest} s`);
  assert.deepEqual(creature.errors, []);
});

test('wyprawy: stworek zwiedza scenę z zapasem od jej granic, staje u celu bez przestrzelenia, między wyprawami stoi (E6-02)', () => {
  const creature = setup({ seed: 3 });
  const { rig, eyes, axisLength } = creature;
  const { limits } = rig.anchor;
  creature.manager.select('explorer');
  let [lastX, lastY] = creature.offset();
  let path = 0;
  let margin = Infinity;
  let minX = lastX;
  let maxX = lastX;
  let stops = 0;
  let moving = false;
  let stillSince = 0;
  let shortestStill = Infinity;
  let worstArrival = 0;
  for (let frame = 1; frame <= 3600; frame += 1) {
    creature.frame();
    const [x, y] = creature.offset();
    path += Math.hypot(x - lastX, y - lastY);
    lastX = x;
    lastY = y;
    margin = Math.min(margin, x - limits.lowX, limits.highX - x, y - limits.lowY, limits.highY - y);
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    const now = rig.anchor.moving();
    if (moving && !now) {
      stops += 1;
      stillSince = frame;
      // Miejsce postoju względem celu wyprawy (ostatnie spojrzenie): ster hamuje tak, że rozpędu
      // starcza dokładnie do celu — stworek nie przejeżdża go siłą rozpędu.
      const { targetX, targetY } = eyes.looks[eyes.looks.length - 1];
      worstArrival = Math.max(worstArrival, Math.hypot(x - targetX, y - targetY));
    }
    if (!moving && now && stops > 0) shortestStill = Math.min(shortestStill, (frame - stillSince) / 60);
    moving = now;
  }
  assert.ok(stops >= 6, `wypraw w minutę: ${stops}`);
  assert.ok(
    worstArrival <= 0.5 * WALK.arriveAxes * axisLength,
    `postój najdalej ${(worstArrival / axisLength).toFixed(3)} osi od celu`,
  );
  assert.ok(path / axisLength >= 4, `droga w minutę: ${(path / axisLength).toFixed(2)} osi`);
  assert.ok(
    margin >= 0.5 * WALK.edgeInsetAxes * axisLength,
    `najbliżej granicy zakresu: ${(margin / axisLength).toFixed(3)} osi`,
  );
  assert.ok(maxX - minX >= 0.4 * (limits.highX - limits.lowX), `zwiedzona szerokość ${((maxX - minX) / axisLength).toFixed(2)} osi`);
  assert.ok(shortestStill >= 0.5, `najkrótszy postój ${shortestStill} s`);
  assert.deepEqual(creature.errors, []);
});

test('marsz: prędkość pulsuje w rytmie kroków (tempo życia), ciało kołysze się w poprzek marszu, falowanie przycicha (E6-02)', () => {
  // Długa wyprawa w bardzo szerokiej scenie; bliźniak bez kołysania idzie tą samą drogą (kołysanie
  // nie rusza kotwicy ani losowania), więc różnica ciał to samo kołysanie.
  const scene = [-1500, -200, 2500, 1200];
  const long = { ...CREATURE_CONFIG, explorer: { ...SETTINGS, minTripAxes: 1.5, maxTripAxes: 1.5 } };
  const calm = { ...long, walk: { ...long.walk, swingAxes: 0 } };
  const swinging = setup({ scene, config: long, seed: 19 });
  const twin = setup({ scene, config: calm, seed: 19 });
  const { rig, axisLength } = swinging;
  swinging.manager.select('explorer');
  twin.manager.select('explorer');
  const speeds = [];
  let across = 0;
  let along = 0;
  let minSway = 1;
  let walking = false;
  let done = false;
  for (let step = 0; step < 125 * 12 && !done; step += 1) {
    swinging.step();
    twin.step();
    const vx = rig.anchor.velocityX();
    const vy = rig.anchor.velocityY();
    const speed = Math.hypot(vx, vy);
    if (speed > 0) walking = true;
    else if (walking) done = true;
    if (!walking || done) continue;
    speeds.push(speed / axisLength);
    minSway = Math.min(minSway, rig.controls.sway);
    if (speed > 0.2 * axisLength) {
      // Środek ciała względem bliźniaka: rzut w poprzek kierunku marszu i wzdłuż niego.
      const p = rig.chain.positions;
      const q = twin.rig.chain.positions;
      let dx = 0;
      let dy = 0;
      for (let i = 0; i < rig.chain.count; i += 1) {
        dx += p[2 * i] - q[2 * i];
        dy += p[2 * i + 1] - q[2 * i + 1];
      }
      dx /= rig.chain.count;
      dy /= rig.chain.count;
      across = Math.max(across, Math.abs(-vy * dx + vx * dy) / speed / axisLength);
      along = Math.max(along, Math.abs(vx * dx + vy * dy) / speed / axisLength);
    }
  }
  assert.ok(done, 'pierwsza wyprawa się nie skończyła');
  assert.deepEqual(swinging.offset(), twin.offset(), 'kołysanie zmieniło drogę kotwicy');
  // Szczyty prędkości co okres kroku: strideS przez tempo życia.
  const peaks = [];
  for (let i = 1; i < speeds.length - 1; i += 1) {
    if (speeds[i] > speeds[i - 1] && speeds[i] >= speeds[i + 1] && speeds[i] > 0.6 * SETTINGS.speedAxes) peaks.push(i);
  }
  const gaps = peaks.slice(1).map((peak, k) => peak - peaks[k]);
  gaps.sort((a, b) => a - b);
  const period = WALK.strideS / lifeTempo(axisLength, CREATURE_CONFIG.idle) / STEP_S;
  assert.ok(gaps.length >= 2, `szczytów prędkości: ${peaks.length}`);
  const median = gaps[Math.floor(gaps.length / 2)];
  assert.ok(Math.abs(median - period) <= 0.1 * period, `okres kroku ${median} kroków fizyki, oczekiwany ${period.toFixed(1)}`);
  assert.ok(Math.max(...speeds) <= SETTINGS.speedAxes * (1 + WALK.strideDepth) + 1e-9, 'marsz szybszy niż rytm kroków');
  assert.ok(minSway < 1 && minSway >= WALK.walkSway - 1e-12, `falowanie w marszu: ${minSway}`);
  assert.ok(across >= 0.005 && across <= 0.05, `kołysanie w poprzek marszu: ${(across * 100).toFixed(2)}% osi`);
  assert.ok(along <= 0.5 * across, `kołysanie wzdłuż ${(along * 100).toFixed(2)}%, w poprzek ${(across * 100).toFixed(2)}% osi`);
  // Po wyprawie stworek odpoczywa z pełnym falowaniem.
  for (let frame = 0; frame < 30; frame += 1) swinging.frame();
  assert.equal(rig.anchor.moving(), false);
  assert.equal(rig.controls.sway, 1);
  assert.deepEqual(swinging.errors, []);
});

test('odruchy wygrywają: szturchnięcie przesuwające w marszu — ster puszczony od razu, ślizg gaśnie samym tarciem, potem zwiedzanie dalej (E6-02, K-4)', () => {
  const creature = setup({ seed: 5 });
  const { rig, eyes } = creature;
  creature.manager.select('explorer');
  walkUntil(creature);
  // Koniec ukośnej kreski po stronie bliższej brzegu: odepchnięcie w stronę środka sceny — ślizg
  // nie dojdzie do ściany w czasie pomiaru.
  rig.pose();
  const points = rig.strokes[1].points;
  const index = rig.anchor.offsetX() > 0 ? points.length - 2 : 0;
  const releases = eyes.releases;
  assert.equal(rig.poke(points[index], points[index + 1], 0, 'push'), true);
  assertFreeGlide(creature, 20, 'po szturchnięciu');
  assert.ok(eyes.releases > releases, 'wzrok nie zwolniony do ślizgu');
  let stopped = false;
  for (let frame = 0; frame < 240 && !stopped; frame += 1) {
    creature.frame();
    stopped = !rig.anchor.moving();
  }
  assert.ok(stopped, 'ślizg nie ustał');
  const wait = Math.ceil((SETTINGS.restMaxS + SETTINGS.scoutMaxLooks * SETTINGS.scoutMaxHoldS + 0.5) * 60);
  let resumed = false;
  for (let frame = 0; frame < wait && !resumed; frame += 1) {
    creature.frame();
    resumed = rig.anchor.moving();
  }
  assert.ok(resumed, 'odkrywca nie wrócił do zwiedzania');
  assert.deepEqual(creature.errors, []);
});

test('ciasna scena: stworek wypełnia całą scenę — odkrywca stoi, odpoczywa i nie szuka celu wzrokiem (E6-02)', () => {
  const { minX, minY, maxX, maxY } = describeBody().bounds;
  const creature = setup({ scene: [minX, minY, maxX, maxY], seed: 7 });
  const { rig, eyes } = creature;
  creature.manager.select('explorer');
  const releases = eyes.releases;
  for (let frame = 0; frame < 1200; frame += 1) {
    creature.frame();
    assert.deepEqual(creature.offset(), [0, 0]);
    assert.equal(rig.anchor.moving(), false);
  }
  assert.equal(eyes.looks.length, 0);
  assert.ok(eyes.releases - releases >= 3, 'odkrywca nie wraca do odpoczynku');
  assert.deepEqual(creature.errors, []);
});

test('bez granic sceny: odkrywca zwiedza wolny zakres wokół rysunku (E6-02)', () => {
  const creature = setup({ scene: null, seed: 23 });
  const { axisLength } = creature;
  creature.manager.select('explorer');
  let [lastX, lastY] = creature.offset();
  let path = 0;
  let farthest = 0;
  for (let frame = 0; frame < 3600; frame += 1) {
    creature.frame();
    const [x, y] = creature.offset();
    path += Math.hypot(x - lastX, y - lastY);
    lastX = x;
    lastY = y;
    farthest = Math.max(farthest, Math.abs(x), Math.abs(y));
  }
  assert.ok(path >= 2 * axisLength, `droga ${(path / axisLength).toFixed(2)} osi`);
  assert.ok(farthest <= WALK.freeRangeAxes * axisLength, `najdalej ${(farthest / axisLength).toFixed(2)} osi od rysunku`);
  assert.deepEqual(creature.errors, []);
});

test('mniejsza scena w czasie marszu: kotwica zostaje w nowych granicach, zwiedzanie trwa (E6-02)', () => {
  const creature = setup({ seed: 9 });
  const { rig, axisLength, description } = creature;
  const { limits } = rig.anchor;
  creature.manager.select('explorer');
  walkUntil(creature);
  // Scena przycięta tak, że zakres kotwicy to ±0,3 osi w poziomie i ±0,2 osi w pionie.
  const margin = CREATURE_CONFIG.anchor.edgeMarginAxes * axisLength;
  const { minX, minY, maxX, maxY } = description.bounds;
  assert.equal(
    rig.setBounds(
      minX - margin - 0.3 * axisLength,
      minY - margin - 0.2 * axisLength,
      maxX + margin + 0.3 * axisLength,
      maxY + margin + 0.2 * axisLength,
    ),
    true,
  );
  let stops = 0;
  let moving = rig.anchor.moving();
  for (let frame = 0; frame < 1800; frame += 1) {
    creature.frame();
    const [x, y] = creature.offset();
    assert.ok(x >= limits.lowX && x <= limits.highX && y >= limits.lowY && y <= limits.highY, `kotwica poza sceną: ${x}, ${y}`);
    const now = rig.anchor.moving();
    if (moving && !now) stops += 1;
    moving = now;
  }
  assert.ok(stops >= 3, `wypraw po zmianie sceny: ${stops}`);
  assert.deepEqual(creature.errors, []);
});

test('waga przejścia skaluje marsz: przy wadze 0 kotwica stoi, przy 0,5 idzie o połowę wolniej (E6-02)', () => {
  const fastest = (weight) => {
    const description = describeBody();
    const rig = createRig(description);
    rig.setBounds(...WIDE);
    const eyes = spyEyes(rig);
    const instance = EXPLORER.create(bodyFor(rig, description, eyes, seeded(11)), CREATURE_CONFIG);
    instance.enter();
    let top = 0;
    for (let frame = 0; frame < 240; frame += 1) {
      rig.update(FRAME_MS, (dt) => instance.update(dt, weight));
      top = Math.max(top, Math.hypot(rig.anchor.velocityX(), rig.anchor.velocityY()));
    }
    return top / description.axis.length;
  };
  const full = fastest(1);
  const half = fastest(0.5);
  assert.equal(fastest(0), 0);
  assert.ok(full >= 0.3, `pełna waga: ${full} osi/s`);
  assert.ok(Math.abs(half / full - 0.5) <= 0.05, `waga 0,5: ${(half / full).toFixed(3)} prędkości pełnej`);
});

test('wzrok: przed ruszeniem patrzy na cel, w marszu w stronę marszu, po każdej wyprawie wzrok wolny (E6-02)', () => {
  const creature = setup({ seed: 13 });
  const { rig, eyes, axisLength } = creature;
  creature.manager.select('explorer');
  const releases = eyes.releases;
  let firstMove = -1;
  let trips = 0;
  let moving = false;
  let checked = 0;
  let aligned = 0;
  for (let frame = 0; frame < 1800; frame += 1) {
    creature.frame();
    const now = rig.anchor.moving();
    if (now && firstMove < 0) firstMove = rig.time();
    if (moving && !now) trips += 1;
    moving = now;
    const vx = rig.anchor.velocityX();
    const vy = rig.anchor.velocityY();
    const speed = Math.hypot(vx, vy);
    if (speed > 0.3 * axisLength && eyes.looks.length > 0) {
      const { x, y, headX, headY } = eyes.looks[eyes.looks.length - 1];
      checked += 1;
      if (((x - headX) * vx + (y - headY) * vy) / (Math.hypot(x - headX, y - headY) * speed) > 0.95) aligned += 1;
    }
  }
  assert.ok(firstMove > 0 && eyes.looks.length > 0, 'brak spojrzenia albo marszu');
  assert.ok(
    eyes.looks[0].time <= firstMove - 0.9 * SETTINGS.scoutMinHoldS,
    `pierwsze spojrzenie ${eyes.looks[0].time} s, ruszył ${firstMove} s`,
  );
  assert.ok(checked > 100 && aligned === checked, `w marszu wzrok w stronę marszu: ${aligned}/${checked}`);
  assert.ok(trips >= 2 && eyes.releases - releases >= trips, `zwolnień wzroku ${eyes.releases - releases}, wypraw ${trips}`);
});

test('te same wejścia i ziarno — ta sama wędrówka; po wyjściu z trybu kotwica gaśnie samym tarciem i staje (E6-02)', () => {
  const runs = [setup({ seed: 17 }), setup({ seed: 17 })];
  for (const creature of runs) {
    creature.manager.select('explorer');
    for (let frame = 0; frame < 1200; frame += 1) creature.frame();
  }
  assert.deepEqual(runs[0].offset(), runs[1].offset());
  assert.deepEqual(Array.from(runs[0].rig.chain.positions), Array.from(runs[1].rig.chain.positions));
  const [creature] = runs;
  const { rig } = creature;
  walkUntil(creature);
  creature.manager.select('idle');
  assertFreeGlide(creature, 20, 'po wyjściu z trybu');
  let stopped = false;
  for (let frame = 0; frame < 180 && !stopped; frame += 1) {
    creature.frame();
    stopped = !rig.anchor.moving();
  }
  assert.ok(stopped, 'kotwica nie stanęła po wyjściu z trybu');
  const at = creature.offset();
  for (let frame = 0; frame < 120; frame += 1) creature.frame();
  assert.deepEqual(creature.offset(), at);
  assert.deepEqual(creature.errors, []);
});
