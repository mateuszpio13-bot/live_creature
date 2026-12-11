import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applySheetTransform,
  backingSize,
  drawStrokes,
  sceneToSheet,
  sheetScale,
  sheetToScene,
} from '../../src/drawing/canvas.js';

/** Atrapa kontekstu 2D: zapisuje wywołania metod i ostatnie wartości ustawień. */
function recordingContext() {
  const calls = [];
  const ctx = {};
  for (const name of ['save', 'restore', 'translate', 'scale','beginPath', 'moveTo', 'lineTo', 'quadraticCurveTo', 'arc', 'stroke', 'fill']) {
    ctx[name] = (...args) => calls.push([name, ...args]);
  }
  return { ctx, calls };
}

const STYLE = { color: '#123456' };

test('kreski rysunku trafiają na płótno jako gładkie krzywe, przeskalowane do rozmiaru kartki', () => {
  const { ctx, calls } = recordingContext();
  const drawing = { width: 2000, height: 1000, strokes: [{ points: [0, 0, 100, 50, 200, 0], lineWidth: 12 }] };
  drawStrokes(ctx, drawing, { width: 400, height: 200 }, STYLE);
  assert.deepEqual(calls, [
    ['save'],
    ['translate', 0, 0],
    ['scale', 0.2, 0.2],
    ['beginPath'],
    ['moveTo', 0, 0],
    ['lineTo', 50, 25],
    ['quadraticCurveTo', 100, 50, 150, 25],
    ['lineTo', 200, 0],
    ['stroke'],
    ['restore'],
  ]);
  assert.equal(ctx.strokeStyle, '#123456');
  assert.equal(ctx.lineWidth, 12);
  assert.equal(ctx.lineCap, 'round');
  assert.equal(ctx.lineJoin, 'round');
});

test('kreska z jednym punktem to koło o średnicy grubości linii', () => {
  const { ctx, calls } = recordingContext();
  drawStrokes(ctx, { width: 1000, height: 1000, strokes: [{ points: [30, 40], lineWidth: 12 }] }, { width: 100, height: 100 }, STYLE);
  assert.deepEqual(calls.slice(3, 6), [['beginPath'], ['arc', 30, 40, 6, 0, 2 * Math.PI], ['fill']]);
  assert.equal(ctx.fillStyle, '#123456');
});

test('każda kreska ma swoją grubość z rysunku (K-1)', () => {
  const { ctx, calls } = recordingContext();
  // Grubość w chwili rysowania kreski, a nie ostatnia ustawiona.
  ctx.stroke = () => calls.push(['stroke', ctx.lineWidth]);
  const strokes = [
    { points: [0, 0, 10, 10], lineWidth: 4 },
    { points: [50, 50], lineWidth: 20 },
    { points: [20, 0, 30, 10], lineWidth: 9.5 },
  ];
  drawStrokes(ctx, { width: 1000, height: 1000, strokes }, { width: 100, height: 100 }, STYLE);
  assert.deepEqual(
    calls.filter(([name]) => name === 'stroke' || name === 'arc'),
    [['stroke', 4], ['arc', 50, 50, 10, 0, 2 * Math.PI], ['stroke', 9.5]],
  );
});

test('kartka o innym kształcie niż płótno jest wpisana i wyśrodkowana, a nie rozciągnięta', () => {
  const { ctx, calls } = recordingContext();
  // Kartka pionowa 1:2 na poziomej scenie 400×200: skala z wysokości, wolne miejsce po bokach.
  drawStrokes(ctx, { width: 1000, height: 2000, strokes: [{ points: [0, 0], lineWidth: 12 }] }, { width: 400, height: 200 }, STYLE);
  assert.deepEqual(calls.slice(1, 3), [['translate', 150, 0], ['scale', 0.1, 0.1]]);
});

test('pusty rysunek niczego nie rysuje', () => {
  const { ctx, calls } = recordingContext();
  drawStrokes(ctx, { width: 1000, height: 1000, strokes: [] }, { width: 100, height: 100 }, STYLE);
  assert.deepEqual(calls, []);
});

test('bufor płótna ma rozmiar w pikselach urządzenia', () => {
  assert.deepEqual(backingSize(388, 517.33, 2.625), { width: 1019, height: 1358 });
  assert.deepEqual(backingSize(300, 400, 1), { width: 300, height: 400 });
});

test('zła gęstość ekranu i zerowy rozmiar nie psują płótna', () => {
  assert.deepEqual(backingSize(100, 50, 0), { width: 100, height: 50 });
  assert.deepEqual(backingSize(100, 50, Number.NaN), { width: 100, height: 50 });
  assert.deepEqual(backingSize(0, 0, 2), { width: 1, height: 1 });
});

// --- Przeliczenie punktów między sceną (piksele CSS) a kartką (jednostki rysunku) — K-3, E6-00. ---

const close = (actual, expected, label) =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `${label}: ${actual} zamiast ${expected}`);

test('kartka wpisana w szerszą scenę: pasy po bokach, rogi kartki tam, gdzie je rysuje applySheetTransform', () => {
  const drawing = { width: 1000, height: 2000 };
  const size = { width: 400, height: 400 };
  assert.equal(sheetScale(drawing, size), 0.2);
  // Kartka 200×400 px na środku sceny 400×400: pasy po 100 px z lewej i prawej.
  const topLeft = sheetToScene(drawing, size, 0, 0);
  const bottomRight = sheetToScene(drawing, size, 1000, 2000);
  close(topLeft.x, 100, 'lewy brzeg');
  close(topLeft.y, 0, 'górny brzeg');
  close(bottomRight.x, 300, 'prawy brzeg');
  close(bottomRight.y, 400, 'dolny brzeg');
  // Ten sam wynik co przejście ustawione na kontekście (translate, potem scale).
  const { ctx, calls } = recordingContext();
  applySheetTransform(ctx, drawing, size);
  const [[, tx, ty], [, sx, sy]] = calls;
  const point = sheetToScene(drawing, size, 250, 1500);
  close(point.x, tx + sx * 250, 'x z kontekstu');
  close(point.y, ty + sy * 1500, 'y z kontekstu');
});

test('przeliczenie w obie strony jest odwracalne, także poza kartką (pas obok niej)', () => {
  const drawing = { width: 1833.3, height: 1000 };
  for (const size of [
    { width: 300, height: 700 },
    { width: 1280, height: 720 },
    { width: 640.5, height: 349.6 },
  ]) {
    for (const [x, y] of [
      [0, 0],
      [916.65, 500],
      [1833.3, 1000],
      [-120, 1300],
    ]) {
      const onScene = sheetToScene(drawing, size, x, y);
      const back = sceneToSheet(drawing, size, onScene.x, onScene.y);
      close(back.x, x, `x przy scenie ${size.width}×${size.height}`);
      close(back.y, y, `y przy scenie ${size.width}×${size.height}`);
    }
  }
  // Środek sceny to środek kartki, a punkt w pasie obok kartki wychodzi poza jej wymiary.
  const center = sceneToSheet(drawing, { width: 300, height: 700 }, 150, 350);
  close(center.x, 916.65, 'środek x');
  close(center.y, 500, 'środek y');
  assert.ok(sceneToSheet(drawing, { width: 300, height: 700 }, 150, 5).y < 0, 'pas nad kartką');
});

test('scena bez rozmiaru nie daje skończonych współrzędnych — wołający to sprawdza', () => {
  const point = sceneToSheet({ width: 1000, height: 1000 }, { width: 0, height: 0 }, 10, 10);
  assert.ok(!Number.isFinite(point.x) || !Number.isFinite(point.y));
});
