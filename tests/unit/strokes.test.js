import { test } from 'node:test';
import assert from 'node:assert/strict';
import { APP_CONFIG } from '../../src/config/app-config.js';
import { DRAWING_VERSION, createDrawing, sheetFrame, validateSnapshot } from '../../src/drawing/strokes.js';

const { shortSide, minAspect, maxAspect } = APP_CONFIG.sheet;
const { maxStrokes, maxPoints, defaultLineWidth, minLineWidth, maxLineWidth } = APP_CONFIG.drawing;

/** Rysunek z zapisem wszystkich zdarzeń. */
function recorded() {
  const drawing = createDrawing();
  const changes = [];
  drawing.subscribe((change) => changes.push(change));
  return { drawing, changes };
}

/** Poprawna migawka do psucia w testach walidacji. */
function validSnapshot() {
  return {
    version: DRAWING_VERSION,
    width: 1000,
    height: 1500,
    strokes: [
      { id: 1, points: [10, 20, 30, 40], lineWidth: 6.5 },
      { id: 4, points: [0, 1500], role: 'eye' },
    ],
  };
}

test('kartka przyjmuje proporcje wolnego miejsca, a krótszy bok ma stałą długość', () => {
  // Mały telefon w pionie (miejsce 336×616 px CSS)
  assert.deepEqual(sheetFrame(336, 616), { width: shortSide, height: 1833.3 });
  assert.deepEqual(sheetFrame(500, 500), { width: shortSide, height: shortSide });
  assert.deepEqual(sheetFrame(1500, 1000), { width: 1500, height: shortSide });
});

test('proporcje kartki są przycięte do granic z konfiguracji', () => {
  // Mały telefon w poziomie (736×226) byłby wąskim paskiem
  assert.deepEqual(sheetFrame(736, 226), { width: shortSide * maxAspect, height: shortSide });
  assert.deepEqual(sheetFrame(100, 1000), { width: shortSide, height: shortSide / minAspect });
});

test('bez wolnego miejsca nie ma wymiarów kartki', () => {
  for (const [w, h] of [[0, 500], [500, 0], [-1, 5], [NaN, 5], [Infinity, 5], [5, Infinity]]) {
    assert.equal(sheetFrame(w, h), null, `${w}×${h}`);
  }
});

test('nowy rysunek jest pusty, na kwadratowej kartce', () => {
  const drawing = createDrawing();
  assert.equal(drawing.isEmpty, true);
  assert.deepEqual(drawing.snapshot(), { version: DRAWING_VERSION, width: shortSide, height: shortSide, strokes: [] });
});

test('kreski dostają kolejne identyfikatory, a punkty trafiają do właściwej kreski', () => {
  const { drawing, changes } = recorded();
  const first = drawing.beginStroke(10, 20);
  assert.equal(drawing.addPoint(first, 30, 40), true);
  assert.equal(drawing.endStroke(first), true);
  const second = drawing.beginStroke(50, 60, { lineWidth: 20, role: 'eye' });
  assert.equal(first, 1);
  assert.equal(second, 2);
  assert.deepEqual(drawing.snapshot().strokes, [
    { id: 1, points: [10, 20, 30, 40], lineWidth: defaultLineWidth },
    { id: 2, points: [50, 60], lineWidth: 20, role: 'eye' },
  ]);
  assert.deepEqual(changes, [
    { type: 'stroke-start', id: 1 },
    { type: 'stroke-points', id: 1, from: 1 },
    { type: 'stroke-end', id: 1 },
    { type: 'stroke-start', id: 2 },
  ]);
});

test('kreska z jednym punktem jest poprawna (np. oko-kropka)', () => {
  const drawing = createDrawing();
  const id = drawing.beginStroke(500, 500);
  drawing.endStroke(id);
  assert.equal(validateSnapshot(drawing.snapshot()), null);
  assert.deepEqual(drawing.getStroke(id).points, [500, 500]);
});

