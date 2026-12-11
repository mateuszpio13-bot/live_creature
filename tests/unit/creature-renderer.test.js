// Testy renderera stworka (E4-04): zdeformowane kreski idą przez tę samą ścieżkę rysowania
// co kartka (K-1), a poza nadpisywana w miejscu przez rig.pose() trafia do kolejnej klatki
// bez przebudowy czegokolwiek (§4.4). Oczy (E5-07): ścisk wzdłuż kierunku powiek i dorysowane
// oko jako otwór w tuszu z obwódką i źrenicą.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCreatureRenderer } from '../../src/creature/render/creature-renderer.js';
import { CREATURE_CONFIG } from '../../src/creature/creature-config.js';

/**
 * Atrapa kontekstu 2D: zapisuje wywołania metod i ostatnie wartości ustawień (jak w canvas.test.js),
 * a zmiany trybu składania — w kolejności, razem z wywołaniami: widać, co rysowano jako otwór.
 */
function recordingContext() {
  const calls = [];
  const ctx = {};
  const methods = ['save', 'restore', 'translate', 'scale', 'transform', 'beginPath', 'moveTo', 'lineTo', 'quadraticCurveTo', 'arc', 'ellipse', 'stroke', 'fill'];
  for (const name of methods) {
    ctx[name] = (...args) => calls.push([name, ...args]);
  }
  let composite = 'source-over';
  Object.defineProperty(ctx, 'globalCompositeOperation', {
    get: () => composite,
    set: (value) => {
      composite = value;
      calls.push(['composite', value]);
    },
  });
  return { ctx, calls };
}

