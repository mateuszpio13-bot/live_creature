// Testy imprezy (K-4, E6-04) na prawdziwym rig-u: tryb w rejestrze z przyciszonym falowaniem
// i oddechem i z kotwicą w miejscu, takt (przysiad na każde uderzenie, najgłębiej przy uderzeniu,
// akcent co beatsPerBar), squash & stretch z fizyki razem z pulsem grubości, wychylenie na przemian
// i wzrok w jego stronę, rozkręcanie od pozy spoczynkowej, waga przejścia, szturchnięcie przesuwające
// w tańcu (taniec w nowym miejscu), wyjście z trybu i powtarzalność.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDrawing } from '../../src/creature/creature-parser.js';
import { createRig } from '../../src/creature/rig.js';
import { createBehaviorManager } from '../../src/creature/animation/behavior-manager.js';
import { BEHAVIORS } from '../../src/creature/animation/behaviors/registry.js';
import { PARTY } from '../../src/creature/animation/behaviors/party.js';
import { CREATURE_CONFIG } from '../../src/creature/creature-config.js';

const FRAME_MS = 1000 / 60;
const STEP_MS = CREATURE_CONFIG.physics.stepMs;
const SETTINGS = CREATURE_CONFIG.party;
const BEAT_S = 60 / SETTINGS.tempoBpm;
// Takt testy mierzą przez dwa takty po rozkręceniu tańca.
const FIRST_BEAT = SETTINGS.startBeats;
const BEATS = 2 * SETTINGS.beatsPerBar;
// Scena szeroka jak ekran laptopa obok pionowej kartki (jak w testach odkrywcy).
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

function accentOf(beat) {
  return beat % SETTINGS.beatsPerBar === 0 ? SETTINGS.accent : 1;
}

/**
 * Taniec trybu wołanego wprost, z wybraną wagą przejścia, krok po kroku fizyki przez `beats`
 * uderzeń. Falowanie i oddech rig-a wyłączone, a grubość trybu idzie do rig-a bez mieszania — ciało
 * rusza tylko taniec. Zapis po każdym kroku: czas, przesunięcie głowy od pozy spoczynkowej wzdłuż osi
 * (ku ogonowi) i w poprzek (wzdłuż axis.norm) w osiach, grubość trybu, szerokość ciała w połowie
 * osi względem rysunku i ostatnie spojrzenie (punkt i głowa w chwili wywołania lookAt).
 */
function dance(weight = 1, beats = FIRST_BEAT + BEATS + 1) {
  const description = describeBody();
  const rig = createRig(description);
  rig.controls.sway = 0;
  rig.controls.breath = 0;
  const { positions, velocities, restPose, count } = rig.chain;
  let look = null;
  const body = Object.freeze({
    chain: Object.freeze({ count, positions, velocities }),
    masses: Object.freeze(Array.from(description.spineMasses)),
    axis: Object.freeze({ ...description.axis }),
    anchor: rig.anchor,
    time: rig.time,
    random: () => 0.5,
    lookAt(x, y) {
      look = { x, y, headX: positions[0], headY: positions[1] };
    },
    lookAhead() {
      look = null;
    },
    input: () => null,
  });
  const instance = PARTY.create(body, CREATURE_CONFIG);
  instance.enter();
  const { length, dirX, dirY, normX, normY } = description.axis;
  const target = { x: 0, y: 0 };
  const trace = [];
  const steps = Math.round((beats * BEAT_S * 1000) / STEP_MS);
  for (let step = 0; step < steps; step += 1) {
    rig.update(STEP_MS, (dt) => {
      instance.update(dt, weight);
      rig.controls.girth.set(instance.girth);
    });
    const dx = positions[0] - restPose[0];
    const dy = positions[1] - restPose[1];
    rig.locate(0.5, 0.1 * length, target);
    const leftX = target.x;
    const leftY = target.y;
    rig.locate(0.5, -0.1 * length, target);
    trace.push({
      t: rig.time(),
      along: (dx * dirX + dy * dirY) / length,
      across: (dx * normX + dy * normY) / length,
      girth: instance.girth[0],
      width: Math.hypot(leftX - target.x, leftY - target.y) / (0.2 * length),
      look,
    });
  }
  return { trace, rig, instance, description };
}

/** Zapis najbliższy chwili t. */
function at(trace, t) {
  let best = trace[0];
  for (const record of trace) if (Math.abs(record.t - t) < Math.abs(best.t - t)) best = record;
  return best;
}

/** Atrapa oczu: liczba spojrzeń na punkt i zwolnień wzroku. */
function spyEyes() {
  const eyes = {
    looks: 0,
    releases: 0,
    lookAt() {
      eyes.looks += 1;
    },
    lookAhead() {
      eyes.releases += 1;
    },
  };
  return eyes;
}

