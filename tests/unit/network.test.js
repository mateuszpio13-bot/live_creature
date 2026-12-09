import { test } from 'node:test';
import assert from 'node:assert/strict';
import { APP_CONFIG } from '../../src/config/app-config.js';
import { createHistory } from '../../src/drawing/history.js';
import { createDrawing, sheetFrame } from '../../src/drawing/strokes.js';
import { createGuestSession, createHostSession } from '../../src/network/network.js';
import { PROTOCOL_VERSION, createMessageDecoder, encodeMessage } from '../../src/network/protocol.js';
import { isValidRoomCode } from '../../src/network/room-code.js';

const { maxRoomCodeAttempts, handshakeTimeoutMs, closeLingerMs, pointBatchMs, sendHighWaterBytes } = APP_CONFIG.network;

// Sieć w pamięci z API peer-manager.js: uchwyt peera (listen, connect, destroy) i połączenia (send, close,
// listen, bufferedAmount). Ramki docierają asynchronicznie (setImmediate), jak w prawdziwym kanale; zegary
// setTimeout testy przestawiają ręcznie. `buffered` udaje bajty czekające w kanale (zatkane łącze).
function createFakeNetwork() {
  const rooms = new Map();
  const handles = [];
  const pairs = [];
  /** błędy, którymi kończą się kolejne rejestracje hosta (np. zajęty kod) */
  const hostOpenErrors = [];
  let nextGuest = 1;

  const codeError = (code) => Object.assign(new Error(code), { code });

  function eventQueue() {
    let listener = null;
    const queued = [];
    return {
      emit: (event) => (listener ? listener(event) : queued.push(event)),
      listen(next) {
        listener = next;
        while (queued.length) listener(queued.shift());
      },
    };
  }

  function createLink(remoteId) {
    const events = eventQueue();
    let other = null;
    const link = {
      remoteId,
      open: true,
      sent: [],
      buffered: 0,
      bufferedAmount: () => link.buffered,
      connectTo(peer) {
        other = peer;
      },
      send(text) {
        if (!link.open) return false;
        link.sent.push(text);
        setImmediate(() => other.receive(text));
        return true;
      },
      receive(text) {
        if (link.open) events.emit({ type: 'data', data: text });
      },
      // Jak w PeerJS: zamykający dostaje `close` od razu, druga strona — po chwili.
      close() {
        if (!link.open) return;
        link.open = false;
        events.emit({ type: 'close' });
        setImmediate(() => other.closeByRemote());
      },
      closeByRemote() {
        if (!link.open) return;
        link.open = false;
        events.emit({ type: 'close' });
      },
      listen: events.listen,
    };
    return link;
  }

  async function openPeer({ roomCode } = {}) {
    if (roomCode !== undefined) {
      const failure = hostOpenErrors.shift();
      if (failure) throw codeError(failure);
      if (rooms.has(roomCode)) throw codeError('room-code-taken');
    }
    const events = eventQueue();
    const links = [];
    const handle = {
      id: roomCode === undefined ? `gosc-${nextGuest++}` : `live-creature-${roomCode}`,
      roomCode,
      destroyed: false,
      listen: events.listen,
      events,
      links,
      async connect(code) {
        const room = rooms.get(code);
        if (!room) throw codeError('room-not-found');
        const guestSide = createLink(room.id);
        const hostSide = createLink(handle.id);
        guestSide.connectTo(hostSide);
        hostSide.connectTo(guestSide);
        links.push(guestSide);
        room.links.push(hostSide);
        pairs.push({ guestSide, hostSide });
        setImmediate(() => room.events.emit({ type: 'incoming', link: hostSide }));
        return guestSide;
      },
      destroy() {
        if (handle.destroyed) return;
        handle.destroyed = true;
        if (roomCode !== undefined) rooms.delete(roomCode);
        for (const link of links) link.close();
      },
    };
    if (roomCode !== undefined) rooms.set(roomCode, handle);
    handles.push(handle);
    return handle;
  }

  return {
    openPeer,
    rooms,
    handles,
    pairs,
    hostOpenErrors,
    // Zerwanie sieci: obie strony dowiadują się o zamknięciu, nikt go nie zlecił.
    cutAll() {
      for (const { guestSide, hostSide } of pairs) {
        guestSide.closeByRemote();
        hostSide.closeByRemote();
      }
    },
  };
}

