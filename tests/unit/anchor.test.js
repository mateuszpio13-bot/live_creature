// Testy ruchomej kotwicy (E6-00, D-20): spoczynek bez zapisów, droga i kierunek ślizgu, przesunięcie
// całego rysunku bez obrotu, limit prędkości, zakres z granic sceny (zawsze z miejscem z rysunku),
// odbicie od brzegu, przycięcie po zmniejszeniu sceny, odrzucanie wartości nieskończonych, odczyt
// prędkości i zakresu dla zachowań (K-4, zakres tylko do odczytu), łagodny start małymi kopnięciami.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAnchor } from '../../src/creature/physics/anchor.js';

const DT = 0.008;
// Rysunek: kręgosłup z trzech węzłów, ramka tuszu 100…300 × 100…200.
const SPINE = [100, 150, 200, 150, 300, 150];
const FRAME = Object.freeze({ minX: 100, minY: 100, maxX: 300, maxY: 200 });
const OPTIONS = Object.freeze({ friction: 3, restitution: 0.35, maxSpeed: 1000, stopSpeed: 1, margin: 10 });

function make(options = OPTIONS) {
  const chain = { restPose: Float64Array.from(SPINE) };
  return { chain, anchor: createAnchor(chain, FRAME, options) };
}

/** Kroki aż do zatrzymania ślizgu (najwyżej 60 s). */
function settle(anchor) {
  for (let i = 0; i < 7500 && anchor.moving(); i += 1) anchor.step(DT);
}

test('w spoczynku kotwica niczego nie pisze: poza spoczynkowa to rysunek', () => {
  const { chain, anchor } = make();
  for (let i = 0; i < 1000; i += 1) anchor.step(DT);
  assert.deepEqual(Array.from(chain.restPose), SPINE);
  assert.equal(anchor.moving(), false);
});

test('ślizg: droga prędkość/tarcie w kierunku stuknięcia, cały rysunek przesunięty o to samo', () => {
  const { chain, anchor } = make();
  assert.equal(anchor.kick(240, -180), true); // 300 j./s pod kątem
  settle(anchor);
  assert.equal(anchor.moving(), false, 'ślizg staje');
  const distance = Math.hypot(anchor.offsetX(), anchor.offsetY());
  // Tarcie 1/(1+μ·dt) przed ruchem daje drogę dokładnie v/μ — minus ogon poniżej prędkości zatrzymania.
  const expected = 300 / 3;
  assert.ok(Math.abs(distance - expected) < 0.01 * expected, `droga ${distance}, oczekiwana ~${expected}`);
  assert.ok(Math.abs(anchor.offsetY() / anchor.offsetX() + 0.75) < 1e-12, 'kierunek stuknięcia');
  for (let i = 0; i < SPINE.length; i += 2) {
    assert.ok(Math.abs(chain.restPose[i] - SPINE[i] - anchor.offsetX()) < 1e-9, `x węzła ${i / 2}`);
    assert.ok(Math.abs(chain.restPose[i + 1] - SPINE[i + 1] - anchor.offsetY()) < 1e-9, `y węzła ${i / 2}`);
  }
});

test('limit prędkości: seria stuknięć w jedną stronę nie przekracza maxSpeed', () => {
  const { anchor } = make();
  anchor.kick(800, 0);
  anchor.kick(800, 0);
  anchor.kick(5000, 0);
  anchor.step(DT);
  assert.ok(anchor.offsetX() <= 1000 * DT + 1e-9, `w pierwszym kroku ${anchor.offsetX()}`);
});

test('granice sceny: zakres z ramki tuszu i zapasu, z odbiciem od brzegu', () => {
  // Słabe tarcie: droga 1000 / 0,5 = 2000 j. — ślizg na pewno dojeżdża do brzegu.
  const { anchor } = make({ ...OPTIONS, friction: 0.5 });
  assert.equal(anchor.setBounds(0, 0, 1000, 500), true);
  // Zakres x: od 0 + 10 − 100 = −90 do 1000 − 10 − 300 = 690; y: od −90 do 500 − 10 − 200 = 290.
  let farthest = 0;
  let bounced = false;
  anchor.kick(1000, 0);
  for (let i = 0; i < 2000; i += 1) {
    const before = anchor.offsetX();
    anchor.step(DT);
    farthest = Math.max(farthest, anchor.offsetX());
    if (before === 690 && anchor.offsetX() < 690) bounced = true;
  }
  assert.equal(farthest, 690, 'brzeg z zapasem');
  assert.ok(bounced, 'odbicie od brzegu');
  anchor.kick(0, -1000);
  settle(anchor);
  assert.ok(anchor.offsetY() >= -90, `górny brzeg: ${anchor.offsetY()}`);
});

