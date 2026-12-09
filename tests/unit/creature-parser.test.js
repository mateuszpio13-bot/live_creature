// Testy parsera rysunku (E4-02): oś ciała, przypisanie kresek, kandydaci na oczy.
// Rysunki budowane wprost jako migawki K-1 — parser nie może zakładać niczego o liczbie,
// kolejności ani ciągłości kresek (gumka tnie, cofnięcie starcia zmienia kolejność).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDrawing } from '../../src/creature/creature-parser.js';
import { CREATURE_CONFIG } from '../../src/creature/creature-config.js';

/** Migawka K-1 z podanych kresek (identyfikatory nadawane po kolei, gdy brak). */
function snapshotOf(...strokes) {
  return {
    version: 1,
    width: 1000,
    height: 1000,
    strokes: strokes.map((stroke, i) => ({ id: stroke.id ?? i + 1, lineWidth: 12, ...stroke })),
  };
}

/** Płaska lista punktów odcinka od (x0,y0) do (x1,y1) z n punktami. */
function segment(x0, y0, x1, y1, n = 9) {
  const points = [];
  for (let i = 0; i < n; i += 1) {
    const f = i / (n - 1);
    points.push(x0 + (x1 - x0) * f, y0 + (y1 - y0) * f);
  }
  return points;
}

/** Okrąg z punktów — rysunek „okrągły”, bez wyraźnego kierunku. */
function circle(cx, cy, r, n = 36) {
  const points = [];
  for (let i = 0; i < n; i += 1) {
    const a = (2 * Math.PI * i) / n;
    points.push(cx + r * Math.cos(a), cy + r * Math.sin(a));
  }
  return points;
}

function assertClose(actual, expected, eps, what) {
  assert.ok(Math.abs(actual - expected) <= eps, `${what}: ${actual}, oczekiwano ${expected} ±${eps}`);
}

/** Odtwarza punkt z przypięcia (s, d) — dokładnie tak policzy go rig (D-13). */
function rebuild(axis, s, d) {
  return {
    x: axis.headX + axis.dirX * s * axis.length + axis.normX * d,
    y: axis.headY + axis.dirY * s * axis.length + axis.normY * d,
  };
}

test('pionowy rysunek: oś wzdłuż ciała, głowa u góry, kręgosłup równo od głowy do ogona', () => {
  const body = parseDrawing(snapshotOf({ points: segment(500, 200, 500, 800, 25) }));
  assertClose(body.axis.headX, 500, 1e-6, 'głowa x');
  assertClose(body.axis.headY, 200, 1e-6, 'głowa y');
  assertClose(body.axis.tailY, 800, 1e-6, 'ogon y');
  assertClose(body.axis.length, 600, 1e-6, 'długość osi');
  const nodes = CREATURE_CONFIG.parser.spinePoints;
  assert.equal(body.spine.length, nodes * 2);
  for (let i = 0; i < nodes; i += 1) {
    assertClose(body.spine[2 * i], 500, 1e-6, `węzeł ${i} x`);
    assertClose(body.spine[2 * i + 1], 200 + (600 * i) / (nodes - 1), 1e-6, `węzeł ${i} y`);
  }
});

test('kolejność kresek nie zmienia osi ani przypięć — cofnięcie starcia zmienia kolejność', () => {
  const a = { id: 7, points: segment(480, 150, 520, 500, 13) };
  const b = { id: 8, points: segment(520, 500, 490, 850, 13) };
  const c = { id: 9, points: [500, 300], lineWidth: 8 };
  const first = parseDrawing(snapshotOf(a, b, c));
  const second = parseDrawing(snapshotOf(c, b, a));
  for (const key of ['headX', 'headY', 'tailX', 'tailY', 'length']) {
    assertClose(second.axis[key], first.axis[key], 1e-6, `oś ${key}`);
  }
  for (const stroke of first.strokes) {
    const other = second.strokes.find((s) => s.id === stroke.id);
    assert.ok(other, `kreska ${stroke.id} po przetasowaniu`);
    for (let p = 0; p < stroke.pins.length; p += 1) {
      assertClose(other.pins[p], stroke.pins[p], 1e-6, `pin ${p} kreski ${stroke.id}`);
    }
  }
});

test('rysunek okrągły nie ma wiarygodnego kierunku — oś staje pionowo', () => {
  const blob = parseDrawing(snapshotOf({ points: circle(500, 500, 250) }));
  assert.ok(blob.axis.elongation < CREATURE_CONFIG.parser.minElongation, `wydłużoność ${blob.axis.elongation}`);
  assertClose(Math.abs(blob.axis.dirY), 1, 1e-9, 'kierunek pionowy');
  assertClose(blob.axis.headY, 250, 1e-6, 'głowa na górze okręgu');
  assertClose(blob.axis.length, 500, 1e-6, 'oś przez całą wysokość');
});

test('rysunek wydłużony ukośnie: oś po przekątnej, głowa na górnym końcu', () => {
  const diagonal = parseDrawing(snapshotOf({ points: segment(100, 100, 600, 600, 21) }));
  assert.ok(diagonal.axis.elongation > 100, `wydłużoność ${diagonal.axis.elongation}`);
  assertClose(diagonal.axis.headX, 100, 1e-6, 'głowa x');
  assertClose(diagonal.axis.headY, 100, 1e-6, 'głowa y');
  assertClose(diagonal.axis.length, Math.hypot(500, 500), 1e-6, 'długość osi');
});