// Ramki krążą przez setImmediate — kilka obrotów pętli wystarcza na powitanie i odpowiedzi.
async function settle(rounds = 20) {
  for (let i = 0; i < rounds; i += 1) await new Promise((resolve) => setImmediate(resolve));
}

function record(session) {
  const states = [];
  const messages = [];
  session.subscribe((event) => {
    if (event.type === 'state') states.push(event.error ? `${event.state}:${event.error}` : event.state);
    else messages.push(event.message);
  });
  return { states, messages };
}

// Date też: kolejka rysunku odmierza czas paczki zegarem.
async function connectedPair(t, { net = createFakeNetwork(), hostDrawing, guestDrawing } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const host = createHostSession({ drawing: hostDrawing, openPeer: net.openPeer });
  const hostLog = record(host);
  await host.open();
  const guest = createGuestSession({ drawing: guestDrawing, openPeer: net.openPeer });
  const guestLog = record(guest);
  const joining = guest.join(host.roomCode);
  await settle();
  assert.equal(await joining, true);
  return { net, host, hostLog, guest, guestLog };
}

test('host otwiera pokój: opening → waiting, z poprawnym kodem w zdarzeniu', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const net = createFakeNetwork();
  const host = createHostSession({ openPeer: net.openPeer });
  const events = [];
  host.subscribe((event) => events.push(event));
  const code = await host.open();
  assert.ok(isValidRoomCode(code), code);
  assert.equal(host.roomCode, code);
  assert.deepEqual(events.map((event) => event.state), ['opening', 'waiting']);
  assert.equal(events[1].roomCode, code);
  assert.ok(net.rooms.has(code));
  await assert.rejects(host.open(), /tylko raz/);
});

test('zajęty kod: host losuje nowy bez pokazywania błędu; po wyczerpaniu prób — room-code-taken', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const net = createFakeNetwork();
  net.hostOpenErrors.push('room-code-taken', 'room-code-taken');
  const host = createHostSession({ openPeer: net.openPeer });
  const { states } = record(host);
  assert.ok(await host.open());
  assert.deepEqual(states, ['opening', 'waiting']);
  assert.equal(net.handles.length, 1);

  const unlucky = createFakeNetwork();
  unlucky.hostOpenErrors.push(...Array(maxRoomCodeAttempts).fill('room-code-taken'));
  const host2 = createHostSession({ openPeer: unlucky.openPeer });
  const log2 = record(host2);
  assert.equal(await host2.open(), null);
  assert.deepEqual(log2.states, ['opening', 'error:room-code-taken']);
  assert.equal(unlucky.hostOpenErrors.length, 0, `${maxRoomCodeAttempts} prób`);
});

test('błąd serwera przy otwieraniu pokoju: stan error z kodem', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const net = createFakeNetwork();
  net.hostOpenErrors.push('signaling');
  const host = createHostSession({ openPeer: net.openPeer });
  const { states } = record(host);
  assert.equal(await host.open(), null);
  assert.deepEqual(states, ['opening', 'error:signaling']);
  assert.equal(host.send({ type: 'snapshot-request' }), false);
});

test('gość z kodem w złym formacie: invalid-code, bez łączenia', async () => {
  const net = createFakeNetwork();
  const guest = createGuestSession({ openPeer: net.openPeer });
  const { states } = record(guest);
  assert.equal(await guest.join('ABCD'), false);
  assert.deepEqual(states, ['error:invalid-code']);
  assert.equal(net.handles.length, 0);
  assert.throws(() => createGuestSession({ guestId: 'ZŁY' }), TypeError);
});

test('nieistniejący pokój: room-not-found', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const net = createFakeNetwork();
  const guest = createGuestSession({ openPeer: net.openPeer });
  const { states } = record(guest);
  assert.equal(await guest.join('K7QM'), false);
  assert.deepEqual(states, ['connecting', 'error:room-not-found']);
  assert.ok(net.handles[0].destroyed, 'peer gościa zwolniony');
});

