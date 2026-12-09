import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attachPointerInput } from '../../src/drawing/input.js';
import { createDrawing, sheetFrame } from '../../src/drawing/strokes.js';

// Kartka 200×100 px CSS w miejscu (10, 20) na ekranie; rysunek 2000×1000 jednostek — 10 jednostek na piksel.
class FakeSheet extends EventTarget {
  captured = new Set();
  style = { touchAction: '', userSelect: 'text' };
  rect = { left: 10, top: 20, width: 200, height: 100 };
  getBoundingClientRect() {
    return this.rect;
  }
  setPointerCapture(id) {
    this.captured.add(id);
  }
  releasePointerCapture(id) {
    this.captured.delete(id);
  }
}

/** Zdarzenie wskaźnika w punkcie (x, y) kartki, w pikselach od jej lewego górnego rogu. */
function pointer(type, x, y, extra = {}) {
  return Object.assign(new Event(type), { pointerId: 1, button: 0, clientX: 10 + x, clientY: 20 + y, ...extra });
}

function setup() {
  const element = new FakeSheet();
  const drawing = createDrawing();
  drawing.setSheet(sheetFrame(2, 1));
  const changes = [];
  drawing.subscribe((change) => changes.push(change.type));
  const input = attachPointerInput(element, drawing);
  const send = (type, x, y, extra) => element.dispatchEvent(pointer(type, x, y, extra));
  const points = () => drawing.strokes.map((stroke) => stroke.points);
  return { element, drawing, changes, input, send, points };
}

test('przeciągnięcie tworzy kreskę w jednostkach rysunku i przechwytuje wskaźnik', () => {
  const { element, changes, send, points } = setup();
  send('pointerdown', 10, 10);
  assert.deepEqual([...element.captured], [1]);
  send('pointermove', 20, 15);
  send('pointerup', 30, 50);
  assert.deepEqual(points(), [[100, 100, 200, 150, 300, 500]]);
  assert.deepEqual(changes, ['stroke-start', 'stroke-points', 'stroke-points', 'stroke-end']);
});

test('kolejne przeciągnięcia dają kolejne kreski', () => {
  const { drawing, send, points } = setup();
  send('pointerdown', 0, 0);
  send('pointerup', 10, 0);
  send('pointerdown', 50, 50, { pointerId: 7 });
  send('pointermove', 60, 50, { pointerId: 7 });
  send('pointerup', 60, 50, { pointerId: 7 });
  assert.deepEqual(points(), [[0, 0, 100, 0], [500, 500, 600, 500]]);
  assert.deepEqual(drawing.strokes.map((stroke) => stroke.id), [1, 2]);
});

test('stuknięcie zostawia kropkę', () => {
  const { send, points } = setup();
  send('pointerdown', 40, 40);
  send('pointerup', 40, 40);
  assert.deepEqual(points(), [[400, 400]]);
});

test('punkty pośrednie z getCoalescedEvents trafiają do kreski', () => {
  const { send, points } = setup();
  send('pointerdown', 0, 0);
  const coalesced = [pointer('pointermove', 5, 0), pointer('pointermove', 10, 0), pointer('pointermove', 15, 0)];
  send('pointermove', 15, 0, { getCoalescedEvents: () => coalesced });
  send('pointerup', 15, 0);
  assert.deepEqual(points(), [[0, 0, 50, 0, 100, 0, 150, 0]]);
});

test('punkty w ruchu bliżej niż próg w pikselach ekranu są pomijane', () => {
  const { send, points } = setup(); // domyślny próg: 2 px
  send('pointerdown', 0, 0);
  for (const x of [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4.5]) send('pointermove', x, 0);
  assert.deepEqual(points(), [[0, 0, 20, 0, 45, 0]]);
});

test('punkt puszczenia jest zapisywany zawsze, nawet tuż przy poprzednim', () => {
  const { send, points } = setup();
  send('pointerdown', 0, 0);
  send('pointermove', 1, 0);
  send('pointerup', 1, 0);
  assert.deepEqual(points(), [[0, 0, 10, 0]]);
});

test('punkt odrzucony na krawędzi nie przesuwa odniesienia próbkowania', () => {
  const { send, points } = setup();
  send('pointerdown', 199, 50);
  send('pointermove', 210, 50); // poza kartką: przylega do krawędzi x = 2000
  send('pointermove', 220, 50); // ten sam punkt na krawędzi — model go odrzuca
  send('pointermove', 211, 51); // 1,41 px od ostatniego zapisanego (210, 50) — pominięty
  send('pointermove', 212, 52); // 2,83 px od (210, 50) — zapisany
  assert.deepEqual(points(), [[1990, 500, 2000, 500, 2000, 520]]);
});

test('ruch bez wciśnięcia i inne przyciski nie rysują', () => {
  const { send, points } = setup();
  send('pointermove', 5, 5);
  send('pointerdown', 5, 5, { button: 2 }); // prawy przycisk myszy
  send('pointerdown', 5, 5, { button: 5 }); // gumka pióra
  send('pointermove', 9, 9);
  send('pointerup', 9, 9);
  assert.deepEqual(points(), []);
});

const FINGER = { pointerType: 'touch', isPrimary: true };
const SECOND_FINGER = { pointerId: 2, pointerType: 'touch', isPrimary: false };

