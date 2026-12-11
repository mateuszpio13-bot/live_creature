// Testy podążania (K-4, E6-03) na prawdziwym rig-u i menedżerze zachowań: tryb w rejestrze, marsz
// do punktu i postój obok niego z wzrokiem na punkcie, próg ruszania, puszczenie wejścia (stuknięcie
// „chodź tu”), punkt poza zasięgiem kotwicy, punkt, który podszedł w czasie marszu (nagłe
// zatrzymanie), własny wybieg po dojściu, ustąpienie szturchnięciu i ślizgowi z poprzedniego trybu,
// powtarzalność i brak sterowania po wyjściu z trybu.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDrawing } from '../../src/creature/creature-parser.js';
import { createRig } from '../../src/creature/rig.js';
import { createBehaviorManager } from '../../src/creature/animation/behavior-manager.js';
import { BEHAVIORS } from '../../src/creature/animation/behaviors/registry.js';
import { CREATURE_CONFIG } from '../../src/creature/creature-config.js';

const FRAME_MS = 1000 / 60;
const STEP_MS = CREATURE_CONFIG.physics.stepMs;
const STEP_S = STEP_MS / 1000;
const SETTINGS = CREATURE_CONFIG.follower;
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

/** Opis pionowego stworka: ciało, ukośna kreska i oko-kropka (jak w testach odkrywcy). */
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

/** Stworek z menedżerem, prawdziwym rejestrem i atrapą oczu (spojrzenia i zwolnienia wzroku). */
function setup({ scene = WIDE, config = CREATURE_CONFIG, seed = 1 } = {}) {
  const description = describeBody();
  const rig = createRig(description, config);
  if (scene) rig.setBounds(...scene);
  const eyes = {
    looks: [],
    releases: 0,
    lookAt(x, y) {
      eyes.looks.push([x, y]);
    },
    lookAhead() {
      eyes.releases += 1;
    },
  };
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
  const { axis } = description;
  const midX = (axis.headX + axis.tailX) / 2;
  const midY = (axis.headY + axis.tailY) / 2;
  const creature = {
    rig,
    manager,
    eyes,
    errors,
    axisLength,
    frame: () => rig.update(FRAME_MS, manager.step),
    frames(count) {
      for (let i = 0; i < count; i += 1) creature.frame();
    },
    // Dokładnie jeden krok fizyki: reszta akumulatora zawsze jest krótsza od kroku.
    step: () => rig.update(STEP_MS, manager.step),
    speed: () => Math.hypot(rig.anchor.velocityX(), rig.anchor.velocityY()) / axisLength,
    /** Punkt w osiach od środka osi stworka w miejscu z rysunku. */
    spot: (ax, ay) => ({ x: midX + ax * axisLength, y: midY + ay * axisLength }),
    /** Odległość punktu od środka osi stworka w jego bieżącym miejscu (w osiach). */
    gap: ({ x, y }) => Math.hypot(x - midX - rig.anchor.offsetX(), y - midY - rig.anchor.offsetY()) / axisLength,
    point: (spot) => manager.input('point', spot),
  };
  return creature;
}

/** Klatki aż do zatrzymania kotwicy (najwyżej `limit`); zwraca liczbę klatek. */
function untilStill(creature, limit = 900) {
  let frame = 0;
  for (; frame < limit && (frame < 2 || creature.rig.anchor.moving()); frame += 1) creature.frame();
  assert.ok(!creature.rig.anchor.moving(), 'stworek nie stanął');
  return frame;
}

/**
 * Krok po kroku fizyki aż do zatrzymania ślizgu: prędkość kotwicy tylko maleje — ster nie wchodzi
 * w ślizg, który nie jest jego. Potem stworek rusza za punktem.
 */
function glideOutThenFollow(creature, label) {
  let previous = creature.speed();
  for (let steps = 0; steps < 2000 && creature.rig.anchor.moving(); steps += 1) {
    creature.step();
    const speed = creature.speed();
    assert.ok(speed <= previous + 1e-12, `${label}: stworek przyspieszył, zanim ślizg zgasł`);
    previous = speed;
  }
  assert.equal(creature.rig.anchor.moving(), false, `${label}: ślizg nie zgasł`);
  creature.frames(5);
  assert.ok(creature.rig.anchor.moving(), `${label}: po zatrzymaniu stworek nie poszedł za punktem`);
}