/** Stworek z menedżerem i prawdziwym rejestrem w szerokiej scenie. */
function setup() {
  const description = describeBody();
  const rig = createRig(description);
  rig.setBounds(...WIDE);
  const eyes = spyEyes();
  const errors = [];
  const manager = createBehaviorManager({
    rig,
    eyes,
    description,
    behaviors: BEHAVIORS,
    random: () => 0.5,
    log: { error: (context, detail) => errors.push(`${context}: ${detail?.message ?? detail}`) },
  });
  return {
    rig,
    manager,
    eyes,
    errors,
    description,
    axisLength: description.axis.length,
    frame: () => rig.update(FRAME_MS, manager.step),
    offset: () => [rig.anchor.offsetX(), rig.anchor.offsetY()],
  };
}

/** Wychylenie głowy od bieżącej pozy spoczynkowej (wzdłuż axis.norm) w osiach. */
function lean(creature) {
  const { positions, restPose } = creature.rig.chain;
  const { normX, normY, length } = creature.description.axis;
  return ((positions[0] - restPose[0]) * normX + (positions[1] - restPose[1]) * normY) / length;
}

test('impreza w rejestrze: menedżer wybiera „party”, falowanie i oddech przycicha do poziomów trybu, kotwica stoi (E6-04)', () => {
  assert.ok(BEHAVIORS.some(({ name }) => name === 'party'));
  const creature = setup();
  for (let frame = 0; frame < 30; frame += 1) creature.frame();
  assert.equal(creature.manager.select('party'), true);
  assert.equal(creature.manager.current(), 'party');
  for (let frame = 0; frame < 480; frame += 1) {
    creature.frame();
    assert.equal(creature.rig.anchor.moving(), false, `klatka ${frame}: kotwica sunie`);
  }
  assert.deepEqual(creature.offset(), [0, 0]);
  const { controls } = creature.rig;
  assert.equal(controls.sway, SETTINGS.sway);
  assert.equal(controls.breath, SETTINGS.breath);
  assert.ok(creature.eyes.looks > 0, 'tryb nie kieruje wzroku');
  assert.deepEqual(creature.errors, []);
});

test('takt: przysiad na każde uderzenie — najgłębiej przy uderzeniu, co beatsPerBar uderzeń głębiej (akcent) (E6-04)', () => {
  const { trace } = dance();
  const accented = [];
  const plain = [];
  for (let beat = FIRST_BEAT; beat < FIRST_BEAT + BEATS; beat += 1) {
    const around = trace.filter(({ t }) => Math.abs(t - beat * BEAT_S) <= BEAT_S / 2);
    const deepest = around.reduce((a, record) => (record.along > a.along ? record : a));
    const offBeat = deepest.t / BEAT_S - beat;
    assert.ok(Math.abs(offBeat) <= 0.1, `uderzenie ${beat}: najgłębiej ${offBeat.toFixed(3)} uderzenia od uderzenia`);
    // Głowa schodzi ku ogonowi na zadaną głębokość; sprężyny strukturalne, których tryb nie
    // kompensuje, odbierają jej trochę (pomiar: 0,80–0,90 zadanej).
    const share = deepest.along / (SETTINGS.dipAxes * accentOf(beat));
    assert.ok(share >= 0.75 && share <= 1.05, `uderzenie ${beat}: przysiad ${(100 * deepest.along).toFixed(2)}% osi, ${share.toFixed(2)} zadanego`);
    (accentOf(beat) > 1 ? accented : plain).push(deepest.along);
  }
  assert.equal(accented.length, 2);
  assert.ok(
    Math.min(...accented) >= 1.25 * Math.max(...plain),
    `akcent ${Math.min(...accented).toFixed(4)} przy zwykłym ${Math.max(...plain).toFixed(4)} osi`,
  );
});

test('squash & stretch z fizyki: na uderzeniu ciało ściska się i grubieje ponad puls grubości trybu, po przysiadzie odbija cieńsze (E6-04)', () => {
  const { trace } = dance();
  for (let beat = FIRST_BEAT; beat < FIRST_BEAT + BEATS; beat += 1) {
    const hit = at(trace, beat * BEAT_S);
    const puff = 1 + SETTINGS.puff * accentOf(beat);
    assert.ok(Math.abs(hit.girth - puff) <= 0.005, `uderzenie ${beat}: puls grubości ${hit.girth.toFixed(4)}, oczekiwany ${puff}`);
    // Ściśnięte odcinki dokładają squash ponad mnożnik trybu (pomiar: 7–9%).
    assert.ok(hit.width >= puff + 0.03, `uderzenie ${beat}: szerokość ${hit.width.toFixed(3)} przy pulsie ${puff}`);
    // Szczyt: puls zgasł, a sprężyny strukturalne odbiły ciało ponad pozę spoczynkową (pomiar: 0,95–0,96).
    const top = at(trace, (beat + 1 - SETTINGS.dipFraction) * BEAT_S);
    assert.ok(Math.abs(top.girth - 1) <= 0.005, `uderzenie ${beat}: puls na szczycie ${top.girth.toFixed(4)}`);
    assert.ok(top.width < 1, `uderzenie ${beat}: szerokość na szczycie ${top.width.toFixed(3)}`);
  }
});