test('powitanie: obie strony połączone dopiero po hello → welcome; wiadomości płyną z guestId', async (t) => {
  const { host, hostLog, guest, guestLog } = await connectedPair(t);
  assert.deepEqual(guestLog.states, ['connecting', 'connected']);
  assert.deepEqual(hostLog.states, ['opening', 'waiting', 'connecting', 'connected']);
  assert.equal(host.guestId, guest.guestId);

  assert.equal(guest.send({ type: 'stroke-end', strokeId: 1 }), true);
  assert.equal(host.send({ type: 'creature', alive: true }), true);
  // Rysunek ponad jedną ramkę: idzie w częściach i wraca w całości.
  const points = Array.from({ length: 6000 }, (_, i) => (i % 2 ? 999.9 : 1999.9));
  const drawing = { version: 1, width: 2000, height: 1000, strokes: [{ id: 7, points }] };
  assert.equal(guest.send({ type: 'snapshot', drawing }), true);
  await settle();

  assert.deepEqual(hostLog.messages, [
    { type: 'stroke-end', guestId: guest.guestId, strokeId: 1 },
    { type: 'snapshot', guestId: guest.guestId, drawing },
  ]);
  assert.deepEqual(guestLog.messages, [{ type: 'creature', guestId: guest.guestId, alive: true }]);
});

test('pokój zajęty: drugi gość dostaje room-busy, pierwszy zostaje połączony', async (t) => {
  const { net, host, hostLog, guest } = await connectedPair(t);
  const intruder = createGuestSession({ openPeer: net.openPeer });
  const { states } = record(intruder);
  const joining = intruder.join(host.roomCode);
  await settle();
  assert.equal(await joining, false);
  assert.deepEqual(states, ['connecting', 'error:room-busy']);
  assert.equal(host.state, 'connected');
  assert.equal(host.guestId, guest.guestId);
  assert.equal(hostLog.states.at(-1), 'connected');
  t.mock.timers.tick(closeLingerMs);
  await settle();
  assert.equal(guest.state, 'connected');
});

test('ten sam gość nowym połączeniem (odświeżenie strony) zastępuje stare', async (t) => {
  const { net, host, hostLog, guest } = await connectedPair(t);
  const again = createGuestSession({ guestId: guest.guestId, openPeer: net.openPeer });
  const againLog = record(again);
  const joining = again.join(host.roomCode);
  await settle();
  assert.equal(await joining, true);
  assert.equal(guest.state, 'disconnected', 'stare połączenie zamknięte przez hosta');
  assert.equal(host.state, 'connected');
  assert.ok(!hostLog.states.slice(3).includes('waiting'), 'host nie pokazuje „czekam na gościa” w trakcie podmiany');
  host.send({ type: 'snapshot-request' });
  await settle();
  assert.deepEqual(againLog.messages, [{ type: 'snapshot-request', guestId: guest.guestId }]);
});

test('gość wychodzi (bye): host wraca do czekania i nie ma do kogo wysyłać', async (t) => {
  const { host, hostLog, guest, guestLog } = await connectedPair(t);
  guest.close();
  assert.equal(guest.state, 'closed');
  await settle();
  assert.equal(host.state, 'waiting');
  assert.equal(host.guestId, null);
  assert.equal(host.send({ type: 'creature', alive: false }), false);
  assert.equal(guest.send({ type: 'stroke-end', strokeId: 1 }), false);
  assert.deepEqual(hostLog.messages, [], 'bye nie trafia do aplikacji jako wiadomość');
  assert.equal(guestLog.states.at(-1), 'closed');
});

test('zerwanie sieci: gość disconnected, host czeka na powrót gościa', async (t) => {
  const { net, host, guest } = await connectedPair(t);
  net.cutAll();
  await settle();
  assert.equal(guest.state, 'disconnected');
  assert.equal(host.state, 'waiting');
  assert.ok(net.handles.find((handle) => handle.roomCode === undefined).destroyed, 'peer gościa zwolniony');
});