test('współrzędne są zaokrąglane, a punkty spoza kartki przylegają do krawędzi', () => {
  const drawing = createDrawing();
  const id = drawing.beginStroke(12.345, -50);
  drawing.addPoint(id, 2000, 999.96);
  drawing.addPoint(id, -0.04, 1e9);
  assert.deepEqual(drawing.getStroke(id).points, [12.3, 0, shortSide, shortSide, 0, shortSide]);
  assert.ok(!Object.is(drawing.getStroke(id).points[4], -0), 'bez ujemnego zera');
});

test('powtórzony punkt i nieprawidłowe dane niczego nie dopisują', () => {
  const { drawing, changes } = recorded();
  const id = drawing.beginStroke(100, 100);
  changes.length = 0;
  assert.equal(drawing.addPoint(id, 100.04, 99.96), false, 'ten sam punkt po zaokrągleniu');
  assert.equal(drawing.addPoint(id, NaN, 5), false);
  assert.equal(drawing.addPoint(id, 5, Infinity), false);
  assert.equal(drawing.addPoint(999, 5, 5), false, 'nieistniejąca kreska');
  assert.equal(drawing.beginStroke(NaN, 5), null);
  assert.equal(drawing.endStroke(999), false);
  assert.deepEqual(drawing.getStroke(id).points, [100, 100]);
  assert.deepEqual(changes, []);
});

test('nieprawidłowa rola to błąd programu', () => {
  const drawing = createDrawing();
  for (const role of ['', 'Eye', 'oko!', '<b>', 7, null, 'a'.repeat(APP_CONFIG.drawing.maxRoleLength + 1)]) {
    assert.throws(() => drawing.beginStroke(1, 1, { role }), TypeError, String(role));
  }
  // Rola jako trzeci argument (dawne API) nie może przejść po cichu.
  for (const options of ['eye', null, 7, ['eye']]) {
    assert.throws(() => drawing.beginStroke(1, 1, options), TypeError, String(options));
  }
  assert.equal(drawing.isEmpty, true);
});

test('grubość kreski: domyślna, zaokrąglona i przycięta do granic jak punkt do kartki', () => {
  const drawing = createDrawing();
  const width = (lineWidth) => drawing.getStroke(drawing.beginStroke(1, 1, { lineWidth })).lineWidth;
  assert.equal(width(undefined), defaultLineWidth);
  assert.equal(width(8.04), 8);
  assert.equal(width(minLineWidth - 1), minLineWidth, 'pióro na ogromnej kartce');
  assert.equal(width(maxLineWidth * 3), maxLineWidth);
  // Grubość, z której nic nie wynika (np. kartka o zerowym rozmiarze), nie tworzy kreski — jak punkt NaN.
  for (const bad of [NaN, Infinity, '8', null]) assert.equal(drawing.beginStroke(1, 1, { lineWidth: bad }), null, String(bad));
  assert.equal(validateSnapshot(drawing.snapshot()), null);
});

test('migawka bez grubości kreski (sprzed E3-09) wczytuje się z grubością domyślną', () => {
  const drawing = createDrawing();
  drawing.load(validSnapshot());
  assert.deepEqual(
    drawing.snapshot().strokes.map((stroke) => stroke.lineWidth),
    [6.5, defaultLineWidth],
  );
});

test('rysunek ma limit kresek', () => {
  const drawing = createDrawing();
  for (let i = 0; i < maxStrokes; i += 1) assert.notEqual(drawing.beginStroke(1, 1), null);
  assert.equal(drawing.beginStroke(1, 1), null);
  assert.equal(drawing.strokes.length, maxStrokes);
  assert.equal(validateSnapshot(drawing.snapshot()), null);
});

test('rysunek ma limit punktów', () => {
  const drawing = createDrawing();
  const id = drawing.beginStroke(0, 0);
  // Zygzak, żeby żaden punkt nie powtórzył poprzedniego
  for (let i = 1; i < maxPoints; i += 1) assert.equal(drawing.addPoint(id, i % 2, 0), true);
  assert.equal(drawing.addPoint(id, 5, 5), false);
  assert.equal(drawing.beginStroke(5, 5), null);
  assert.equal(drawing.getStroke(id).points.length, maxPoints * 2);
  assert.equal(validateSnapshot(drawing.snapshot()), null);
});