test('wychylenie: na przemian w obie strony, skrajnie na uderzeniach o leanAxes, przez środek w połowie uderzenia; wzrok w stronę wychylenia (E6-04)', () => {
  const { trace, description } = dance();
  const { length, dirX, dirY, normX, normY } = description.axis;
  let previous = 0;
  for (let beat = FIRST_BEAT; beat < FIRST_BEAT + BEATS; beat += 1) {
    const hit = at(trace, beat * BEAT_S);
    const share = Math.abs(hit.across) / SETTINGS.leanAxes;
    assert.ok(share >= 0.9 && share <= 1.1, `uderzenie ${beat}: wychylenie ${(100 * hit.across).toFixed(2)}% osi`);
    if (previous !== 0) assert.equal(Math.sign(hit.across), -previous, `uderzenie ${beat}: ta sama strona co poprzednio`);
    previous = Math.sign(hit.across);
    const middle = at(trace, (beat + 0.5) * BEAT_S);
    assert.ok(Math.abs(middle.across) <= 0.25 * SETTINGS.leanAxes, `uderzenie ${beat}: w połowie ${(100 * middle.across).toFixed(2)}% osi`);
  }
  // Wzrok: punkt dokładnie z boku głowy, nie dalej niż gazeAxes, po stronie wychylenia.
  let checked = 0;
  for (const record of trace) {
    assert.ok(record.look !== null, 'tryb nie kieruje wzroku');
    const dx = record.look.x - record.look.headX;
    const dy = record.look.y - record.look.headY;
    const side = (dx * normX + dy * normY) / length;
    assert.ok(Math.abs((dx * dirX + dy * dirY) / length) < 1e-9, 'spojrzenie nie jest w bok od głowy');
    assert.ok(Math.abs(side) <= SETTINGS.gazeAxes + 1e-9, `spojrzenie ${side.toFixed(3)} osi w bok`);
    if (record.t >= FIRST_BEAT * BEAT_S && Math.abs(record.across) >= 0.5 * SETTINGS.leanAxes) {
      assert.equal(Math.sign(side), Math.sign(record.across), `t ${record.t.toFixed(3)} s: wzrok w drugą stronę niż wychylenie`);
      checked += 1;
    }
  }
  assert.ok(checked > 100, `sprawdzonych spojrzeń ${checked}`);
});

test('rozkręcanie: taniec zaczyna się w pozie spoczynkowej — w pierwszym uderzeniu ruch ledwie widoczny; ponowne wejście zaczyna od zera (E6-04)', () => {
  const { trace, instance } = dance();
  const first = trace.filter(({ t }) => t <= BEAT_S);
  const side = Math.max(...first.map(({ across }) => Math.abs(across)));
  const dip = Math.max(...first.map(({ along }) => Math.abs(along)));
  const puff = Math.max(...first.map(({ girth }) => girth - 1));
  // Pomiar: 0,10 wychylenia i 0,09 przysiadu z pełnego tańca.
  assert.ok(side <= 0.15 * SETTINGS.leanAxes, `wychylenie w pierwszym uderzeniu ${(100 * side).toFixed(2)}% osi`);
  assert.ok(dip <= 0.15 * SETTINGS.dipAxes, `przysiad w pierwszym uderzeniu ${(100 * dip).toFixed(2)}% osi`);
  assert.ok(puff <= 0.15 * SETTINGS.puff, `puls grubości w pierwszym uderzeniu ${puff.toFixed(4)}`);
  assert.ok(trace[0].t > 0 && Math.abs(trace[0].across) < 1e-6 && Math.abs(trace[0].along) < 1e-6, 'pierwszy krok rusza ciało');
  // Ponowne wejście: grubość wraca do rysunku i rośnie znowu od zera.
  instance.enter();
  assert.ok(instance.girth.every((value) => value === 1));
  instance.update(STEP_MS / 1000, 1);
  assert.ok(instance.girth.every((value) => Math.abs(value - 1) < 1e-6), `grubość po ponownym wejściu ${instance.girth[0]}`);
});

