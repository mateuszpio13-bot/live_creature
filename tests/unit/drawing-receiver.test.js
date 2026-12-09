import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDrawing, sheetFrame } from '../../src/drawing/strokes.js';
import { createDrawingReceiver } from '../../src/network/drawing-receiver.js';

// Host z odbiornikiem; ostrzeżenia o rozjeździe wyciszone — liczy się prośba o migawkę.
function setup(t) {
  t.mock.method(console, 'warn', () => {});
  const host = createDrawing();
  let requests = 0;
  const receiver = createDrawingReceiver(host, { requestSnapshot: () => (requests += 1) });
  return { host, receiver, requests: () => requests };
}

const snapshotOf = (strokes, frame = { width: 1000, height: 1500 }) => ({ version: 1, ...frame, strokes });
const pointsOf = (drawing) => drawing.strokes.map((stroke) => stroke.points);

test('migawka zastępuje rysunek hosta, a identyfikatory z migawki są wspólne', (t) => {
  const { host, receiver } = setup(t);
  host.beginStroke(1, 1);
  const strokes = [{ id: 7, points: [10, 10, 20, 20], lineWidth: 6 }];
  assert.equal(receiver.apply({ type: 'snapshot', drawing: snapshotOf(strokes) }), true);
  assert.deepEqual(host.snapshot(), snapshotOf(strokes));
  receiver.apply({ type: 'stroke-points', strokeId: 7, from: 2, points: [30, 30] });
  assert.deepEqual(pointsOf(host), [[10, 10, 20, 20, 30, 30]]);
});

test('kreska gościa dostaje własny numer u hosta — punkty, koniec i usunięcie trafiają w nią przez mapę', (t) => {
  const { host, receiver, requests } = setup(t);
  receiver.apply({ type: 'snapshot', drawing: snapshotOf([{ id: 1, points: [5, 5] }, { id: 2, points: [6, 6] }]) });
  // Gość cofnął kreskę 3, zanim host ją zobaczył — jego następna kreska ma numer 4, a u hosta 3.
  receiver.apply({ type: 'stroke-start', strokeId: 4, x: 100, y: 200, lineWidth: 5.5 });
  receiver.apply({ type: 'stroke-points', strokeId: 4, from: 1, points: [110, 210, 120, 220] });
  receiver.apply({ type: 'stroke-end', strokeId: 4 });
  assert.deepEqual(host.getStroke(3).points, [100, 200, 110, 210, 120, 220]);
  assert.equal(host.getStroke(3).lineWidth, 5.5, 'grubość gościa, a nie domyślna');
  receiver.apply({ type: 'stroke-remove', strokeId: 4 });
  assert.equal(host.getStroke(3), undefined);
  assert.deepEqual(pointsOf(host), [[5, 5], [6, 6]]);
  assert.equal(requests(), 0);
});

test('punkty nie od tego miejsca: prośba o migawkę, a do niej zmiany są pomijane', (t) => {
  const { host, receiver, requests } = setup(t);
  receiver.apply({ type: 'snapshot', drawing: snapshotOf([]) });
  receiver.apply({ type: 'stroke-start', strokeId: 1, x: 10, y: 10 });
  receiver.apply({ type: 'stroke-points', strokeId: 1, from: 3, points: [40, 40] }); // brakuje punktów 1–2
  assert.equal(requests(), 1);
  assert.equal(receiver.waitingForSnapshot, true);
  receiver.apply({ type: 'stroke-points', strokeId: 1, from: 4, points: [50, 50] });
  receiver.apply({ type: 'stroke-start', strokeId: 2, x: 1, y: 1 });
  receiver.apply({ type: 'stroke-remove', strokeId: 1 });
  assert.deepEqual(pointsOf(host), [[10, 10]], 'zmiany w oczekiwaniu na migawkę nic nie zmieniają');
  assert.equal(requests(), 1, 'jedna prośba na jeden rozjazd');

  receiver.apply({ type: 'snapshot', drawing: snapshotOf([{ id: 1, points: [10, 10, 20, 20, 30, 30, 40, 40, 50, 50] }]) });
  assert.equal(receiver.waitingForSnapshot, false);
  receiver.apply({ type: 'stroke-points', strokeId: 1, from: 5, points: [60, 60] });
  assert.equal(host.getStroke(1).points.length / 2, 6);
});

