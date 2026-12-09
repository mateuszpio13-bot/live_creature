import { test } from 'node:test';
import assert from 'node:assert/strict';
import { capsuleRange, eraseFromStroke, findErasures } from '../../src/drawing/eraser.js';
import { traceSmoothPath } from '../../src/drawing/smoothing.js';

const LINE = [0, 0, 500, 0, 1000, 0]; // pozioma kreska przez całą kartkę, z punktem pośrodku

function assertClose(actual, expected, label) {
  assert.equal(actual.length, expected.length, `${label}: liczba współrzędnych`);
  actual.forEach((value, i) => assert.ok(Math.abs(value - expected[i]) < 1e-6, `${label}[${i}]: ${value} zamiast ${expected[i]}`));
}

function assertPieces(pieces, expected) {
  assert.ok(Array.isArray(pieces), `brak kawałków: ${pieces}`);
  assert.equal(pieces.length, expected.length, `liczba kawałków: ${JSON.stringify(pieces)}`);
  pieces.forEach((piece, i) => assertClose(piece, expected[i], `kawałek ${i}`));
}

/** Zaokrąglenie do 0,1 jak w modelu (K-1). */
const roundPoints = (points) => points.map((value) => Math.round(value * 10) / 10);

/** Wywołania rysowania gładkiej krzywej (jak w smoothing.test.js). */
function smoothCalls(points) {
  const calls = [];
  const path = {};
  for (const name of ['moveTo', 'lineTo', 'quadraticCurveTo']) path[name] = (...args) => calls.push([name, ...args]);
  traceSmoothPath(path, points);
  return calls;
}

test('kapsuła: odcinek przecina koła na końcach drogi i pas wzdłuż niej jednym przedziałem', () => {
  // Odcinek y = 10 od x = −100 do 100; gumka r = 20 przesunięta z (0, 0) do (50, 0).
  // Koło w (0, 0): |x| ≤ √300; pas: 0 ≤ x ≤ 50; koło w (50, 0): |x − 50| ≤ √300 → razem x ∈ [−17,32; 67,32].
  const range = capsuleRange(-100, 10, 100, 10, 0, 0, 50, 0, 20);
  assertClose(range, [(100 - Math.sqrt(300)) / 200, (150 + Math.sqrt(300)) / 200], 'przedział');
  assert.equal(capsuleRange(-100, 25, 100, 25, 0, 0, 50, 0, 20), null, 'odcinek dalej niż r');
  assertClose(capsuleRange(10, 5, 20, 5, 0, 0, 50, 0, 20), [0, 1], 'odcinek w całości w pasie');
  assertClose(capsuleRange(3, 4, 3, 4, 0, 0, 0, 0, 5), [0, 1], 'punkt na brzegu koła (stuknięcie)');
  assert.equal(capsuleRange(3, 4.1, 3, 4.1, 0, 0, 0, 0, 5), null, 'punkt tuż za brzegiem');
});

test('kreska daleko od gumki zostaje nietknięta', () => {
  assert.equal(eraseFromStroke(LINE, [500, 300, 500, 300], 45), null);
  assert.equal(eraseFromStroke(LINE, [0, 100, 1000, 100], 45), null, 'droga równoległa obok kreski');
});

test('stuknięcie w środek kreski rozcina ją: końce kawałków na brzegu zasięgu, punkt pod gumką znika', () => {
  assertPieces(eraseFromStroke(LINE, [500, 0, 500, 0], 45), [
    [0, 0, 455, 0],
    [545, 0, 1000, 0],
  ]);
});

test('gumka przeciągnięta w poprzek ściera pas szerokości dwóch zasięgów, a wzdłuż — całą drogę', () => {
  assertPieces(eraseFromStroke([0, 0, 1000, 0], [300, -100, 300, 100], 45), [
    [0, 0, 255, 0],
    [345, 0, 1000, 0],
  ]);
  assertPieces(eraseFromStroke(LINE, [200, 0, 600, 0], 45), [
    [0, 0, 155, 0],
    [645, 0, 1000, 0],
  ]);
});

test('zasięg to promień gumki plus pół grubości kreski', () => {
  const stroke = (lineWidth) => ({ id: 7, points: LINE, lineWidth });
  // Gumka r = 40 w odległości 44 od osi: grubość 10 daje zasięg 45 (dotknięta), grubość 6 — 43 (nie).
  const [touched] = findErasures([stroke(10)], [500, 44, 500, 44], 40);
  const half = Math.sqrt(45 * 45 - 44 * 44);
  assert.equal(touched.id, 7);
  assertPieces(touched.pieces, [
    [0, 0, 500 - half, 0],
    [500 + half, 0, 1000, 0],
  ]);
  assert.deepEqual(findErasures([stroke(6)], [500, 44, 500, 44], 40), []);
});

test('starcie początku albo końca zostawia jeden kawałek', () => {
  assertPieces(eraseFromStroke(LINE, [0, 0, 0, 0], 45), [[45, 0, 500, 0, 1000, 0]]);
  assertPieces(eraseFromStroke(LINE, [1000, 0, 1000, 0], 45), [[0, 0, 500, 0, 955, 0]]);
});