/** Porównuje argumenty liczbowe wywołania z tolerancją (macierz ścisku ma zera ze znakiem). */
function assertCall(actual, name, expected, what) {
  assert.equal(actual[0], name, what);
  assert.equal(actual.length, expected.length + 1, `${what}: liczba argumentów`);
  for (let i = 0; i < expected.length; i += 1) {
    assert.ok(Math.abs(actual[i + 1] - expected[i]) < 1e-9, `${what}: argument ${i} = ${actual[i + 1]}, oczekiwano ${expected[i]}`);
  }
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

test('kadr lustra (E6-06): w scenę wpisany kadr zamiast kartki, czytany przy każdym rysowaniu', () => {
  const strokes = [{ points: Float64Array.from([30, 40]), lineWidth: 10 }];
  // Kadr: widoczna scena hosta w jednostkach rysunku — szersza niż kartka i zaczyna się przed nią.
  const frame = { x: -500, y: 0, width: 2000, height: 1000 };
  const renderer = createCreatureRenderer({ width: 1000, height: 1000, strokes, style: { color: '#000000' }, frame });
  const { ctx, calls } = recordingContext();
  renderer.draw(ctx, { width: 200, height: 200 });
  // Kadr 2:1 w scenie 1:1: skala z szerokości (0,1), wyśrodkowany w pionie, przesunięty o swój róg.
  assert.deepEqual(calls.slice(0, 4), [['save'], ['translate', 0, 50], ['scale', 0.1, 0.1], ['translate', 500, -0]]);
  // Lustro nadpisuje kadr w miejscu (nowa poza z innym rozmiarem sceny hosta) — renderer bierze nowy.
  frame.x = 0;
  frame.width = 1000;
  const next = recordingContext();
  renderer.draw(next.ctx, { width: 200, height: 200 });
  assert.deepEqual(next.calls.slice(0, 4), [['save'], ['translate', 0, 0], ['scale', 0.2, 0.2], ['translate', -0, -0]]);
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
  assert.deepEqual(squashed.calls[fillAt - 4], ['save']);
  // Bez kierunku powiek ścisk idzie w pionie rysunku: y → 40 + 0,4·(y − 40), x bez zmian.
  assertCall(squashed.calls[fillAt - 3], 'transform', [1, 0, 0, 0.4, 0, 24], 'ścisk w pionie');
  assert.deepEqual(squashed.calls.slice(fillAt - 2, fillAt + 2), [
    ['beginPath'],
    ['arc', 30, 40, 5, 0, 2 * Math.PI],
    ['fill'],
    ['restore'],
  ]);
  // Otwarte oko rysuje się bez żadnego ścisku.
  eye.openness = 1;
  const open = recordingContext();
  renderer.draw(open.ctx, { width: 1000, height: 1000 });
  assert.equal(open.calls.filter(([name]) => name === 'transform').length, 0, 'otwarte oko bez ścisku');
  assert.equal(open.calls.filter(([name]) => name === 'save').length, 1, 'tylko zapis stanu sceny');
});

test('ścisk idzie wzdłuż kierunku powiek, a środek oka zostaje w miejscu (E5-07)', () => {
  const strokes = [{ points: Float64Array.from([30, 40]), lineWidth: 10 }];
  // Powieki obrócone o 90°: oko ściska się w poziomie.
  const sideways = { strokeIndex: 0, x: 30, y: 40, radius: 5, openness: 0.5, lidX: 1, lidY: 0 };
  const flat = recordingContext();
  createCreatureRenderer({ width: 1000, height: 1000, strokes, style: { color: '#000' }, eyes: [sideways] }).draw(flat.ctx, {
    width: 1000,
    height: 1000,
  });
  assertCall(flat.calls.find(([name]) => name === 'transform'), 'transform', [0.5, 0, 0, 1, 15, 0], 'ścisk w poziomie');
  // Powieki ukośne (45°): macierz symetryczna, a środek oka jest jej punktem stałym.
  const diagonal = { strokeIndex: 0, x: 30, y: 40, radius: 5, openness: 0.2, lidX: Math.SQRT1_2, lidY: Math.SQRT1_2 };
  const tilted = recordingContext();
  createCreatureRenderer({ width: 1000, height: 1000, strokes, style: { color: '#000' }, eyes: [diagonal] }).draw(tilted.ctx, {
    width: 1000,
    height: 1000,
  });
  const [, a, b, c, d, e, f] = tilted.calls.find(([name]) => name === 'transform');
  assert.ok(Math.abs(b - c) < 1e-12, 'macierz symetryczna');
  assert.ok(Math.abs(a * 30 + c * 40 + e - 30) < 1e-9 && Math.abs(b * 30 + d * 40 + f - 40) < 1e-9, 'środek oka nieruchomy');
  // Punkt przesunięty wzdłuż powiek zbliża się do środka pięciokrotnie, w poprzek — zostaje.
  const along = [30 + Math.SQRT1_2 * 10, 40 + Math.SQRT1_2 * 10];
  const mapped = [a * along[0] + c * along[1] + e, b * along[0] + d * along[1] + f];
  assert.ok(Math.abs(Math.hypot(mapped[0] - 30, mapped[1] - 40) - 2) < 1e-9, 'wzdłuż powiek: 10 → 2');
  const across = [30 + Math.SQRT1_2 * 10, 40 - Math.SQRT1_2 * 10];
  const kept = [a * across[0] + c * across[1] + e, b * across[0] + d * across[1] + f];
  assert.ok(Math.hypot(kept[0] - across[0], kept[1] - across[1]) < 1e-9, 'w poprzek powiek bez zmian');
});

test('dorysowane oko to otwór w tuszu z obwódką i źrenicą, rysowany po kreskach (E5-07)', () => {
  const strokes = [{ points: Float64Array.from([0, 0, 100, 100]), lineWidth: 12 }];
  const eyes = [{ strokeIndex: -1, x: 40, y: 30, radius: 10, openness: 1 }];
  const renderer = createCreatureRenderer({ width: 1000, height: 1000, strokes, style: { color: '#000' }, eyes });
  const { ctx, calls } = recordingContext();
  renderer.draw(ctx, { width: 1000, height: 1000 });
  const { outlineFraction, pupilFraction } = CREATURE_CONFIG.eyes;
  const strokeAt = calls.findIndex(([name]) => name === 'stroke');
  const holeAt = calls.findIndex(([name, value]) => name === 'composite' && value === 'destination-out');
  assert.ok(strokeAt < holeAt, 'oczy nad kreskami');
  // Otwór sięga środka obwódki (nie jej zewnętrznego brzegu): brzeg otworu chowa się pod tuszem obwódki.
  const ring = 10 - (10 * outlineFraction) / 2;
  assert.deepEqual(calls.slice(holeAt, holeAt + 11), [
    ['composite', 'destination-out'],
    ['beginPath'],
    ['arc', 40, 30, ring, 0, 2 * Math.PI],
    ['fill'],
    ['composite', 'source-over'],
    ['beginPath'],
    ['arc', 40, 30, ring, 0, 2 * Math.PI],
    ['stroke'],
    ['beginPath'],
    ['arc', 40, 30, 10 * pupilFraction, 0, 2 * Math.PI],
    ['fill'],
  ]);
  assert.equal(ctx.globalCompositeOperation, 'source-over', 'po oku zwykłe rysowanie');
  assert.equal(ctx.lineWidth, 10 * outlineFraction);
});

test('mrugnięcie dorysowanego oka ściska je całe — otwór, obwódkę i źrenicę', () => {
  const eyes = [{ strokeIndex: -1, x: 70, y: 30, radius: 10, openness: 0.3 }];
  const renderer = createCreatureRenderer({ width: 1000, height: 1000, strokes: [], style: { color: '#000' }, eyes });
  const recorder = recordingContext();
  renderer.draw(recorder.ctx, { width: 1000, height: 1000 });
  const transformAt = recorder.calls.findIndex(([name]) => name === 'transform');
  assert.deepEqual(recorder.calls[transformAt - 1], ['save']);
  assertCall(recorder.calls[transformAt], 'transform', [1, 0, 0, 0.3, 0, 21], 'ścisk oka');
  const restoreAt = recorder.calls.findIndex(([name], index) => name === 'restore' && index > transformAt);
  const between = recorder.calls.slice(transformAt + 1, restoreAt).map(([name]) => name);
  assert.equal(between.filter((name) => name === 'arc').length, 3, 'otwór, obwódka i źrenica w ścisku');
});

test('wzrok: źrenica dorysowanego oka jest przesunięta o spojrzenie, obwódka zostaje w miejscu (E5-07)', () => {
  const eyes = [{ strokeIndex: -1, x: 40, y: 30, radius: 10, openness: 1, lookX: 3, lookY: -2 }];
  const renderer = createCreatureRenderer({ width: 1000, height: 1000, strokes: [], style: { color: '#000' }, eyes });
  const { ctx, calls } = recordingContext();
  renderer.draw(ctx, { width: 1000, height: 1000 });
  const arcs = calls.filter(([name]) => name === 'arc');
  const ring = 10 - (10 * CREATURE_CONFIG.eyes.outlineFraction) / 2;
  assert.deepEqual(arcs, [
    ['arc', 40, 30, ring, 0, 2 * Math.PI],
    ['arc', 40, 30, ring, 0, 2 * Math.PI],
    ['arc', 43, 28, 10 * CREATURE_CONFIG.eyes.pupilFraction, 0, 2 * Math.PI],
  ]);
});

test('wzrok: kreska narysowanego oka jest przesunięta o spojrzenie, a mrugnięcie ściska ją już po przesunięciu (E5-07)', () => {
  const strokes = [{ points: Float64Array.from([30, 40]), lineWidth: 10 }];
  const eye = { strokeIndex: 0, x: 30, y: 40, radius: 5, openness: 1, lookX: 2, lookY: 1 };
  const renderer = createCreatureRenderer({ width: 1000, height: 1000, strokes, style: { color: '#000' }, eyes: [eye] });
  const looking = recordingContext();
  renderer.draw(looking.ctx, { width: 1000, height: 1000 });
  const arcAt = looking.calls.findIndex(([name]) => name === 'arc');
  assert.deepEqual(looking.calls.slice(arcAt - 3, arcAt + 3), [
    ['save'],
    ['translate', 2, 1],
    ['beginPath'],
    ['arc', 30, 40, 5, 0, 2 * Math.PI],
    ['fill'],
    ['restore'],
  ]);
  eye.openness = 0.5;
  const blinking = recordingContext();
  renderer.draw(blinking.ctx, { width: 1000, height: 1000 });
  const order = blinking.calls.map(([name]) => name).filter((name) => name === 'translate' || name === 'transform');
  assert.deepEqual(order, ['translate', 'translate', 'transform'], 'przejście kartki, przesunięcie wzroku, ścisk');
});

test('oko ze źrenicą: mrugnięcie ściska obrys i źrenicę razem, a patrzenie przesuwa tylko źrenicę (audyt E5)', () => {
  const strokes = [
    { points: Float64Array.from([20, 40, 30, 30, 40, 40, 30, 50, 20, 40]), lineWidth: 4 }, // obrys oka
    { points: Float64Array.from([30, 40]), lineWidth: 6 }, // źrenica
  ];
  const eye = { strokeIndex: 0, pupils: [1], x: 30, y: 40, radius: 12, openness: 1, lookX: 3, lookY: 0 };
  const renderer = createCreatureRenderer({ width: 1000, height: 1000, strokes, style: { color: '#000' }, eyes: [eye] });
  // Otwarte oko: obrys rysuje się bez przekształceń, źrenica jest przesunięta o spojrzenie.
  const looking = recordingContext();
  renderer.draw(looking.ctx, { width: 1000, height: 1000 });
  const moves = looking.calls.filter(([name]) => name === 'translate');
  assert.deepEqual(moves, [['translate', 0, 0], ['translate', 3, 0]], 'przejście kartki i przesunięcie samej źrenicy');
  const strokeAt = looking.calls.findIndex(([name]) => name === 'stroke');
  const lookAt = looking.calls.findIndex(([name, x]) => name === 'translate' && x === 3);
  assert.ok(strokeAt < lookAt, 'obrys narysowany przed przesunięciem — sam się nie rusza');
  // Mrugnięcie: obie kreski ściśnięte wokół środka oka; u źrenicy ścisk obejmuje jej przesunięcie.
  eye.openness = 0.5;
  const blinking = recordingContext();
  renderer.draw(blinking.ctx, { width: 1000, height: 1000 });
  const order = blinking.calls.map(([name]) => name).filter((name) => name === 'translate' || name === 'transform');
  assert.deepEqual(order, ['translate', 'transform', 'transform', 'translate'], 'kartka, ścisk obrysu, ścisk źrenicy, jej przesunięcie');
});