/**
 * Cały ślizg aż do zatrzymania to samo tarcie (krok po kroku, z dokładnością rachunku) — ster nie
 * dotyka kotwicy, póki ona sunie. Zwraca liczbę kroków.
 */
function assertGlideToStop(creature, label) {
  const { rig, axisLength } = creature;
  const vx = rig.anchor.velocityX();
  const vy = rig.anchor.velocityY();
  let n = 0;
  while (rig.anchor.moving() && n < 3000) {
    creature.step();
    n += 1;
    if (!rig.anchor.moving()) break; // próg zatrzymania zeruje resztkę prędkości
    const decay = DECAY ** n;
    const error = Math.hypot(rig.anchor.velocityX() - vx * decay, rig.anchor.velocityY() - vy * decay);
    assert.ok(error < 1e-9 * axisLength, `${label}: krok ${n} — ster wszedł w ślizg (różnica ${error})`);
  }
  assert.equal(rig.anchor.moving(), false, `${label}: ślizg nie zgasł`);
  return n;
}

/** Krok po kroku aż do wybiegu po dojściu: kotwica sunie, a prędkość gaśnie już samym tarciem. */
function untilCoast(creature) {
  const { rig, axisLength } = creature;
  let free = 0;
  for (let steps = 0; steps < 3000 && free < 2; steps += 1) {
    const vx = rig.anchor.velocityX();
    const vy = rig.anchor.velocityY();
    creature.step();
    const moving = rig.anchor.moving() && Math.hypot(vx, vy) > 0;
    const glide = Math.hypot(rig.anchor.velocityX() - vx * DECAY, rig.anchor.velocityY() - vy * DECAY) < 1e-12 * axisLength;
    free = moving && glide ? free + 1 : 0;
  }
  assert.equal(free, 2, 'nie było wybiegu po dojściu');
}