test('host zamyka pokój: gość dostaje room-closed, peer hosta znika po chwili', async (t) => {
  const { net, host, guest } = await connectedPair(t);
  host.close();
  assert.equal(host.state, 'closed');
  await settle();
  assert.equal(guest.state, 'error');
  assert.equal(guest.error, 'room-closed');
  const hostHandle = net.handles.find((handle) => handle.roomCode !== undefined);
  assert.equal(hostHandle.destroyed, false, 'pożegnanie ma czas dojść');
  t.mock.timers.tick(closeLingerMs);
  assert.equal(hostHandle.destroyed, true);
  assert.equal(net.rooms.size, 0);
});

test('host nie odpowiada na powitanie: gość kończy z błędem handshake', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const net = createFakeNetwork();
  await net.openPeer({ roomCode: 'K7QM' }); // „host”, który niczego nie odsyła
  const guest = createGuestSession({ openPeer: net.openPeer });
  const { states } = record(guest);
  const joining = guest.join('K7QM');
  await settle();
  t.mock.timers.tick(handshakeTimeoutMs);
  assert.equal(await joining, false);
  assert.deepEqual(states, ['connecting', 'error:handshake']);
});

test('połączenie bez powitania jest zamykane po czasie i nie blokuje pokoju', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const net = createFakeNetwork();
  const host = createHostSession({ openPeer: net.openPeer });
  await host.open();
  const silent = await (await net.openPeer()).connect(host.roomCode);
  await settle();
  assert.equal(host.state, 'connecting');
  t.mock.timers.tick(handshakeTimeoutMs);
  await settle();
  assert.equal(host.state, 'waiting');
  assert.equal(silent.open, false);
});

test('inna wersja protokołu: host odmawia (protocol) i czeka dalej; gość rozpoznaje starszego hosta', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const net = createFakeNetwork();
  const host = createHostSession({ openPeer: net.openPeer });
  await host.open();
  const newer = await (await net.openPeer()).connect(host.roomCode);
  const replies = [];
  newer.listen((event) => event.type === 'data' && replies.push(JSON.parse(event.data)));
  newer.send(JSON.stringify({ protocol: PROTOCOL_VERSION + 1, type: 'hello', guestId: 'nowszygosc12' }));
  await settle();
  assert.deepEqual(replies, [{ protocol: PROTOCOL_VERSION, type: 'reject', guestId: 'nowszygosc12', reason: 'protocol' }]);
  t.mock.timers.tick(closeLingerMs);
  await settle();
  assert.equal(newer.open, false);
  assert.equal(host.state, 'waiting');

  // Gość i host w innej wersji: odpowiedź hosta nie przechodzi przez dekoder gościa.
  const olderHost = await net.openPeer({ roomCode: 'B86X' });
  olderHost.listen((event) => {
    if (event.type !== 'incoming') return;
    event.link.listen((linkEvent) => {
      if (linkEvent.type !== 'data') return;
      const { guestId } = JSON.parse(linkEvent.data);
      event.link.send(JSON.stringify({ protocol: PROTOCOL_VERSION + 1, type: 'welcome', guestId }));
    });
  });
  const guest = createGuestSession({ openPeer: net.openPeer });
  const { states } = record(guest);
  const joining = guest.join('B86X');
  await settle();
  assert.equal(await joining, false);
  assert.deepEqual(states, ['connecting', 'error:protocol']);
});

test('host pomija wiadomości przed powitaniem, z cudzym guestId i po odmowie', async (t) => {
  const { net, host, hostLog, guest } = await connectedPair(t);
  const rogue = await (await net.openPeer()).connect(host.roomCode);
  const send = (message) => encodeMessage(message).forEach((frame) => rogue.send(frame));
  send({ type: 'stroke-end', guestId: 'obcygosc1234', strokeId: 3 }); // przed powitaniem
  send({ type: 'hello', guestId: 'obcygosc1234' }); // pokój zajęty → odmowa
  send({ type: 'hello', guestId: guest.guestId }); // po odmowie — bez znaczenia, choć to „właściwy” gość
  await settle();
  assert.deepEqual(hostLog.messages, []);
  assert.equal(host.guestId, guest.guestId);
  assert.equal(guest.state, 'connected');

  // Ramka z identyfikatorem innego gościa na połączeniu przyjętego gościa też nie przechodzi.
  const guestLink = net.pairs[0].guestSide;
  encodeMessage({ type: 'stroke-end', guestId: 'obcygosc1234', strokeId: 4 }).forEach((frame) => guestLink.send(frame));
  await settle();
  assert.deepEqual(hostLog.messages, []);
});