test('drugi palec nie zaczyna kreski, dopóki pierwszy rysuje', () => {
  const { send, points } = setup();
  send('pointerdown', 0, 0, FINGER);
  send('pointerdown', 50, 50, SECOND_FINGER);
  send('pointermove', 60, 60, SECOND_FINGER);
  send('pointermove', 10, 0, FINGER);
  send('pointerup', 60, 60, SECOND_FINGER);
  send('pointerup', 20, 0, FINGER);
  assert.deepEqual(points(), [[0, 0, 100, 0, 200, 0]]);
});

test('nowy główny palec kończy kreskę palca, którego puszczenie przepadło', () => {
  const { send, points } = setup();
  send('pointerdown', 0, 0, FINGER);
  send('pointermove', 10, 0, FINGER);
  // Bez pointerup i pointercancel: nowe dotknięcie ma inny numer, a jest główne — poprzedni palec nie istnieje.
  const next = { ...FINGER, pointerId: 3 };
  send('pointerdown', 50, 50, next);
  send('pointerup', 60, 50, next);
  assert.deepEqual(points(), [[0, 0, 100, 0], [500, 500, 600, 500]]);
});

test('główny wskaźnik innego rodzaju nie przerywa rysującego palca', () => {
  const { send, points } = setup();
  send('pointerdown', 0, 0, FINGER);
  send('pointerdown', 50, 50, { pointerId: 4, pointerType: 'mouse', isPrimary: true });
  send('pointerup', 10, 0, FINGER);
  assert.deepEqual(points(), [[0, 0, 100, 0]]);
});

test('koniec kreski poza kartką przylega do jej krawędzi', () => {
  const { send, points } = setup();
  send('pointerdown', 100, 50);
  send('pointermove', 250, 50); // w prawo poza kartkę
  send('pointerup', 100, -40); // w górę poza kartkę
  assert.deepEqual(points(), [[1000, 500, 2000, 500, 1000, 0]]);
});

test('anulowanie zostawia narysowaną część bez położenia z anulowania', () => {
  const { changes, send, points } = setup();
  send('pointerdown', 0, 0);
  send('pointermove', 10, 0);
  send('pointercancel', 0, 0);
  send('pointermove', 30, 0); // już po anulowaniu
  assert.deepEqual(points(), [[0, 0, 100, 0]]);
  assert.equal(changes.at(-1), 'stroke-end');
});

test('utrata przechwycenia w trakcie kreski kończy ją, a po puszczeniu niczego nie psuje', () => {
  const { changes, send, points } = setup();
  send('pointerdown', 0, 0);
  send('pointerup', 10, 0);
  send('lostpointercapture', 0, 0); // zwykła kolejność po puszczeniu
  send('pointerdown', 50, 0);
  send('lostpointercapture', 0, 0);
  send('pointermove', 60, 0);
  assert.deepEqual(points(), [[0, 0, 100, 0], [500, 0]]);
  assert.deepEqual(changes.filter((type) => type === 'stroke-end').length, 2);
});

test('ponowne „w dół” tego samego wskaźnika kończy zgubioną kreskę i zaczyna nową', () => {
  const { send, points } = setup();
  send('pointerdown', 0, 0);
  send('pointermove', 10, 0);
  send('pointerdown', 50, 50); // puszczenie przepadło
  send('pointerup', 60, 50);
  assert.deepEqual(points(), [[0, 0, 100, 0], [500, 500, 600, 500]]);
});

test('kartka bez rozmiaru i pełny rysunek nie zaczynają kreski', () => {
  const { element, drawing, send, points } = setup();
  element.rect = { left: 0, top: 0, width: 0, height: 0 };
  send('pointerdown', 5, 5);
  assert.deepEqual(points(), []);
  assert.equal(element.captured.size, 0);

  element.rect = { left: 10, top: 20, width: 200, height: 100 };
  while (drawing.beginStroke(1, 1) !== null);
  const count = drawing.strokes.length;
  send('pointerdown', 5, 5);
  send('pointermove', 6, 6);
  assert.equal(drawing.strokes.length, count);
  assert.equal(element.captured.size, 0);
});

test('kartka blokuje gesty przeglądarki i zaznaczanie, a po zniszczeniu wraca do poprzednich stylów', () => {
  const { element, input } = setup();
  assert.deepEqual(element.style, { touchAction: 'none', userSelect: 'none' });
  input.destroy();
  assert.deepEqual(element.style, { touchAction: '', userSelect: 'text' });
});

test('menu kontekstowe i gesty dotyku na kartce są zablokowane tylko do zniszczenia wejścia', () => {
  const { element, input } = setup();
  const blocked = (type) => {
    const event = new Event(type, { cancelable: true });
    element.dispatchEvent(event);
    return event.defaultPrevented;
  };
  assert.equal(blocked('contextmenu'), true);
  assert.equal(blocked('touchstart'), true);
  input.destroy();
  assert.equal(blocked('contextmenu'), false);
  assert.equal(blocked('touchstart'), false);
});

test('zniszczenie w trakcie kreski kończy ją i odpina nasłuch', () => {
  const { element, changes, input, send, points } = setup();
  send('pointerdown', 0, 0);
  input.destroy();
  assert.equal(element.captured.size, 0);
  assert.equal(changes.at(-1), 'stroke-end');
  send('pointermove', 10, 0);
  send('pointerdown', 50, 50);
  assert.deepEqual(points(), [[0, 0]]);
});