test('każdy rodzaj rozjazdu kończy się prośbą o migawkę', (t) => {
  const cases = [
    ['punkty nieznanej kreski', [{ type: 'stroke-points', strokeId: 9, from: 1, points: [1, 1] }]],
    ['koniec nieznanej kreski', [{ type: 'stroke-end', strokeId: 9 }]],
    ['usunięcie nieznanej kreski', [{ type: 'stroke-remove', strokeId: 9 }]],
    [
      'powtórzony start kreski',
      [
        { type: 'stroke-start', strokeId: 1, x: 1, y: 1 },
        { type: 'stroke-start', strokeId: 1, x: 2, y: 2 },
      ],
    ],
    [
      'punkty już usuniętej kreski',
      [
        { type: 'stroke-start', strokeId: 1, x: 1, y: 1 },
        { type: 'stroke-remove', strokeId: 1 },
        { type: 'stroke-points', strokeId: 1, from: 1, points: [2, 2] },
      ],
    ],
    [
      // Ten sam punkt dwa razy: model hosta go nie przyjmie, a gość (ten sam model) nigdy go nie wyśle.
      'punkt, którego model nie przyjmuje',
      [
        { type: 'stroke-start', strokeId: 1, x: 1, y: 1 },
        { type: 'stroke-points', strokeId: 1, from: 1, points: [1, 1] },
      ],
    ],
  ];
  for (const [label, messages] of cases) {
    const { receiver, requests } = setup(t);
    receiver.apply({ type: 'snapshot', drawing: snapshotOf([]) });
    for (const message of messages) receiver.apply(message);
    assert.equal(requests(), 1, label);
  }
});

test('migawka po rozjeździe zastępuje też mapę: stare numery gościa nic już nie znaczą', (t) => {
  const { host, receiver, requests } = setup(t);
  receiver.apply({ type: 'snapshot', drawing: snapshotOf([]) });
  receiver.apply({ type: 'stroke-start', strokeId: 3, x: 1, y: 1 });
  receiver.apply({ type: 'snapshot', drawing: snapshotOf([{ id: 8, points: [9, 9] }], { width: 2000, height: 1000 }) });
  assert.deepEqual([host.width, host.height], [2000, 1000]);
  receiver.apply({ type: 'stroke-points', strokeId: 3, from: 1, points: [2, 2] });
  assert.equal(requests(), 1);
});

test('wiadomości spoza rysunku zostają dla wywołującego', (t) => {
  const { host, receiver } = setup(t);
  for (const type of ['hello', 'bye', 'ping', 'pong', 'snapshot-request', 'creature', 'toString', '__proto__']) {
    assert.equal(receiver.apply({ type }), false, type);
  }
  assert.equal(host.isEmpty, true);
});

test('host odtwarza rysunek gościa z jego zmian: kreski, punkty, cofanie, czyszczenie i nowa kartka', (t) => {
  const { host, receiver, requests } = setup(t);
  const guest = createDrawing();
  guest.setSheet(sheetFrame(360, 560));
  // Zmiany gościa jako wiadomości K-2 — każda osobno, bez paczek (paczki to sprawa kolejki wysyłki).
  guest.subscribe((change) => {
    const stroke = guest.getStroke(change.id);
    if (change.type === 'stroke-start') {
      const { lineWidth } = stroke;
      receiver.apply({ type: 'stroke-start', strokeId: change.id, x: stroke.points[0], y: stroke.points[1], lineWidth });
    } else if (change.type === 'stroke-points') {
      const points = stroke.points.slice(change.from * 2, change.from * 2 + 2);
      receiver.apply({ type: 'stroke-points', strokeId: change.id, from: change.from, points });
    } else if (change.type === 'stroke-end' || change.type === 'stroke-remove') {
      receiver.apply({ type: change.type, strokeId: change.id });
    } else {
      receiver.apply({ type: 'snapshot', drawing: guest.snapshot() }); // clear, sheet, load (K-2)
    }
  });
  receiver.apply({ type: 'snapshot', drawing: guest.snapshot() }); // po powitaniu

  let seed = 7;
  const random = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
  for (let round = 0; round < 300; round += 1) {
    const roll = random();
    if (roll < 0.08 && !guest.isEmpty) {
      guest.removeStroke(guest.strokes[guest.strokes.length - 1].id);
    } else if (roll < 0.1) {
      guest.clear();
      guest.setSheet(sheetFrame(400 + random() * 800, 600)); // pusta kartka dopasowuje się do ekranu
    } else {
      const id = guest.beginStroke(random() * guest.width, random() * guest.height, { lineWidth: 3 + random() * 30 });
      const length = Math.floor(random() * 20);
      for (let i = 0; i < length; i += 1) guest.addPoint(id, random() * guest.width, random() * guest.height);
      guest.endStroke(id);
    }
  }
  assert.equal(requests(), 0);
  assert.deepEqual([host.width, host.height], [guest.width, guest.height]);
  assert.deepEqual(pointsOf(host), pointsOf(guest));
  assert.deepEqual(host.strokes.map((s) => s.lineWidth), guest.strokes.map((s) => s.lineWidth));
});
