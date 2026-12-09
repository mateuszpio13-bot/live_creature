import { test } from 'node:test';
import assert from 'node:assert/strict';
import { APP_CONFIG } from '../../src/config/app-config.js';
import { keepDrawing } from '../../src/drawing/drawing-storage.js';
import { createDrawing, sheetFrame } from '../../src/drawing/strokes.js';

const { saveDelayMs } = APP_CONFIG.drawing;
const KEY = 'live-creature.guestDrawing';

// Magazyn jak sessionStorage: napisy pod kluczami, z licznikiem zapisów.
function memoryStorage(initial = {}) {
  const items = new Map(Object.entries(initial));
  return {
    writes: 0,
    getItem: (key) => (items.has(key) ? items.get(key) : null),
    setItem(key, value) {
      this.writes += 1;
      items.set(key, String(value));
    },
    saved: () => JSON.parse(items.get(KEY) ?? 'null'),
  };
}

function drawStroke(drawing, x, y) {
  const id = drawing.beginStroke(x, y);
  drawing.addPoint(id, x + 30, y + 40);
  drawing.endStroke(id);
  return id;
}

function guestDrawing() {
  const drawing = createDrawing();
  drawing.setSheet(sheetFrame(360, 560));
  return drawing;
}

test('rysunek wraca po odświeżeniu: ten sam pokój — te same kreski, kartka i identyfikatory', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const storage = memoryStorage();
  const before = guestDrawing();
  const kept = keepDrawing(before, { roomCode: 'K7QM', storage });
  assert.equal(kept.restored, false, 'w pustej karcie nie ma czego przywracać');
  drawStroke(before, 50, 60);
  drawStroke(before, 200, 300);
  kept.destroy();

  const after = createDrawing();
  const again = keepDrawing(after, { roomCode: 'K7QM', storage });
  assert.equal(again.restored, true);
  assert.deepEqual(after.snapshot(), before.snapshot());
});

test('inny pokój zaczyna od pustej kartki, a zapis poprzedniego zostaje do pierwszej zmiany', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const storage = memoryStorage();
  const first = guestDrawing();
  keepDrawing(first, { roomCode: 'K7QM', storage }).save();
  drawStroke(first, 10, 10);

  const other = createDrawing();
  const kept = keepDrawing(other, { roomCode: 'AB23', storage });
  assert.equal(kept.restored, false);
  assert.equal(other.isEmpty, true);
  assert.equal(storage.saved().roomCode, 'K7QM');
  drawStroke(other, 5, 5);
  t.mock.timers.tick(saveDelayMs);
  assert.equal(storage.saved().roomCode, 'AB23');
});

test('zapis po skończonej kresce, najwyżej raz na saveDelayMs; punkty w trakcie kreski nie zapisują', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const storage = memoryStorage();
  const drawing = guestDrawing();
  keepDrawing(drawing, { roomCode: 'K7QM', storage });
  const id = drawing.beginStroke(10, 10);
  for (let i = 1; i <= 50; i += 1) drawing.addPoint(id, 10 + i * 3, 10 + i * 2);
  t.mock.timers.tick(5 * saveDelayMs);
  assert.equal(storage.writes, 0, 'kreska w trakcie');
  drawing.endStroke(id);
  for (let i = 0; i < 20; i += 1) drawStroke(drawing, 100 + i, 100);
  t.mock.timers.tick(saveDelayMs - 1);
  assert.equal(storage.writes, 0, 'zapis czeka na odstęp');
  t.mock.timers.tick(1);
  assert.equal(storage.writes, 1, 'wiele zmian — jeden zapis');
  assert.equal(storage.saved().drawing.strokes.length, 21);
  drawing.clear();
  t.mock.timers.tick(saveDelayMs);
  assert.equal(storage.writes, 2);
  assert.equal(storage.saved().drawing.strokes.length, 0, 'wyczyszczenie też trafia do zapisu');
});

test('save() zapisuje od razu, także kreskę w trakcie, i odwołuje zaległy zapis', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const storage = memoryStorage();
  const drawing = guestDrawing();
  const kept = keepDrawing(drawing, { roomCode: 'K7QM', storage });
  drawStroke(drawing, 10, 10);
  const id = drawing.beginStroke(300, 300);
  drawing.addPoint(id, 320, 330);
  kept.save();
  assert.equal(storage.writes, 1);
  assert.equal(storage.saved().drawing.strokes.length, 2);
  t.mock.timers.tick(saveDelayMs);
  assert.equal(storage.writes, 1, 'zaległy zapis odwołany');
});

test('destroy zapisuje zaległą zmianę i kończy śledzenie', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const storage = memoryStorage();
  const drawing = guestDrawing();
  const kept = keepDrawing(drawing, { roomCode: 'K7QM', storage });
  drawStroke(drawing, 10, 10);
  kept.destroy();
  assert.equal(storage.writes, 1);
  drawStroke(drawing, 50, 50);
  t.mock.timers.tick(5 * saveDelayMs);
  assert.equal(storage.writes, 1);
  kept.destroy();
  assert.equal(storage.writes, 1, 'bez zaległej zmiany destroy nic nie zapisuje');
});

test('zły zapis w karcie jest pomijany: pusta kartka, bez wyjątku', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const warnings = t.mock.method(console, 'warn', () => {});
  const valid = { version: 1, width: 1000, height: 1500, strokes: [{ id: 1, points: [1, 2], lineWidth: 9.5 }] };
  const cases = [
    'nie-json{',
    'null',
    '42',
    JSON.stringify({ roomCode: 'K7QM' }),
    JSON.stringify({ roomCode: 'K7QM', drawing: { ...valid, version: 99 } }),
    JSON.stringify({ roomCode: 'K7QM', drawing: { ...valid, strokes: [{ id: 1, points: [1] }] } }),
  ];
  for (const stored of cases) {
    const drawing = createDrawing();
    const kept = keepDrawing(drawing, { roomCode: 'K7QM', storage: memoryStorage({ [KEY]: stored }) });
    assert.equal(kept.restored, false, stored);
    assert.equal(drawing.isEmpty, true, stored);
  }
  assert.equal(warnings.mock.callCount() > 0, true, 'nieprawidłowy rysunek zostawia ślad w dzienniku');
  const drawing = createDrawing();
  assert.equal(keepDrawing(drawing, { roomCode: 'K7QM', storage: memoryStorage({ [KEY]: JSON.stringify({ roomCode: 'K7QM', drawing: valid }) }) }).restored, true);
});

test('bez magazynu albo z magazynem, który rzuca: rysowanie działa, nic nie wraca', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const warnings = t.mock.method(console, 'warn', () => {});
  const none = guestDrawing();
  const kept = keepDrawing(none, { roomCode: 'K7QM', storage: null });
  assert.equal(kept.restored, false);
  drawStroke(none, 10, 10);
  kept.save();

  const blocked = {
    getItem() {
      throw new Error('SecurityError');
    },
    setItem() {
      throw new Error('QuotaExceededError');
    },
  };
  const drawing = guestDrawing();
  const failing = keepDrawing(drawing, { roomCode: 'K7QM', storage: blocked });
  assert.equal(failing.restored, false);
  drawStroke(drawing, 10, 10);
  assert.doesNotThrow(() => t.mock.timers.tick(saveDelayMs));
  assert.equal(drawing.strokes.length, 1);
  assert.equal(warnings.mock.callCount(), 1, 'nieudany zapis zgłoszony raz');
});