test('waga przejścia skaluje siły: przy wadze 0 ciało stoi w pozie spoczynkowej, przy 0,5 tańczy o połowę płycej (E6-04)', () => {
  const beats = FIRST_BEAT + SETTINGS.beatsPerBar;
  const still = dance(0, beats);
  assert.ok(
    still.trace.every(({ along, across }) => along === 0 && across === 0),
    'ciało ruszyło przy wadze 0',
  );
  const full = dance(1, beats).trace;
  const half = dance(0.5, beats).trace;
  let worst = 0;
  for (let i = 0; i < full.length; i += 1) {
    // Pomiar: najwyżej 0,019 od połowy — geometria sprężyn strukturalnych nie jest całkiem liniowa.
    if (Math.abs(full[i].across) > 0.01) worst = Math.max(worst, Math.abs(half[i].across / full[i].across - 0.5));
    if (Math.abs(full[i].along) > 0.01) worst = Math.max(worst, Math.abs(half[i].along / full[i].along - 0.5));
  }
  assert.ok(worst <= 0.03, `waga 0,5: odchyłka od połowy tańca ${worst.toFixed(4)}`);
});

test('odruchy wygrywają: szturchnięcie przesuwające w tańcu — stworek sunie, staje i tańczy dalej w nowym miejscu, w tym samym takcie (E6-04, K-4)', () => {
  const creature = setup();
  const { rig, axisLength } = creature;
  creature.manager.select('party');
  const start = rig.time();
  for (let frame = 0; frame < 300; frame += 1) creature.frame();
  // Stuknięcie przesuwające w ciało z boku (D-20).
  const hit = rig.poke(rig.chain.positions[6] + 5, rig.chain.positions[7], 40, 'push');
  assert.equal(hit, true, 'stuknięcie chybiło');
  let frames = 0;
  while (rig.anchor.moving() && frames < 300) {
    creature.frame();
    frames += 1;
  }
  assert.equal(rig.anchor.moving(), false, 'stworek nie stanął po szturchnięciu');
  const moved = Math.hypot(...creature.offset()) / axisLength;
  assert.ok(moved >= 0.1, `szturchnięcie przesunęło stworka o ${moved.toFixed(3)} osi`);
  const place = creature.offset();
  // Dwa uderzenia na uspokojenie odskoku, potem wychylenie na kolejnych uderzeniach — wokół nowego miejsca.
  const settleUntil = rig.time() + 2 * BEAT_S;
  while (rig.time() < settleUntil) creature.frame();
  let beat = Math.ceil((rig.time() - start) / BEAT_S);
  let previous = 0;
  for (let n = 0; n < SETTINGS.beatsPerBar; n += 1, beat += 1) {
    while (rig.time() - start + FRAME_MS / 2000 < beat * BEAT_S) creature.frame();
    const share = Math.abs(lean(creature)) / SETTINGS.leanAxes;
    assert.ok(share >= 0.85 && share <= 1.15, `uderzenie ${beat} po szturchnięciu: wychylenie ${(100 * lean(creature)).toFixed(2)}% osi`);
    if (previous !== 0) assert.equal(Math.sign(lean(creature)), -previous, `uderzenie ${beat}: ta sama strona co poprzednio`);
    previous = Math.sign(lean(creature));
  }
  assert.deepEqual(creature.offset(), place, 'tryb ruszył kotwicę');
  assert.deepEqual(creature.errors, []);
});

test('po wyjściu z trybu sił tańca nie ma: ciało wraca do pozy spoczynkowej, grubość do rysunku; te same wejścia — ten sam taniec (E6-04)', () => {
  const runs = [setup(), setup()];
  for (const creature of runs) {
    creature.manager.select('party');
    for (let frame = 0; frame < 330; frame += 1) creature.frame();
  }
  assert.deepEqual(Array.from(runs[0].rig.chain.positions), Array.from(runs[1].rig.chain.positions));
  const [creature] = runs;
  const { rig, axisLength } = creature;
  creature.manager.select('idle');
  for (let frame = 0; frame < 240; frame += 1) creature.frame();
  assert.ok(rig.controls.girth.every((value) => value === 1), 'grubość nie wróciła do rysunku');
  assert.equal(rig.controls.sway, 1);
  assert.equal(rig.controls.breath, 1);
  // Zostaje samo falowanie spoczynku (pomiar E6-04: głowa do 0,7% osi).
  const { positions, restPose, count } = rig.chain;
  let offset = 0;
  for (let i = 0; i < count; i += 1) {
    offset = Math.max(offset, Math.hypot(positions[2 * i] - restPose[2 * i], positions[2 * i + 1] - restPose[2 * i + 1]));
  }
  assert.ok(offset / axisLength <= 0.02, `po wyjściu ciało ${(offset / axisLength).toFixed(4)} osi od pozy spoczynkowej`);
  assert.deepEqual(creature.offset(), [0, 0]);
  assert.deepEqual(creature.errors, []);
});