test('zamknięcie w trakcie łączenia: closed, join kończy się false, peer zwolniony', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const net = createFakeNetwork();
  const host = createHostSession({ openPeer: net.openPeer });
  await host.open();
  const guest = createGuestSession({ openPeer: net.openPeer });
  const { states } = record(guest);
  const joining = guest.join(host.roomCode);
  guest.close();
  await settle();
  assert.equal(await joining, false);
  assert.deepEqual(states, ['connecting', 'closed']);
  t.mock.timers.tick(closeLingerMs + handshakeTimeoutMs);
  await settle();
  assert.ok(net.handles.filter((handle) => handle.roomCode === undefined).every((handle) => handle.destroyed));
  assert.equal(host.state, 'waiting');
});

test('dekoder gościa w teście czyta odmowę hosta — kontrola atrapy', () => {
  // Atrapa przenosi ramki bez zmian; tu tylko upewnienie, że odmowa to poprawna wiadomość K-2.
  const [frame] = encodeMessage({ type: 'reject', guestId: 'abcdefgh1234', reason: 'room-busy' });
  assert.equal(createMessageDecoder({ sender: 'host' }).decode(frame).message.reason, 'room-busy');
});

// --- Rysunek na żywo (E3-06) ---

// Rysunek bez identyfikatorów kresek: host numeruje kreski po swojemu (K-2), porównuje się kartkę, kształt i grubość.
function picture(drawing) {
  const { version, width, height, strokes } = drawing.snapshot();
  return { version, width, height, strokes: strokes.map(({ id, ...stroke }) => stroke) };
}

function drawingPair() {
  const hostDrawing = createDrawing();
  const guestDrawing = createDrawing();
  guestDrawing.setSheet(sheetFrame(360, 560));
  return { hostDrawing, guestDrawing };
}

// Czas mija, a ramki dochodzą.
async function pass(t, ms) {
  t.mock.timers.tick(ms);
  await settle();
}

const sentOfType = (link, type) => link.sent.filter((frame) => frame.includes(`"type":"${type}"`)).length;