test('kreska wchodząca w gumkę dwa razy daje trzy kawałki', () => {
  // Kształt U: góra, prawy bok, dół. Gumka przeciągnięta pionowo przez x = 50 przecina górę i dół.
  const u = [0, 0, 100, 0, 100, 100, 0, 100];
  assertPieces(eraseFromStroke(u, [50, -20, 50, 120], 45), [
    [0, 0, 5, 0],
    [95, 0, 100, 0, 100, 100, 95, 100],
    [5, 100, 0, 100],
  ]);
});

test('kreska w całości pod gumką znika; kropka znika albo zostaje w całości', () => {
  assert.deepEqual(eraseFromStroke([490, 0, 500, 5, 510, 0], [500, 0, 500, 0], 45), []);
  assert.deepEqual(eraseFromStroke([520, 0], [500, 0, 500, 0], 45), [], 'kropka w zasięgu');
  assert.equal(eraseFromStroke([600, 0], [500, 0, 500, 0], 45), null, 'kropka poza zasięgiem');
  assert.equal(eraseFromStroke([544.95, 0], [500, 0, 500, 0], 45), null, 'kropka na samym brzegu (margines zaokrąglenia)');
});

test('kawałki zachowują oryginalne punkty — z dala od cięcia krzywa jest dokładnie ta sama', () => {
  // Zygzak co 50 jednostek; gumka w punkcie nr 10.
  const zigzag = [];
  for (let k = 0; k <= 20; k += 1) zigzag.push(50 * k, k % 2 ? 30 : 0);
  const pieces = eraseFromStroke(zigzag, [500, 0, 500, 0], 45);
  assert.equal(pieces.length, 2);
  assert.deepEqual(pieces[0].slice(0, 20), zigzag.slice(0, 20), 'punkty 0–9 bez zmian');
  assert.deepEqual(pieces[1].slice(2), zigzag.slice(22), 'punkty 11–20 bez zmian');
  // Łuki aż do tego wokół punktu 8 (kończy się w połowie odcinka 8–9) są takie same jak w całej kresce.
  assert.deepEqual(smoothCalls(pieces[0]).slice(0, 10), smoothCalls(zigzag).slice(0, 10));
  // Końce leżą na łamanej, w odległości zasięgu od gumki.
  for (const [x, y] of [pieces[0].slice(-2), pieces[1].slice(0, 2)]) {
    assert.ok(Math.abs(Math.hypot(x - 500, y) - 45) < 1e-6, `koniec (${x}, ${y}) nie na brzegu zasięgu`);
  }
});

test('ponowne starcie tym samym ruchem nic nie zmienia — także po zaokrągleniu końców do 0,1', () => {
  // Bez tego gumka stojąca w miejscu cięłaby w kółko te same końce i zasypywała hosta wiadomościami.
  for (let degrees = 0; degrees < 180; degrees += 7.5) {
    const angle = (degrees * Math.PI) / 180;
    const [cx, cy] = [500, 500];
    const along = (d) => [cx + d * Math.cos(angle), cy + d * Math.sin(angle)];
    const stroke = [...along(-400), ...along(3), ...along(400)];
    // Stuknięcie na kresce, przeciągnięcie w poprzek i gumka prawie styczna do kreski (tuż przy brzegu zasięgu).
    const normal = [-Math.sin(angle), Math.cos(angle)];
    const paths = [
      [cx, cy, cx, cy],
      [cx - 60 * normal[0], cy - 60 * normal[1], cx + 60 * normal[0], cy + 60 * normal[1]],
      [cx + 44.7 * normal[0], cy + 44.7 * normal[1], cx + 44.7 * normal[0] + 3, cy + 44.7 * normal[1] + 1],
    ];
    for (const path of paths) {
      const pieces = eraseFromStroke(roundPoints(stroke), path, 45);
      assert.ok(pieces && pieces.length > 0, `${degrees}°: kreska nietknięta albo starta w całości`);
      for (const piece of pieces) {
        assert.equal(eraseFromStroke(roundPoints(piece), path, 45), null, `${degrees}°, droga ${path.map((v) => v.toFixed(1))}: kawałek cięty ponownie`);
      }
    }
  }
});

test('powtórzone punkty kreski i stuknięcie w miejscu nie psują cięcia', () => {
  assertPieces(eraseFromStroke([0, 0, 0, 0, 500, 0, 500, 0, 1000, 0], [500, 0, 500, 0], 45), [
    [0, 0, 0, 0, 455, 0],
    [545, 0, 1000, 0],
  ]);
});

test('findErasures zwraca tylko dotknięte kreski, w kolejności rysunku', () => {
  const strokes = [
    { id: 1, points: [0, 0, 1000, 0], lineWidth: 10 },
    { id: 2, points: [0, 500, 1000, 500], lineWidth: 10 },
    { id: 5, points: [500, 20], lineWidth: 12 },
  ];
  const found = findErasures(strokes, [500, 10, 500, 10], 40);
  assert.deepEqual(
    found.map(({ id, pieces }) => [id, pieces.length]),
    [
      [1, 2],
      [5, 0],
    ],
  );
});
