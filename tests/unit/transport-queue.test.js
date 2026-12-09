import { test } from 'node:test';
import assert from 'node:assert/strict';
import { APP_CONFIG } from '../../src/config/app-config.js';
import { createDrawing, sheetFrame } from '../../src/drawing/strokes.js';
import { createDrawingReceiver } from '../../src/network/drawing-receiver.js';
import { createMessageDecoder, encodeMessage } from '../../src/network/protocol.js';
import { createTransportQueue } from '../../src/network/transport-queue.js';

const { pointBatchMs: BATCH, sendHighWaterBytes } = APP_CONFIG.network;

// Gość z kolejką na sztucznym zegarze. `congested` — czy w kanale czeka więcej niż próg; `send` — własna
// wysyłka zamiast zbierania wiadomości do `sent`.
function setup(t, { send, ...options } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  t.mock.method(console, 'info', () => {});
  const drawing = createDrawing();
  drawing.setSheet(sheetFrame(360, 560));
  const sent = [];
  const link = { open: true, congested: false };
  const queue = createTransportQueue(
    drawing,
    {
      send: send ?? ((message) => link.open && sent.push(message) > 0),
      bufferedAmount: () => (link.congested ? sendHighWaterBytes + 1 : 0),
    },
    options,
  );
  const tick = (ms) => t.mock.timers.tick(ms);
  return { drawing, queue, sent, link, tick };
}

const types = (messages) => messages.map((message) => message.type);

test('pierwsza zmiana po przerwie wychodzi od razu, kolejne punkty — jedną paczką po czasie paczki', (t) => {
  const { drawing, sent, tick } = setup(t);
  tick(1000);
  const id = drawing.beginStroke(10, 10, { lineWidth: 5 });
  assert.deepEqual(sent, [{ type: 'stroke-start', strokeId: id, x: 10, y: 10, lineWidth: 5 }]);
  drawing.addPoint(id, 20, 20);
  drawing.addPoint(id, 30, 30);
  drawing.addPoint(id, 40, 40);
  tick(BATCH - 1);
  assert.equal(sent.length, 1, 'przed czasem paczki nic więcej nie wychodzi');
  tick(1);
  assert.deepEqual(sent[1], { type: 'stroke-points', strokeId: id, from: 1, points: [20, 20, 30, 30, 40, 40] });
});

test('cofnięty zegar systemowy nie wstrzymuje punktów dłużej niż czas paczki', (t) => {
  const { drawing, sent, tick } = setup(t);
  tick(60_000);
  const id = drawing.beginStroke(10, 10);
  t.mock.timers.setTime(Date.now() - 60_000); // synchronizacja czasu w telefonie cofa zegar o minutę
  drawing.addPoint(id, 20, 20);
  tick(BATCH);
  assert.deepEqual(types(sent), ['stroke-start', 'stroke-points']);
});

test('koniec kreski wysyła zaległe punkty od razu', (t) => {
  const { drawing, sent, tick } = setup(t);
  tick(1000);
  const id = drawing.beginStroke(10, 10);
  drawing.addPoint(id, 20, 20);
  drawing.endStroke(id);
  assert.deepEqual(types(sent), ['stroke-start', 'stroke-points', 'stroke-end']);
  assert.deepEqual(sent[1].points, [20, 20]);
});

test('ciągłe rysowanie: najwyżej jedna wiadomość na czas paczki i komplet punktów po kolei', (t) => {
  const { drawing, sent, tick } = setup(t);
  tick(1000);
  const id = drawing.beginStroke(0, 0);
  for (let i = 1; i <= 100; i += 1) {
    tick(8); // ruch co 8 ms — 125 zdarzeń na sekundę, jak szybki palec
    drawing.addPoint(id, i * 5, i * 3);
  }
  drawing.endStroke(id);
  const batches = sent.filter((message) => message.type === 'stroke-points');
  assert.ok(batches.length <= Math.ceil(800 / BATCH) + 1, `${batches.length} paczek`);
  let next = 1;
  for (const batch of batches) {
    assert.equal(batch.from, next);
    next += batch.points.length / 2;
  }
  assert.deepEqual(batches.flatMap((batch) => batch.points), drawing.getStroke(id).points.slice(2));
});

test('cofnięcie kreski, której host nie zna, nie wysyła niczego', (t) => {
  const { drawing, queue, sent, tick } = setup(t);
  tick(1000);
  queue.sendSnapshot();
  const id = drawing.beginStroke(10, 10); // tuż po migawce — czeka na swoją kolej
  drawing.addPoint(id, 20, 20);
  drawing.removeStroke(id);
  tick(5 * BATCH);
  assert.deepEqual(types(sent), ['snapshot']);
});

test('cofnięcie znanej kreski: jej zaległe punkty przepadają, a host dostaje usunięcie', (t) => {
  const { drawing, sent, tick } = setup(t);
  tick(1000);
  const id = drawing.beginStroke(10, 10);
  drawing.addPoint(id, 20, 20);
  drawing.removeStroke(id);
  tick(BATCH);
  assert.deepEqual(sent, [
    { type: 'stroke-start', strokeId: id, x: 10, y: 10, lineWidth: APP_CONFIG.drawing.defaultLineWidth },
    { type: 'stroke-remove', strokeId: id },
  ]);
});