test('cofnięcie usuwa jedną kreskę, a reszta rysunku zostaje', () => {
  const { drawing, changes } = recorded();
  const first = drawing.beginStroke(1, 1);
  drawing.addPoint(first, 5, 5);
  const second = drawing.beginStroke(10, 10);
  changes.length = 0;
  assert.equal(drawing.removeStroke(second), true);
  assert.equal(drawing.removeStroke(second), false, 'drugi raz nie ma czego usunąć');
  assert.equal(drawing.removeStroke(999), false);
  assert.deepEqual(changes, [{ type: 'stroke-remove', id: second }]);
  assert.deepEqual(drawing.snapshot().strokes, [{ id: first, points: [1, 1, 5, 5], lineWidth: defaultLineWidth }]);
  assert.equal(drawing.getStroke(second), undefined);
  assert.equal(drawing.addPoint(second, 20, 20), false, 'do usuniętej kreski nic się nie dopisze');
  assert.equal(drawing.beginStroke(3, 3), 3, 'identyfikator usuniętej kreski nie wraca');
});

test('cofnięcie zwalnia miejsce w limicie punktów', () => {
  const drawing = createDrawing();
  const id = drawing.beginStroke(0, 0);
  for (let i = 1; i < maxPoints; i += 1) drawing.addPoint(id, i % 2, 0);
  assert.equal(drawing.beginStroke(5, 5), null);
  drawing.removeStroke(id);
  assert.notEqual(drawing.beginStroke(5, 5), null);
});

test('zamiana kresek (gumka): stara znika, kawałki trafiają na koniec jako nowe kreski — zwykłymi zdarzeniami', () => {
  const { drawing, changes } = recorded();
  const first = drawing.beginStroke(10, 10, { lineWidth: 7 });
  drawing.addPoint(first, 200, 10);
  drawing.addPoint(first, 400, 10);
  const second = drawing.beginStroke(50, 50, { role: 'eye' });
  changes.length = 0;
  const ids = drawing.replaceStrokes([first], [
    { points: [10, 10, 100.04, 10], lineWidth: 7 },
    { points: [300, 10, 400, 10, 400, 10], lineWidth: 7 },
  ]);
  assert.deepEqual(ids, [3, 4]);
  assert.deepEqual(drawing.snapshot().strokes, [
    { id: second, points: [50, 50], lineWidth: defaultLineWidth, role: 'eye' },
    { id: 3, points: [10, 10, 100, 10], lineWidth: 7 },
    { id: 4, points: [300, 10, 400, 10], lineWidth: 7 },
  ]);
  // Punkty po jednym, jak przy rysowaniu palcem: kolejka wysyłki liczy na to (jedno zdarzenie — jeden punkt).
  // Powtórzony punkt (400, 10) jest pominięty, jak w addPoint — host nie dostaje duplikatu.
  assert.deepEqual(changes, [
    { type: 'stroke-remove', id: first },
    { type: 'stroke-start', id: 3 },
    { type: 'stroke-points', id: 3, from: 1 },
    { type: 'stroke-end', id: 3 },
    { type: 'stroke-start', id: 4 },
    { type: 'stroke-points', id: 4, from: 1 },
    { type: 'stroke-end', id: 4 },
  ]);
  // Cofnięcie starcia to zamiana w drugą stronę: kawałki z powrotem na kreskę (z nowym identyfikatorem).
  assert.deepEqual(drawing.replaceStrokes([3, 4], [{ points: [10, 10, 200, 10, 400, 10], lineWidth: 7 }]), [5]);
  assert.deepEqual(drawing.strokes.map((stroke) => stroke.id), [second, 5]);
  assert.deepEqual(drawing.replaceStrokes([second], []), [], 'starcie w całości: samo usunięcie');
  assert.equal(validateSnapshot(drawing.snapshot()), null);
});