test('scena mniejsza od stworka: zakres to samo miejsce z rysunku — stworek zostaje', () => {
  const { chain, anchor } = make();
  assert.equal(anchor.setBounds(150, 120, 250, 180), true);
  anchor.kick(1000, 1000);
  settle(anchor);
  assert.equal(anchor.offsetX(), 0);
  assert.equal(anchor.offsetY(), 0);
  assert.deepEqual(Array.from(chain.restPose), SPINE);
});

test('zmniejszona scena przycina przesunięcie i gasi ślizg w tej osi', () => {
  const { chain, anchor } = make();
  anchor.setBounds(0, 0, 2000, 500);
  anchor.kick(1000, 0);
  for (let i = 0; i < 150; i += 1) anchor.step(DT);
  assert.ok(anchor.offsetX() > 300 && anchor.moving(), `stworek odjechał i jeszcze sunie: ${anchor.offsetX()}`);
  // Okno zwężone: zakres x kończy się na 600 − 10 − 300 = 290.
  assert.equal(anchor.setBounds(0, 0, 600, 500), true);
  assert.equal(anchor.offsetX(), 290);
  assert.equal(chain.restPose[0], SPINE[0] + 290, 'poza spoczynkowa poszła za przycięciem');
  assert.equal(anchor.moving(), false, 'ślizg w stronę brzegu przepadł');
});

test('wartości nieskończone są odrzucane — stan i granice bez zmian', () => {
  const { chain, anchor } = make();
  for (const [vx, vy] of [
    [Number.NaN, 0],
    [0, Infinity],
    [-Infinity, 5],
  ]) {
    assert.equal(anchor.kick(vx, vy), false, `${vx}, ${vy}`);
  }
  assert.equal(anchor.moving(), false);
  anchor.setBounds(0, 0, 1000, 500);
  assert.equal(anchor.setBounds(Number.NaN, 0, 1000, 500), false);
  assert.equal(anchor.setBounds(0, 0, -Infinity, 500), false);
  assert.equal(anchor.setBounds(0, 0, 50, 500), true, 'zwykła scena');
  assert.equal(anchor.setBounds(500, 0, 100, 500), false, 'odwrócony prostokąt');
  anchor.kick(-1000, 0);
  settle(anchor);
  assert.ok(anchor.offsetX() >= -90 && Number.isFinite(anchor.offsetX()), `granice z ostatniej poprawnej sceny: ${anchor.offsetX()}`);
  assert.ok(chain.restPose.every(Number.isFinite));
});

test('odczyt dla zachowań (K-4): prędkość ślizgu i zakres przesunięcia — jeden obiekt nadpisywany w miejscu', () => {
  const { anchor } = make();
  const { limits } = anchor;
  const unbounded = { lowX: -Infinity, highX: Infinity, lowY: -Infinity, highY: Infinity };
  assert.deepEqual({ ...limits }, unbounded, 'bez sceny zakres jest nieograniczony');
  assert.deepEqual([anchor.velocityX(), anchor.velocityY()], [0, 0]);
  anchor.kick(30, -40);
  assert.deepEqual([anchor.velocityX(), anchor.velocityY()], [30, -40]);
  anchor.step(DT);
  const decay = 1 / (1 + OPTIONS.friction * DT);
  assert.ok(Math.abs(anchor.velocityX() - 30 * decay) < 1e-12, `vx ${anchor.velocityX()}`);
  assert.ok(Math.abs(anchor.velocityY() + 40 * decay) < 1e-12, `vy ${anchor.velocityY()}`);
  anchor.setBounds(0, 0, 1000, 500);
  const bounded = { lowX: -90, highX: 690, lowY: -90, highY: 290 };
  assert.equal(anchor.limits, limits, 'ten sam obiekt — zachowanie trzyma go bez kopiowania');
  assert.deepEqual({ ...limits }, bounded);
  anchor.setBounds(Number.NaN, 0, 1000, 500);
  assert.deepEqual({ ...limits }, bounded, 'błędna scena nie rusza zakresu');
  // Zachowanie tylko czyta: zapis do zakresu (np. zdjęcie ściany) rzuca wyjątek.
  assert.ok(Object.isFrozen(limits));
  assert.throws(() => {
    limits.lowX = -Infinity;
  }, TypeError);
  assert.deepEqual({ ...limits }, bounded);
  settle(anchor);
  assert.deepEqual([anchor.velocityX(), anchor.velocityY()], [0, 0]);
});