test('czyszczenie i nowa kartka: migawka zamiast zmian — zrobiona przy wysyłce, więc z późniejszymi kreskami', (t) => {
  const { drawing, sent, tick } = setup(t);
  tick(1000);
  const first = drawing.beginStroke(10, 10);
  drawing.addPoint(first, 20, 20);
  drawing.clear();
  drawing.setSheet(sheetFrame(800, 400));
  const second = drawing.beginStroke(50, 60);
  drawing.addPoint(second, 70, 80);
  tick(BATCH);
  assert.deepEqual(types(sent), ['stroke-start', 'snapshot']);
  assert.deepEqual(sent[1].drawing, drawing.snapshot());
  // Dalsze punkty idą od miejsca, w którym kończy się migawka.
  tick(BATCH);
  drawing.addPoint(second, 90, 100);
  assert.deepEqual(sent[2], { type: 'stroke-points', strokeId: second, from: 2, points: [90, 100] });
});

test('łącze nie nadąża: wysyłka czeka, a punkty łączą się w jedną paczkę', (t) => {
  const { drawing, sent, link, tick } = setup(t);
  tick(1000);
  link.congested = true;
  const id = drawing.beginStroke(10, 10);
  for (let i = 1; i <= 20; i += 1) {
    tick(20);
    drawing.addPoint(id, 10 + i, 10);
  }
  tick(1000);
  assert.equal(sent.length, 0, 'nic nie wychodzi, dopóki kanał jest pełny');
  link.congested = false;
  tick(BATCH);
  assert.deepEqual(types(sent), ['stroke-start', 'stroke-points']);
  assert.equal(sent[1].points.length / 2, 20);
});

test('przepełnienie: zamiast setek zaległych zmian — jedna migawka', (t) => {
  const { drawing, sent, link, tick } = setup(t, { maxPending: 10 });
  tick(1000);
  link.congested = true;
  for (let i = 0; i < 5; i += 1) {
    const id = drawing.beginStroke(10 + i, 10); // początek, punkt i koniec — trzy zmiany na kreskę
    drawing.addPoint(id, 20 + i, 20);
    drawing.endStroke(id);
  }
  link.congested = false;
  tick(BATCH);
  assert.deepEqual(types(sent), ['snapshot']);
  assert.equal(sent[0].drawing.strokes.length, 5);
});

test('zamknięte połączenie zatrzymuje wysyłkę — nowe połączenie zacznie od migawki', (t) => {
  const { drawing, queue, sent, link, tick } = setup(t);
  tick(1000);
  link.open = false;
  const id = drawing.beginStroke(10, 10);
  link.open = true;
  drawing.addPoint(id, 20, 20);
  drawing.endStroke(id);
  queue.sendSnapshot(); // zatrzymana kolejka ignoruje także prośbę o migawkę
  tick(5 * BATCH);
  assert.equal(sent.length, 0);
});

test('destroy kończy śledzenie rysunku i odwołuje zaległą wysyłkę', (t) => {
  const { drawing, queue, sent, tick } = setup(t);
  tick(1000);
  const id = drawing.beginStroke(10, 10);
  drawing.addPoint(id, 20, 20); // czeka na paczkę
  queue.destroy();
  drawing.endStroke(id);
  tick(5 * BATCH);
  assert.deepEqual(types(sent), ['stroke-start']);
});

test('przez prawdziwy protokół do hosta: losowe rysowanie, cofanie, czyszczenie i zatkane łącze — ten sam rysunek', (t) => {
  t.mock.method(console, 'warn', () => {});
  const host = createDrawing();
  let requests = 0;
  const receiver = createDrawingReceiver(host, { requestSnapshot: () => (requests += 1) });
  const decoder = createMessageDecoder({ sender: 'guest' });
  let frames = 0;
  // Wysyłka jak w sesji: koperta, ramki K-2, dekoder i odbiornik hosta.
  const deliver = (message) => {
    for (const frame of encodeMessage({ ...message, guestId: 'k3x9q2m7a1b4' })) {
      frames += 1;
      const result = decoder.decode(frame);
      if (result.status === 'error') throw new Error(`ramka odrzucona: ${result.error}`);
      if (result.status === 'message') receiver.apply(result.message);
    }
    return true;
  };
  const { drawing: guest, queue, link, tick } = setup(t, { send: deliver, maxPending: 40 });
  queue.sendSnapshot(); // jak po powitaniu

  let seed = 11;
  const random = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
  for (let round = 0; round < 250; round += 1) {
    if (random() < 0.1) link.congested = !link.congested;
    const roll = random();
    if (roll < 0.08 && !guest.isEmpty) {
      guest.removeStroke(guest.strokes[guest.strokes.length - 1].id);
    } else if (roll < 0.1) {
      guest.clear();
      guest.setSheet(sheetFrame(300 + random() * 900, 600));
    } else {
      const id = guest.beginStroke(random() * guest.width, random() * guest.height, { lineWidth: 3 + random() * 30 });
      const length = Math.floor(random() * 30);
      for (let i = 0; i < length; i += 1) {
        tick(Math.floor(random() * 20));
        guest.addPoint(id, random() * guest.width, random() * guest.height);
      }
      guest.endStroke(id);
    }
    tick(Math.floor(random() * 60));
  }
  link.congested = false;
  tick(10 * BATCH);
  assert.equal(requests, 0, 'host ani razu nie musiał prosić o migawkę');
  // Kreski bez identyfikatorów (host numeruje po swojemu): punkty i grubości.
  const shape = (drawing) => drawing.snapshot().strokes.map(({ id, ...stroke }) => stroke);
  assert.deepEqual(shape(host), shape(guest));
  assert.deepEqual([host.width, host.height], [guest.width, guest.height]);
  assert.ok(frames > 100, `${frames} ramek`);
});