test('zamiana kresek jest w całości albo wcale', () => {
  const { drawing, changes } = recorded();
  const id = drawing.beginStroke(10, 10);
  drawing.addPoint(id, 20, 20);
  const before = drawing.snapshot();
  changes.length = 0;
  assert.equal(drawing.replaceStrokes([id, 999], [{ points: [1, 1] }]), null, 'jednej z kresek nie ma');
  assert.equal(drawing.replaceStrokes([id, id], []), null, 'ta sama kreska dwa razy');
  assert.equal(drawing.replaceStrokes([id], [{ points: [1, 1] }, { points: [2, NaN] }]), null, 'punkt NaN w drugiej kresce');
  assert.equal(drawing.replaceStrokes([id], [{ points: [1, 1], lineWidth: Infinity }]), null);
  assert.deepEqual(drawing.snapshot(), before);
  assert.deepEqual(changes, []);
  // Zły kształt danych to błąd programu, jak w beginStroke.
  assert.throws(() => drawing.replaceStrokes(id, []), TypeError);
  assert.throws(() => drawing.replaceStrokes([id], [{ points: [] }]), TypeError);
  assert.throws(() => drawing.replaceStrokes([id], [{ points: [1, 2, 3] }]), TypeError);
  assert.throws(() => drawing.replaceStrokes([id], [[1, 2]]), TypeError);
  assert.throws(() => drawing.replaceStrokes([id], [{ points: [1, 2], role: 'Oko' }]), TypeError);
  assert.deepEqual(drawing.snapshot(), before);
});

test('zamiana kresek pilnuje limitów dla stanu po zamianie', () => {
  const full = createDrawing();
  for (let i = 0; i < maxStrokes; i += 1) full.beginStroke(1, 1);
  const last = full.strokes.at(-1).id;
  assert.equal(full.replaceStrokes([last], [{ points: [1, 1] }, { points: [2, 2] }]), null, 'o jedną kreskę za dużo');
  assert.equal(full.strokes.length, maxStrokes);
  assert.equal(full.replaceStrokes([last], [{ points: [3, 3] }]).length, 1, 'kreska za kreskę mieści się');

  const dense = createDrawing();
  const id = dense.beginStroke(0, 0);
  for (let i = 1; i < maxPoints - 1; i += 1) dense.addPoint(id, i % 2, 0);
  const points = dense.getStroke(id).points.slice();
  assert.equal(dense.replaceStrokes([id], [{ points }, { points: [5, 5, 6, 6] }]), null, 'o jeden punkt za dużo');
  assert.equal(dense.replaceStrokes([id], [{ points }, { points: [5, 5] }]).length, 2, 'dokładnie na limicie');
  assert.equal(validateSnapshot(dense.snapshot()), null);
});

test('można cofnąć kreskę ze środka rysunku (np. na polecenie z sieci)', () => {
  const drawing = createDrawing();
  const ids = [drawing.beginStroke(1, 1), drawing.beginStroke(2, 2), drawing.beginStroke(3, 3)];
  drawing.removeStroke(ids[1]);
  assert.deepEqual(drawing.strokes.map((stroke) => stroke.id), [ids[0], ids[2]]);
  assert.equal(validateSnapshot(drawing.snapshot()), null);
});

test('wyczyszczenie usuwa kreski, zostawia kartkę i nie używa ponownie identyfikatorów', () => {
  const { drawing, changes } = recorded();
  drawing.setSheet(sheetFrame(1, 2));
  drawing.beginStroke(1, 1);
  changes.length = 0;
  assert.equal(drawing.clear(), true);
  assert.equal(drawing.clear(), false, 'pusty rysunek nie ma czego czyścić');
  assert.deepEqual(changes, [{ type: 'clear' }]);
  assert.equal(drawing.isEmpty, true);
  assert.equal(drawing.height, shortSide / minAspect);
  assert.equal(drawing.beginStroke(1, 1), 2);
  assert.equal(drawing.getStroke(1), undefined);
});