test('rysunek na żywo: host ma ten sam rysunek co gość po kreskach, cofaniu, czyszczeniu i ponownym połączeniu', async (t) => {
  const { hostDrawing, guestDrawing } = drawingPair();
  // Kreska sprzed dołączenia przychodzi w migawce zaraz po powitaniu.
  const early = guestDrawing.beginStroke(10, 10);
  guestDrawing.addPoint(early, 50, 80);
  guestDrawing.endStroke(early);
  const { net, host, hostLog, guest, guestLog } = await connectedPair(t, { hostDrawing, guestDrawing });
  assert.deepEqual(picture(hostDrawing), picture(guestDrawing));

  let seed = 5;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const anywhere = () => [random() * guestDrawing.width, random() * guestDrawing.height];
  // Losowe rysowanie z cofaniem, czyszczeniem (z nową kartką) i chwilami zatkanego łącza.
  async function drawRandomly(rounds) {
    const link = net.pairs.at(-1).guestSide;
    for (let round = 0; round < rounds; round += 1) {
      if (random() < 0.1) link.buffered = link.buffered ? 0 : sendHighWaterBytes + 1;
      const roll = random();
      if (roll < 0.12 && !guestDrawing.isEmpty) {
        guestDrawing.removeStroke(guestDrawing.strokes.at(-1).id);
      } else if (roll < 0.16) {
        guestDrawing.clear();
        guestDrawing.setSheet(sheetFrame(300 + random() * 900, 600));
      } else {
        const id = guestDrawing.beginStroke(...anywhere(), { lineWidth: 3 + random() * 30 });
        const length = Math.floor(random() * 25);
        for (let i = 0; i < length; i += 1) {
          t.mock.timers.tick(Math.floor(random() * 20));
          guestDrawing.addPoint(id, ...anywhere());
          if (random() < 0.2) await settle(2); // część ramek dochodzi w trakcie kreski
        }
        guestDrawing.endStroke(id);
      }
      await pass(t, Math.floor(random() * 60));
    }
    link.buffered = 0;
    await pass(t, pointBatchMs);
  }

  await drawRandomly(120);
  assert.deepEqual(picture(hostDrawing), picture(guestDrawing));
  assert.ok(sentOfType(net.pairs[0].guestSide, 'stroke-points') > 50, 'punkty idą jako zmiany, nie tylko migawki');

  // Zerwanie w połowie kreski: gość rysuje i cofa bez połączenia; nowa sesja zaczyna od migawki,
  // a dalsze punkty tej samej kreski idą już jako zmiany.
  const open = guestDrawing.beginStroke(100, 100);
  guestDrawing.addPoint(open, 120, 130);
  await pass(t, pointBatchMs);
  net.cutAll();
  await settle();
  assert.equal(guest.state, 'disconnected');
  assert.equal(host.state, 'waiting');
  guestDrawing.addPoint(open, 140, 160);
  const finished = guestDrawing.strokes.find((stroke) => stroke.id !== open);
  if (finished) guestDrawing.removeStroke(finished.id);
  const again = createGuestSession({ guestId: guest.guestId, drawing: guestDrawing, openPeer: net.openPeer });
  const againLog = record(again);
  const joining = again.join(host.roomCode);
  await settle();
  assert.equal(await joining, true);
  assert.deepEqual(picture(hostDrawing), picture(guestDrawing));
  guestDrawing.addPoint(open, 160, 190);
  guestDrawing.endStroke(open);
  await pass(t, pointBatchMs);
  assert.deepEqual(picture(hostDrawing), picture(guestDrawing));

  await drawRandomly(60);
  assert.deepEqual(picture(hostDrawing), picture(guestDrawing));
  const hostSides = net.pairs.map((pair) => pair.hostSide);
  assert.equal(hostSides.reduce((sum, link) => sum + sentOfType(link, 'snapshot-request'), 0), 0, 'host ani razu nie prosił o migawkę');
  assert.deepEqual(hostLog.messages, [], 'wiadomości rysunku nie trafiają do subskrybentów hosta');
  assert.deepEqual([...guestLog.messages, ...againLog.messages], []);
});

test('rozjazd u hosta: prośba o migawkę, gość odsyła migawkę i rysunki znów są równe', async (t) => {
  const warnings = t.mock.method(console, 'warn', () => {});
  const { hostDrawing, guestDrawing } = drawingPair();
  const { net, guestLog } = await connectedPair(t, { hostDrawing, guestDrawing });
  const id = guestDrawing.beginStroke(20, 20);
  guestDrawing.addPoint(id, 40, 40);
  await pass(t, pointBatchMs);
  assert.equal(hostDrawing.strokes.length, 1);

  // Host gubi kreskę — dalsze punkty nie mają gdzie trafić, więc host nie zgaduje, tylko prosi o migawkę.
  hostDrawing.removeStroke(hostDrawing.strokes[0].id);
  guestDrawing.addPoint(id, 60, 70);
  guestDrawing.endStroke(id);
  await pass(t, pointBatchMs);
  assert.deepEqual(picture(hostDrawing), picture(guestDrawing));
  assert.equal(sentOfType(net.pairs[0].hostSide, 'snapshot-request'), 1);
  assert.equal(sentOfType(net.pairs[0].guestSide, 'snapshot'), 2, 'po powitaniu i na prośbę');
  assert.deepEqual(guestLog.messages, [], 'prośbę obsługuje sesja gościa, nie aplikacja');
  assert.equal(warnings.mock.callCount(), 1);

  // Po migawce zmiany znowu płyną normalnie.
  const next = guestDrawing.beginStroke(200, 300);
  guestDrawing.addPoint(next, 210, 320);
  guestDrawing.endStroke(next);
  await pass(t, pointBatchMs);
  assert.deepEqual(picture(hostDrawing), picture(guestDrawing));
});

