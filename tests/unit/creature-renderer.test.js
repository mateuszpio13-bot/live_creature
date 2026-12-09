// Testy renderera stworka (E4-04): zdeformowane kreski idą przez tę samą ścieżkę rysowania
// co kartka (K-1), a poza nadpisywana w miejscu przez rig.pose() trafia do kolejnej klatki
// bez przebudowy czegokolwiek (§4.4).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCreatureRenderer } from '../../src/creature/render/creature-renderer.js';

/** Atrapa kontekstu 2D: zapisuje wywołania metod i ostatnie wartości ustawień (jak w canvas.test.js). */
function recordingContext() {
  const calls = [];
  const ctx = {};
  for (const name of ['save', 'restore', 'translate', 'scale', 'beginPath', 'moveTo', 'lineTo', 'quadraticCurveTo', 'arc', 'ellipse', 'stroke', 'fill']) {
    ctx[name] = (...args) => calls.push([name, ...args]);
  }
  return { ctx, calls };
}

test('renderer rysuje zdeformowane kreski i kropki tak samo jak kartka, w skali sceny', () => {
  const strokes = [
    { points: Float64Array.from([0, 0, 100, 50, 200, 0]), lineWidth: 12 },
    { points: Float64Array.from([30, 40]), lineWidth: 10 },
  ];
  const renderer = createCreatureRenderer({ width: 1000, height: 1000, strokes, style: { color: '#123456' } });
  const { ctx, calls } = recordingContext();
  renderer.draw(ctx, { width: 100, height: 100 });
  assert.deepEqual(calls, [
    ['save'],
    ['translate', 0, 0],
    ['scale', 0.1, 0.1],
    ['beginPath'],
    ['moveTo', 0, 0],
    ['lineTo', 50, 25],
    ['quadraticCurveTo', 100, 50, 150, 25],
    ['lineTo', 200, 0],
    ['stroke'],
    ['beginPath'],
    ['arc', 30, 40, 5, 0, 2 * Math.PI],
    ['fill'],
    ['restore'],
  ]);
  assert.equal(ctx.strokeStyle, '#123456');
  assert.equal(ctx.fillStyle, '#123456');
  assert.equal(ctx.lineWidth, 12);
});

test('poza nadpisana w miejscu (jak w rig.pose) trafia do następnej klatki bez przebudowy', () => {
  const points = Float64Array.from([0, 0, 10, 10]);
  const renderer = createCreatureRenderer({
    width: 1000,
    height: 1000,
    strokes: [{ points, lineWidth: 4 }],
    style: { color: '#1b1d22' },
  });
  const before = recordingContext();
  renderer.draw(before.ctx, { width: 1000, height: 1000 });
  assert.deepEqual(before.calls[4], ['moveTo', 0, 0]);
  points[0] = 500;
  points[1] = 250;
  const after = recordingContext();
  renderer.draw(after.ctx, { width: 1000, height: 1000 });
  assert.deepEqual(after.calls[4], ['moveTo', 500, 250]);
});

test('mrugnięcie ściska kreskę narysowanego oka wokół jego bieżącego środka', () => {
  const strokes = [
    { points: Float64Array.from([0, 0, 100, 100]), lineWidth: 12 },
    { points: Float64Array.from([30, 40]), lineWidth: 10 },
  ];
  const eye = { strokeIndex: 1, x: 30, y: 40, radius: 5, openness: 0.4 };
  const renderer = createCreatureRenderer({ width: 1000, height: 1000, strokes, style: { color: '#000' }, eyes: [eye] });
  const squashed = recordingContext();
  renderer.draw(squashed.ctx, { width: 1000, height: 1000 });
  const fillAt = squashed.calls.findIndex(([name]) => name === 'fill');
  assert.deepEqual(squashed.calls.slice(fillAt - 6, fillAt + 1), [
    ['save'],
    ['translate', 30, 40],
    ['scale', 1, 0.4],
    ['translate', -30, -40],
    ['beginPath'],
    ['arc', 30, 40, 5, 0, 2 * Math.PI],
    ['fill'],
  ]);
  assert.deepEqual(squashed.calls[squashed.calls.length - 2], ['restore']);
  // Otwarte oko rysuje się bez żadnego ścisku.
  eye.openness = 1;
  const open = recordingContext();
  renderer.draw(open.ctx, { width: 1000, height: 1000 });
  assert.equal(open.calls.filter(([name]) => name === 'translate').length, 1, 'tylko przejście kartki');
});

test('dorysowane oczy to koła spłaszczane mrugnięciem, rysowane po kreskach', () => {
  const strokes = [{ points: Float64Array.from([0, 0, 100, 100]), lineWidth: 12 }];
  const eyes = [
    { strokeIndex: -1, x: 40, y: 30, radius: 10, openness: 1 },
    { strokeIndex: -1, x: 70, y: 30, radius: 10, openness: 0.3 },
  ];
  const renderer = createCreatureRenderer({ width: 1000, height: 1000, strokes, style: { color: '#000' }, eyes });
  const ctx = recordingContext();
  renderer.draw(ctx.ctx, { width: 1000, height: 1000 });
  const ellipses = ctx.calls.filter(([name]) => name === 'ellipse');
  assert.deepEqual(ellipses, [
    ['ellipse', 40, 30, 10, 10, 0, 0, 2 * Math.PI],
    ['ellipse', 70, 30, 10, 3, 0, 0, 2 * Math.PI],
  ]);
  const strokeAt = ctx.calls.findIndex(([name]) => name === 'stroke');
  const firstEllipseAt = ctx.calls.findIndex(([name]) => name === 'ellipse');
  assert.ok(strokeAt < firstEllipseAt, 'oczy nad kreskami');
});