test('poziomy rysunek bez oczu: głowa z lewej; oko po prawej przenosi głowę w prawo', () => {
  const body = { points: segment(200, 500, 800, 500, 25) };
  const plain = parseDrawing(snapshotOf(body));
  assertClose(plain.axis.headX, 200, 1e-6, 'głowa bez oczu');
  const withEye = parseDrawing(snapshotOf(body, { points: [750, 470], lineWidth: 8 }));
  assert.equal(withEye.eyes.length, 1);
  assert.ok(withEye.axis.headX > 700, `głowa przy oku: x = ${withEye.axis.headX}`);
});

test('przypięcia odtwarzają każdy punkt rysunku co do ułamka jednostki', () => {
  const described = parseDrawing(
    snapshotOf(
      { points: segment(300, 220, 650, 740, 17) },
      { points: circle(480, 400, 140, 24) },
      { points: [700, 300], lineWidth: 9.5 },
      { points: segment(260, 700, 340, 660, 5) },
    ),
  );
  for (const stroke of described.strokes) {
    assert.equal(stroke.pins.length, stroke.points.length);
    for (let p = 0; p < stroke.points.length; p += 2) {
      const s = stroke.pins[p];
      assert.ok(s >= 0 && s <= 1, `s poza [0, 1]: ${s}`);
      const point = rebuild(described.axis, s, stroke.pins[p + 1]);
      assertClose(point.x, stroke.points[p], 1e-6, 'odtworzony x');
      assertClose(point.y, stroke.points[p + 1], 1e-6, 'odtworzony y');
    }
  }
});

test('kropka: oś o minimalnej długości, przypięcie w środku, kandydat na oko', () => {
  const dot = parseDrawing(snapshotOf({ points: [500, 500], lineWidth: 12 }));
  const minLength = CREATURE_CONFIG.parser.minSpineLength;
  assertClose(dot.axis.length, minLength, 1e-9, 'minimalna oś');
  assertClose(dot.axis.headY, 500 - minLength / 2, 1e-9, 'oś wyśrodkowana na kropce');
  assertClose(dot.strokes[0].pins[0], 0.5, 1e-9, 's kropki');
  assertClose(dot.strokes[0].pins[1], 0, 1e-9, 'd kropki');
  assert.equal(dot.eyes.length, 1);
  assertClose(dot.eyes[0].radius, 6, 1e-9, 'promień oka-kropki');
});

test('kandydaci na oczy: kropki przy dużym ciele tak, samo ciało nie, rola „eye” wymusza', () => {
  const body = { id: 1, points: circle(500, 550, 300, 40) };
  const left = { id: 2, points: [430, 420], lineWidth: 10 };
  const right = { id: 3, points: [570, 420], lineWidth: 10 };
  const plain = parseDrawing(snapshotOf(body, left, right));
  assert.deepEqual(plain.eyes.map((eye) => plain.strokes[eye.strokeIndex].id), [2, 3]);
  assert.deepEqual(plain.eyes.map((eye) => eye.marked), [false, false]);
  assertClose(plain.eyes[0].x, 430, 1e-9, 'środek oka');
  assertClose(plain.eyes[0].radius, 5, 1e-9, 'promień oka');
  const marked = parseDrawing(snapshotOf(body, { id: 4, points: segment(300, 300, 700, 300, 9), role: 'eye' }));
  assert.deepEqual(marked.eyes.map((eye) => marked.strokes[eye.strokeIndex].id), [4]);
  assert.equal(marked.eyes[0].marked, true);
});

test('kawałki po gumce (krótkie kreski i kropki) dostają skończone przypięcia', () => {
  const pieces = parseDrawing(
    snapshotOf(
      { id: 90, points: segment(400, 300, 420, 360, 3) },
      { id: 91, points: [450, 410] },
      { id: 92, points: segment(470, 450, 520, 560, 4) },
      { id: 93, points: [530, 600, 540, 620] },
    ),
  );
  assert.equal(pieces.strokes.length, 4);
  for (const stroke of pieces.strokes) {
    for (const value of stroke.pins) assert.ok(Number.isFinite(value), `pin ${value} kreski ${stroke.id}`);
  }
  for (const value of pieces.spine) assert.ok(Number.isFinite(value), `węzeł kręgosłupa ${value}`);
  assert.ok(pieces.axis.length >= CREATURE_CONFIG.parser.minSpineLength, 'oś nie krótsza niż minimum');
});

test('migawka z sieci z samymi kreskami zerowej długości (powtórzone punkty) nie daje NaN', () => {
  // Model odrzuca powtórzone punkty przy rysowaniu, ale walidacja wczytywanej migawki ich nie
  // wyklucza — spreparowany klient mógłby tak wyzerować wagi tuszu (ustalenie audytu E4).
  const degenerate = parseDrawing({
    version: 1,
    width: 1000,
    height: 1000,
    strokes: [
      { id: 1, points: [100, 100, 100, 100], lineWidth: 12 },
      { id: 2, points: [300, 400, 300, 400, 300, 400], lineWidth: 9.5 },
    ],
  });
  for (const value of degenerate.spine) assert.ok(Number.isFinite(value), `węzeł ${value}`);
  for (const stroke of degenerate.strokes) {
    for (const value of stroke.pins) assert.ok(Number.isFinite(value), `pin ${value}`);
  }
  assert.ok(degenerate.axis.length >= CREATURE_CONFIG.parser.minSpineLength, 'oś ma długość');
});

test('ramka tuszu obejmuje grubość kresek', () => {
  const inked = parseDrawing(snapshotOf({ points: segment(300, 400, 700, 400, 5), lineWidth: 20 }));
  assertClose(inked.bounds.minX, 290, 1e-9, 'lewy brzeg');
  assertClose(inked.bounds.maxX, 710, 1e-9, 'prawy brzeg');
  assertClose(inked.bounds.minY, 390, 1e-9, 'górny brzeg');
  assertClose(inked.bounds.maxY, 410, 1e-9, 'dolny brzeg');
});