test('łagodny start: kopnięcia mniejsze od progu zatrzymania, w każdym kroku, rozpędzają ślizg (K-4)', () => {
  // Zachowanie rusza stworka siłą razy wagą przejścia — na początku przejścia kopnięcie za krok
  // jest dużo mniejsze od stopSpeed. Próg zerował je w tym samym kroku, więc kotwica nie ruszała.
  const { anchor } = make();
  for (let i = 0; i < 100; i += 1) {
    anchor.kick(0.5 * OPTIONS.stopSpeed, 0);
    anchor.step(DT);
  }
  assert.ok(anchor.offsetX() > 5, `przesunięcie ${anchor.offsetX()}`);
  settle(anchor);
  assert.equal(anchor.moving(), false, 'bez kopnięć ślizg gaśnie i staje');
  // Pojedyncze kopnięcie poniżej progu: jeden krok ruchu, potem stop.
  const { anchor: still } = make();
  still.kick(0.5 * OPTIONS.stopSpeed, 0);
  still.step(DT);
  assert.equal(still.moving(), true);
  still.step(DT);
  assert.equal(still.moving(), false);
});

test('ramka grubszego ciała (setFrame, E6-04): zakres maleje od razu, przesunięcie wraca do niego, ślizg w tej osi gaśnie', () => {
  const { chain, anchor } = make();
  anchor.setBounds(0, 0, 1000, 500); // zakres x −90…690, y −90…290
  anchor.kick(1000, 0);
  for (let i = 0; i < 150; i += 1) anchor.step(DT);
  assert.ok(anchor.offsetX() > 300 && anchor.moving(), `stworek odjechał i jeszcze sunie: ${anchor.offsetX()}`);
  // Ramka szersza o 400 w prawo i 30 w górę: zakres x kończy się na 1000 − 10 − 700 = 290,
  // a y zaczyna od 0 + 10 − 70 = −60; z lewej i z dołu bez zmian.
  assert.equal(anchor.setFrame(100, 70, 700, 200), true);
  const { lowX, highX, lowY, highY } = anchor.limits;
  assert.deepEqual([lowX, highX, lowY, highY], [-90, 290, -60, 290]);
  assert.equal(anchor.offsetX(), 290);
  assert.equal(chain.restPose[0], SPINE[0] + 290, 'poza spoczynkowa poszła za przycięciem');
  assert.equal(anchor.moving(), false, 'ślizg w stronę brzegu przepadł');
  // Węższa ramka poszerza zakres, ale niczego nie przesuwa.
  assert.equal(anchor.setFrame(FRAME.minX, FRAME.minY, FRAME.maxX, FRAME.maxY), true);
  assert.equal(anchor.limits.highX, 690);
  assert.equal(anchor.offsetX(), 290);
});

test('ramka bez granic sceny czeka na nie, a błędna ramka jest odrzucana — zakres bez zmian (E6-04)', () => {
  const { chain, anchor } = make();
  assert.equal(anchor.setFrame(0, 0, 400, 300), true);
  assert.equal(anchor.limits.highX, Infinity, 'bez granic sceny zakres nieograniczony');
  anchor.setBounds(0, 0, 1000, 500);
  // Ramka 0…400 × 0…300: zakres x 0…1000 − 10 − 400 = 590, y 0…500 − 10 − 300 = 190 (zawsze z zerem).
  const range = () => [anchor.limits.lowX, anchor.limits.highX, anchor.limits.lowY, anchor.limits.highY];
  assert.deepEqual(range(), [0, 590, 0, 190]);
  for (const box of [
    [Number.NaN, 0, 400, 300],
    [0, 0, Infinity, 300],
    [500, 0, 100, 300],
  ]) {
    assert.equal(anchor.setFrame(...box), false, String(box));
  }
  assert.deepEqual(range(), [0, 590, 0, 190], 'zakres z ostatniej poprawnej ramki');
  assert.deepEqual(Array.from(chain.restPose), SPINE);
});