/** Dwa stuknięcia przesuwające w prawy bok ciała: stworek sunie w lewo, od punktu po prawej (D-20). */
function pushLeft(creature) {
  const { rig } = creature;
  for (let i = 0; i < 2; i += 1) {
    const hit = rig.poke(rig.chain.positions[6] + 5, rig.chain.positions[7], 40, 'push');
    assert.equal(hit, true, 'stuknięcie chybiło');
  }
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

test('podążanie w rejestrze: bez wskazanego punktu stworek stoi ze wzrokiem wolnym (E6-03)', () => {
  assert.ok(BEHAVIORS.some(({ name }) => name === 'follower'));
  const creature = setup();
  creature.frames(30);
  assert.equal(creature.manager.select('follower'), true);
  assert.equal(creature.manager.current(), 'follower');
  creature.frames(180);
  assert.equal(creature.rig.anchor.offsetX(), 0);
  assert.equal(creature.rig.anchor.offsetY(), 0);
  assert.equal(creature.eyes.looks.length, 0, 'bez punktu tryb nie zabiera oczom wzroku');
  assert.deepEqual(creature.errors, []);
});

test('marsz do punktu: stworek staje reachAxes od niego, patrzy na punkt i idzie w rytmie chodu (E6-03)', () => {
  const creature = setup();
  creature.manager.select('follower');
  creature.frames(10);
  const releases = creature.eyes.releases;
  // Zakres kotwicy w tej scenie to ±1,6 osi w poziomie: punkt, do którego da się podejść na reach.
  const target = creature.spot(1.8, 0.2);
  creature.point(target);
  let fastest = 0;
  let frames = 0;
  for (; frames < 600 && (frames < 10 || creature.rig.anchor.moving()); frames += 1) {
    creature.frame();
    fastest = Math.max(fastest, creature.speed());
  }
  const gap = creature.gap(target);
  assert.ok(Math.abs(gap - SETTINGS.reachAxes) <= 2 * WALK.arriveAxes, `stoi ${gap.toFixed(3)} osi od punktu`);
  assert.ok(fastest > 0.5 * SETTINGS.speedAxes, `marsz za wolny: ${fastest.toFixed(2)} osi/s`);
  assert.ok(fastest <= SETTINGS.speedAxes * (1 + WALK.strideDepth) + 1e-9, `marsz za szybki: ${fastest.toFixed(2)} osi/s`);
  assert.ok(frames / 60 < 4, `droga 1,5 osi trwała ${(frames / 60).toFixed(1)} s`);
  // Wzrok: w marszu i na postoju — na punkcie.
  assert.ok(creature.eyes.looks.length > 0);
  for (const [x, y] of creature.eyes.looks) assert.deepEqual([x, y], [target.x, target.y]);
  const looks = creature.eyes.looks.length;
  creature.frames(60);
  assert.ok(creature.eyes.looks.length > looks, 'na postoju stworek dalej patrzy na punkt');
  assert.equal(creature.eyes.releases, releases, 'wzrok puszczony w marszu albo w wybiegu');
  assert.equal(creature.speed(), 0, 'na postoju stoi');
  assert.deepEqual(creature.errors, []);
});

test('próg ruszania: drobny ruch punktu nie rusza stworka, dalszy tak (E6-03)', () => {
  const creature = setup();
  creature.manager.select('follower');
  creature.point(creature.spot(-1.2, 0));
  untilStill(creature);
  const [x0, y0] = [creature.rig.anchor.offsetX(), creature.rig.anchor.offsetY()];
  // Punkt odchodzi o mniej niż startAxes: stworek stoi.
  creature.point(creature.spot(-1.2 - 0.8 * SETTINGS.startAxes, 0));
  creature.frames(120);
  assert.deepEqual([creature.rig.anchor.offsetX(), creature.rig.anchor.offsetY()], [x0, y0]);
  // Dalej niż reach + start: rusza i znowu staje obok.
  const far = creature.spot(-1.2 - 3 * SETTINGS.startAxes, 0);
  creature.point(far);
  creature.frames(5);
  assert.ok(creature.rig.anchor.moving(), 'stworek nie ruszył za punktem');
  untilStill(creature);
  assert.ok(Math.abs(creature.gap(far) - SETTINGS.reachAxes) <= 2 * WALK.arriveAxes, `stoi ${creature.gap(far).toFixed(3)} osi od punktu`);
});

test('puszczenie wejścia: stworek dochodzi do ostatniego punktu i zwalnia wzrok — stuknięcie „chodź tu” (E6-03)', () => {
  const creature = setup();
  creature.manager.select('follower');
  const target = creature.spot(-1.5, -0.1);
  creature.point(target);
  creature.frames(2);
  const releases = creature.eyes.releases;
  creature.manager.input('point', null);
  untilStill(creature);
  const gap = creature.gap(target);
  assert.ok(Math.abs(gap - SETTINGS.reachAxes) <= 2 * WALK.arriveAxes, `stoi ${gap.toFixed(3)} osi od ostatniego punktu`);
  const looks = creature.eyes.looks.length;
  creature.frames(60);
  assert.equal(creature.eyes.releases, releases + 1, 'wzrok nie wrócił do stworka po dojściu');
  assert.equal(creature.eyes.looks.length, looks, 'bez wejścia stworek nie wpatruje się dalej w punkt');
  assert.equal(creature.speed(), 0);
});

test('punkt poza zasięgiem kotwicy: stworek idzie do brzegu zakresu i stamtąd patrzy, bez dreptania (E6-03)', () => {
  const creature = setup();
  creature.manager.select('follower');
  const { limits } = creature.rig.anchor;
  const target = creature.spot(30, 0);
  creature.point(target);
  untilStill(creature);
  const x = creature.rig.anchor.offsetX();
  assert.ok(limits.highX - x >= 0.5 * WALK.edgeInsetAxes * creature.axisLength, 'stworek podszedł pod ścianę');
  assert.ok(limits.highX - x <= 2 * WALK.edgeInsetAxes * creature.axisLength, `stworek stanął ${((limits.highX - x) / creature.axisLength).toFixed(3)} osi przed brzegiem`);
  // Dalej stoi — punkt wciąż daleko, ale dalej iść się nie da.
  creature.frames(120);
  assert.equal(creature.rig.anchor.offsetX(), x);
  assert.equal(creature.rig.anchor.moving(), false);
  assert.deepEqual(creature.eyes.looks.at(-1), [target.x, target.y]);
});

test('punkt podszedł w czasie marszu: stworek staje od razu, bez ślizgu przez punkt (E6-03)', () => {
  const creature = setup();
  creature.manager.select('follower');
  creature.point(creature.spot(2.5, 0));
  for (let frame = 0; frame < 300 && creature.speed() < 0.7 * SETTINGS.speedAxes; frame += 1) creature.frame();
  const speed = creature.speed();
  assert.ok(speed >= 0.7 * SETTINGS.speedAxes, `stworek nie rozpędził się (${speed.toFixed(2)} osi/s)`);
  const x0 = creature.rig.anchor.offsetX();
  // Punkt w środku stworka: nie ma dokąd iść — ster kasuje ślizg z pełnym przyspieszeniem.
  const center = creature.spot(x0 / creature.axisLength, 0);
  creature.point(center);
  let previous = creature.speed();
  let steps = 0;
  for (; steps < 200 && creature.rig.anchor.moving(); steps += 1) {
    creature.step();
    assert.ok(creature.speed() <= previous + 1e-12, `krok ${steps}: stworek przyspieszył w hamowaniu`);
    previous = creature.speed();
  }
  assert.equal(creature.rig.anchor.moving(), false, 'stworek nie stanął');
  const travel = (creature.rig.anchor.offsetX() - x0) / creature.axisLength;
  // Droga z przyspieszeniem steru: najwyżej v²/(2·accel) — tarcie tylko ją skraca. Hamulec dojścia
  // (v²/(2·brake)) i sam ślizg (v/μ) dałyby kilka razy więcej.
  const braking = (speed * speed) / (2 * WALK.accelAxes);
  assert.ok(travel > 0, 'stworek zawrócił');
  assert.ok(travel <= braking, `po zatrzymaniu przejechał ${travel.toFixed(3)} osi (przyspieszenie steru ${braking.toFixed(3)})`);
  assert.ok(steps * STEP_S <= speed / WALK.accelAxes + STEP_S, `hamował ${(steps * STEP_S).toFixed(3)} s`);
  // Dalej stoi i patrzy na punkt.
  creature.frames(60);
  assert.equal(creature.rig.anchor.moving(), false);
  assert.deepEqual(creature.eyes.looks.at(-1), [center.x, center.y]);
  // Po zatrzymaniu zwykły postój: punkt, który odszedł mniej niż reach + start, nie rusza stworka.
  const x1 = creature.rig.anchor.offsetX();
  creature.point(creature.spot(x1 / creature.axisLength + SETTINGS.reachAxes + 0.5 * SETTINGS.startAxes, 0));
  creature.frames(60);
  assert.equal(creature.rig.anchor.offsetX(), x1, 'po zatrzymaniu stworek drepcze za drobnym ruchem punktu');
  assert.deepEqual(creature.errors, []);
});

test('szturchnięcie w marszu: ster puszczony, ślizg bez sterowania, potem znowu za punktem (E6-03)', () => {
  const creature = setup();
  creature.manager.select('follower');
  const target = creature.spot(1.6, 0);
  creature.point(target);
  for (let frame = 0; frame < 300 && creature.speed() < 0.4; frame += 1) creature.frame();
  const { rig } = creature;
  // Stuknięcie przesuwające w ciało z boku: odpycha stworka wstecz (D-20).
  const hit = rig.poke(rig.chain.positions[6] + 5, rig.chain.positions[7], 40, 'push');
  assert.equal(hit, true, 'stuknięcie chybiło');
  creature.step(); // krok, w którym tryb widzi obcą prędkość
  assertFreeGlide(creature, 20, 'po szturchnięciu');
  glideOutThenFollow(creature, 'po szturchnięciu');
  untilStill(creature);
  assert.ok(Math.abs(creature.gap(target) - SETTINGS.reachAxes) <= 2 * WALK.arriveAxes, `stoi ${creature.gap(target).toFixed(3)} osi od punktu`);
  assert.deepEqual(creature.errors, []);
});

test('szturchnięcie na postoju: ślizg gaśnie sam, dopiero potem stworek wraca do punktu (E6-03)', () => {
  const creature = setup();
  creature.manager.select('follower');
  const target = creature.spot(1, 0);
  creature.point(target);
  untilStill(creature);
  creature.frames(30);
  pushLeft(creature);
  assertGlideToStop(creature, 'na postoju');
  assert.ok(creature.gap(target) > SETTINGS.reachAxes + SETTINGS.startAxes, `ślizg za krótki na test: ${creature.gap(target).toFixed(3)} osi`);
  creature.frames(5);
  assert.ok(creature.rig.anchor.moving(), 'po ślizgu stworek nie wrócił do punktu');
  untilStill(creature);
  assert.ok(Math.abs(creature.gap(target) - SETTINGS.reachAxes) <= 2 * WALK.arriveAxes, `stoi ${creature.gap(target).toFixed(3)} osi od punktu`);
});

test('szturchnięcie w wybiegu po dojściu: ster pilnujący wybiegu puszcza ślizg (E6-03)', () => {
  const creature = setup();
  creature.manager.select('follower');
  creature.point(creature.spot(1.2, 0));
  untilCoast(creature);
  pushLeft(creature);
  assertGlideToStop(creature, 'w wybiegu');
  creature.frames(5);
  assert.ok(creature.rig.anchor.moving(), 'po ślizgu stworek nie wrócił do punktu');
});

test('wybieg po dojściu jest własny: wzrok zostaje na punkcie, a punkt, który odszedł, rusza stworka od razu (E6-03)', () => {
  const creature = setup();
  creature.manager.select('follower');
  const releases = creature.eyes.releases;
  creature.point(creature.spot(1.2, 0));
  untilCoast(creature);
  assert.equal(creature.eyes.releases, releases, 'wybieg po dojściu zwolnił wzrok jak obcy ślizg');
  // Punkt odchodzi daleko w drugą stronę: stworek zawraca w tym samym kroku, bez czekania na koniec wybiegu.
  const back = creature.spot(-1.2, 0);
  creature.point(back);
  const vx = creature.rig.anchor.velocityX();
  creature.step();
  assert.ok(creature.rig.anchor.velocityX() < vx * DECAY - 1e-9 * creature.axisLength, 'stworek czekał na koniec wybiegu');
  untilStill(creature);
  assert.ok(Math.abs(creature.gap(back) - SETTINGS.reachAxes) <= 2 * WALK.arriveAxes, `stoi ${creature.gap(back).toFixed(3)} osi od punktu`);
  assert.equal(creature.eyes.releases, releases);
});

test('wejście w tryb w ruchu: najpierw ślizg z poprzedniego trybu gaśnie sam, potem marsz za punktem (E6-03)', () => {
  const creature = setup();
  creature.manager.select('explorer');
  for (let frame = 0; frame < 600 && creature.speed() < 0.3; frame += 1) creature.frame();
  assert.ok(creature.speed() >= 0.3, 'odkrywca nie ruszył');
  const target = creature.spot(-1.8, 0);
  creature.point(target);
  creature.manager.select('follower');
  creature.step();
  assertFreeGlide(creature, 20, 'po przełączeniu');
  glideOutThenFollow(creature, 'po przełączeniu');
  untilStill(creature);
  assert.ok(Math.abs(creature.gap(target) - SETTINGS.reachAxes) <= 2 * WALK.arriveAxes, `stoi ${creature.gap(target).toFixed(3)} osi od punktu`);
  assert.deepEqual(creature.errors, []);
});

test('powtarzalność, a po wyjściu z trybu ślizg bez sterowania (E6-03)', () => {
  const run = () => {
    const creature = setup({ seed: 7 });
    creature.manager.select('follower');
    const trace = [];
    const spots = [creature.spot(1.8, 0.2), creature.spot(-1, -0.2), creature.spot(0.4, 0.1)];
    for (const spot of spots) {
      creature.point(spot);
      for (let frame = 0; frame < 90; frame += 1) {
        creature.frame();
        trace.push(creature.rig.anchor.offsetX(), creature.rig.anchor.offsetY());
      }
    }
    return { creature, trace };
  };
  const first = run();
  const second = run();
  assert.deepEqual(first.trace, second.trace);
  const { creature } = first;
  creature.point(creature.spot(-2.5, 0));
  for (let frame = 0; frame < 300 && creature.speed() < 0.4; frame += 1) creature.frame();
  creature.manager.select('idle');
  assertFreeGlide(creature, 20, 'po wyjściu z trybu');
});