test('kartkę można zmienić tylko, gdy jest pusta', () => {
  const { drawing, changes } = recorded();
  assert.equal(drawing.setSheet(sheetFrame(336, 616)), true);
  assert.equal(drawing.setSheet(sheetFrame(336, 616)), false, 'bez zmiany nie ma zdarzenia');
  assert.deepEqual([drawing.width, drawing.height], [shortSide, 1833.3]);
  drawing.beginStroke(1, 1);
  assert.equal(drawing.setSheet(sheetFrame(2, 1)), false);
  assert.deepEqual([drawing.width, drawing.height], [shortSide, 1833.3]);
  assert.deepEqual(changes.map((change) => change.type), ['sheet', 'stroke-start']);
});

test('nieprawidłowe wymiary kartki to błąd programu', () => {
  const drawing = createDrawing();
  for (const frame of [null, {}, { width: 500, height: 500 }, { width: 3000, height: 1000 }, { width: NaN, height: 1000 }]) {
    assert.throws(() => drawing.setSheet(frame), TypeError, JSON.stringify(frame));
  }
});

test('migawka jest niezależną kopią', () => {
  const drawing = createDrawing();
  const id = drawing.beginStroke(1, 2);
  const copy = drawing.snapshot();
  copy.strokes[0].points.push(3, 4);
  copy.width = 7;
  assert.deepEqual(drawing.getStroke(id).points, [1, 2]);
  assert.equal(drawing.width, shortSide);
});

test('migawka po JSON wczytuje się do innego rysunku bez zmian', () => {
  const source = createDrawing();
  source.setSheet(sheetFrame(4, 3));
  const id = source.beginStroke(10.25, 20);
  source.addPoint(id, 30, 40);
  source.beginStroke(5, 5, { lineWidth: 4.5, role: 'body' });
  const text = JSON.stringify(source.snapshot());

  const { drawing: target, changes } = recorded();
  target.load(JSON.parse(text));
  assert.deepEqual(target.snapshot(), source.snapshot());
  assert.deepEqual(changes, [{ type: 'load' }]);
  // Model trzyma własne kopie, a nowe kreski nie dublują wczytanych identyfikatorów
  assert.equal(target.beginStroke(1, 1), 3);
});

test('po wczytaniu identyfikatora na granicy nowa kreska nie powstaje, zamiast dostać powtórzony numer', () => {
  const drawing = createDrawing();
  const { maxStrokeId } = APP_CONFIG.drawing;
  drawing.load({ ...validSnapshot(), strokes: [{ id: maxStrokeId, points: [1, 1] }] });
  assert.equal(drawing.beginStroke(2, 2), null);
  assert.equal(validateSnapshot(drawing.snapshot()), null);
});

test('wczytanie nieprawidłowej migawki niczego nie zmienia', () => {
  const { drawing, changes } = recorded();
  const id = drawing.beginStroke(1, 1);
  changes.length = 0;
  assert.throws(() => drawing.load({ ...validSnapshot(), version: 99 }), TypeError);
  assert.deepEqual(drawing.getStroke(id).points, [1, 1]);
  assert.deepEqual(changes, []);
});

test('walidacja przyjmuje poprawną migawkę', () => {
  assert.equal(validateSnapshot(validSnapshot()), null);
  assert.equal(validateSnapshot({ ...validSnapshot(), strokes: [] }), null);
});