test('gumka u gościa: host ma ten sam rysunek po starciach i ich cofnięciach, także przy zatkanym łączu', async (t) => {
  const { hostDrawing, guestDrawing } = drawingPair();
  const { net, hostLog } = await connectedPair(t, { hostDrawing, guestDrawing });
  const link = net.pairs[0].guestSide;
  let seed = 11;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const anywhere = () => [random() * guestDrawing.width, random() * guestDrawing.height];
  // Kreski jak rysowane ręką: krokami po kilkadziesiąt jednostek, a nie skokami przez całą kartkę.
  for (let s = 0; s < 40; s += 1) {
    let [x, y] = anywhere();
    const id = guestDrawing.beginStroke(x, y, { lineWidth: 3 + random() * 30 });
    for (let i = 0; i < 30; i += 1) {
      [x, y] = [x + random() * 80 - 40, y + random() * 80 - 40];
      guestDrawing.addPoint(id, x, y);
    }
    guestDrawing.endStroke(id);
  }
  await pass(t, pointBatchMs);
  assert.deepEqual(picture(hostDrawing), picture(guestDrawing));

  // Starcia gumką (kilka ruchów od dotknięcia do puszczenia) przeplatane „Cofnij” z historii gościa,
  // także kilka razy z rzędu — przywrócone kreski idą do hosta jako nowe kreski.
  const history = createHistory(guestDrawing);
  let erased = 0;
  let undone = 0;
  for (let round = 0; round < 200; round += 1) {
    if (random() < 0.1) link.buffered = link.buffered ? 0 : sendHighWaterBytes + 1;
    if (history.canUndo && random() < 0.3) {
      history.undo();
      undone += 1;
    } else {
      let [x, y] = anywhere();
      const count = guestDrawing.strokes.length;
      history.eraseAlong([x, y, x, y]);
      for (let move = 0; move < 4; move += 1) {
        const [fromX, fromY] = [x, y];
        [x, y] = [x + random() * 60 - 30, y + random() * 60 - 30];
        history.eraseAlong([fromX, fromY, x, y]);
        if (random() < 0.3) await settle(2); // część ramek dochodzi w trakcie starcia
      }
      history.endErase();
      if (guestDrawing.strokes.length !== count) erased += 1;
    }
    await pass(t, Math.floor(random() * 60));
  }
  link.buffered = 0;
  await pass(t, pointBatchMs);

  assert.ok(erased > 30 && undone > 30, `starcia zmieniające liczbę kresek: ${erased}, cofnięcia: ${undone}`);
  assert.deepEqual(picture(hostDrawing), picture(guestDrawing));
  assert.ok(sentOfType(link, 'stroke-remove') > 10, 'starcia idą jako zmiany, nie tylko migawki');
  assert.equal(sentOfType(net.pairs[0].hostSide, 'snapshot-request'), 0, 'host ani razu nie prosił o migawkę');
  assert.deepEqual(hostLog.messages, []);
});

test('po wyjściu gościa zmiany rysunku nie idą już do sieci', async (t) => {
  const { hostDrawing, guestDrawing } = drawingPair();
  const { net, host, guest } = await connectedPair(t, { hostDrawing, guestDrawing });
  const link = net.pairs[0].guestSide;
  guest.close();
  const sent = link.sent.length;
  const id = guestDrawing.beginStroke(5, 5);
  guestDrawing.addPoint(id, 9, 9);
  guestDrawing.endStroke(id);
  await pass(t, pointBatchMs);
  assert.equal(link.sent.length, sent, 'połączenie żyje jeszcze chwilę po pożegnaniu, ale nic już nim nie idzie');
  assert.equal(host.state, 'waiting');
  assert.equal(hostDrawing.strokes.length, 0);
});