test('walidacja odrzuca uszkodzone migawki', () => {
  const broken = (change) => {
    const value = validSnapshot();
    change(value);
    return value;
  };
  const cases = {
    'nie obiekt': null,
    tablica: [],
    'inna wersja': broken((v) => (v.version = 2)),
    'kartka bez stałego boku': broken((v) => (v.width = 900)),
    'kartka za długa': broken((v) => (v.height = shortSide / minAspect + 1)),
    'wymiary jako tekst': broken((v) => (v.width = '1000')),
    'brak kresek': broken((v) => delete v.strokes),
    'za dużo kresek': broken((v) => (v.strokes = Array.from({ length: maxStrokes + 1 }, (_, i) => ({ id: i + 1, points: [1, 1] })))),
    'kreska nie obiekt': broken((v) => (v.strokes[0] = 'x')),
    'identyfikator 0': broken((v) => (v.strokes[0].id = 0)),
    'identyfikator ułamkowy': broken((v) => (v.strokes[0].id = 1.5)),
    'identyfikator tekst': broken((v) => (v.strokes[0].id = '1')),
    'identyfikator ponad granicę': broken((v) => (v.strokes[0].id = APP_CONFIG.drawing.maxStrokeId + 1)),
    'powtórzony identyfikator': broken((v) => (v.strokes[1].id = 1)),
    'zła rola': broken((v) => (v.strokes[0].role = '<img>')),
    'rola null': broken((v) => (v.strokes[0].role = null)),
    'grubość poniżej granicy': broken((v) => (v.strokes[0].lineWidth = minLineWidth - 0.1)),
    'grubość ponad granicę': broken((v) => (v.strokes[0].lineWidth = maxLineWidth + 0.1)),
    'grubość tekst': broken((v) => (v.strokes[0].lineWidth = '8')),
    'grubość null': broken((v) => (v.strokes[0].lineWidth = null)),
    'grubość NaN': broken((v) => (v.strokes[0].lineWidth = NaN)),
    'brak punktów': broken((v) => (v.strokes[0].points = [])),
    'nieparzysta liczba współrzędnych': broken((v) => (v.strokes[0].points = [1, 2, 3])),
    'punkty nie tablica': broken((v) => (v.strokes[0].points = '1,2')),
    'współrzędna tekst': broken((v) => (v.strokes[0].points[1] = '20')),
    'współrzędna NaN': broken((v) => (v.strokes[0].points[0] = NaN)),
    'punkt poza kartką': broken((v) => (v.strokes[0].points[1] = 1500.1)),
    'punkt ujemny': broken((v) => (v.strokes[0].points[0] = -1)),
    'za dużo punktów': broken((v) => (v.strokes[0].points = new Array((maxPoints + 1) * 2).fill(1))),
  };
  for (const [name, value] of Object.entries(cases)) {
    assert.equal(typeof validateSnapshot(value), 'string', name);
  }
});

test('każda kartka z sheetFrame przechodzi walidację', () => {
  for (const [w, h] of [[1, 1], [336, 616], [736, 226], [1, 100], [100, 1], [1366, 650], [3, 4], [7, 5]]) {
    const value = { version: DRAWING_VERSION, ...sheetFrame(w, h), strokes: [] };
    assert.equal(validateSnapshot(value), null, `${w}×${h}`);
    assert.ok(value.width / value.height >= minAspect && value.width / value.height <= maxAspect);
  }
});

test('zdarzenia zmienione przez słuchacza docierają do wszystkich w kolejności zmian', () => {
  const drawing = createDrawing();
  // Pierwszy słuchacz dopasowuje kartkę po wyczyszczeniu — jak widok gościa
  drawing.subscribe((change) => {
    if (change.type === 'clear') drawing.setSheet(sheetFrame(2, 1));
  });
  const seen = [];
  drawing.subscribe((change) => seen.push(`${change.type}:${drawing.width}`));
  drawing.beginStroke(1, 1);
  drawing.clear();
  assert.deepEqual(seen, ['stroke-start:1000', 'clear:2000', 'sheet:2000']);
});

test('błąd jednego słuchacza nie zatrzymuje pozostałych', (t) => {
  const errors = t.mock.method(console, 'error', () => {});
  const drawing = createDrawing();
  drawing.subscribe(() => {
    throw new Error('awaria czytelnika');
  });
  const seen = [];
  drawing.subscribe((change) => seen.push(change.type));
  assert.equal(drawing.beginStroke(1, 1), 1);
  assert.deepEqual(seen, ['stroke-start']);
  assert.equal(errors.mock.callCount(), 1);
});

test('wypisany słuchacz nie dostaje zdarzeń', () => {
  const drawing = createDrawing();
  const seen = [];
  const unsubscribe = drawing.subscribe((change) => seen.push(change.type));
  unsubscribe();
  drawing.beginStroke(1, 1);
  assert.deepEqual(seen, []);
});
