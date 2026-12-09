import { test } from 'node:test';
import assert from 'node:assert/strict';
import { APP_CONFIG } from '../../src/config/app-config.js';
import { hostPeerId, loadPeerLibrary, openPeer } from '../../src/network/peer-manager.js';

const { signaling, iceServers, signalingTimeoutMs, connectTimeoutMs } = APP_CONFIG.network;

// Atrapa PeerJS: te same nazwy zdarzeń i metod, które peer-manager wywołuje w prawdziwej bibliotece.
class FakeEmitter {
  #handlers = new Map();
  on(name, handler) {
    if (!this.#handlers.has(name)) this.#handlers.set(name, new Set());
    this.#handlers.get(name).add(handler);
    return this;
  }
  off(name, handler) {
    this.#handlers.get(name)?.delete(handler);
    return this;
  }
  emit(name, ...args) {
    for (const handler of [...(this.#handlers.get(name) ?? [])]) handler(...args);
  }
}

class FakeConnection extends FakeEmitter {
  constructor(peer, options = {}) {
    super();
    this.peer = peer;
    this.serialization = options.serialization ?? 'binary';
    this.reliable = Boolean(options.reliable);
    this.open = false;
    this.closed = false;
    this.sent = [];
  }
  send(data) {
    this.sent.push(data);
  }
  // Jak w PeerJS: `close` dostaje tylko połączenie, które było otwarte.
  close() {
    this.closed = true;
    if (!this.open) return;
    this.open = false;
    this.emit('close');
  }
  simulateOpen() {
    this.open = true;
    this.emit('open');
  }
}

function fakeLibrary() {
  const peers = [];
  class Peer extends FakeEmitter {
    constructor(id, options) {
      super();
      this.requestedId = id;
      this.options = options;
      this.connections = [];
      this.destroyed = false;
      this.disconnected = false;
      peers.push(this);
    }
    connect(peerId, options) {
      if (this.disconnected) {
        this.emit('error', { type: 'disconnected' });
        return undefined;
      }
      const connection = new FakeConnection(peerId, options);
      this.connections.push(connection);
      return connection;
    }
    // Jak w PeerJS: ponownie rejestruje się tylko peer odłączony od serwera, a niezamknięty; inaczej wyjątek.
    reconnect() {
      if (!this.disconnected || this.destroyed) throw new Error('Peer nie jest odłączony od serwera.');
      this.reconnects = (this.reconnects ?? 0) + 1;
      this.disconnected = false;
    }
    // Utrata serwera w PeerJS: błąd `network`, a potem `disconnected`.
    loseServer() {
      this.emit('error', { type: 'network' });
      this.disconnected = true;
      this.emit('disconnected', this.requestedId);
    }
    destroy() {
      if (this.destroyed) return;
      this.destroyed = true;
      this.disconnected = true;
      this.emit('disconnected', this.requestedId);
      this.emit('close');
    }
  }
  return { peers, loadLibrary: async () => ({ Peer }) };
}

// openPeer czeka na bibliotekę, zanim utworzy peera — atrapa powstaje dopiero po mikrozadaniach.
const settle = () => new Promise((resolve) => setImmediate(resolve));

async function openedPeer({ roomCode, id = 'gosc-losowy' } = {}) {
  const library = fakeLibrary();
  const opening = openPeer({ roomCode }, library);
  await settle();
  const [peer] = library.peers;
  peer.emit('open', id);
  const handle = await opening;
  const events = [];
  handle.listen((event) => events.push(event));
  return { peer, handle, events };
}

test('identyfikator hosta: przedrostek i kod, zgodny z regułą identyfikatorów PeerJS', () => {
  assert.equal(hostPeerId('K7QM'), 'live-creature-K7QM');
  assert.match(hostPeerId('K7QM'), /^[A-Za-z0-9]+(?:[ _-][A-Za-z0-9]+)*$/);
});

test('host rejestruje się pod identyfikatorem pokoju, z sygnalizacją i ICE z konfiguracji', async () => {
  const library = fakeLibrary();
  const opening = openPeer({ roomCode: 'K7QM' }, library);
  await settle();
  const [peer] = library.peers;
  assert.equal(peer.requestedId, 'live-creature-K7QM');
  const { config, debug, ...server } = peer.options;
  assert.deepEqual(server, { ...signaling });
  assert.deepEqual(config.iceServers, iceServers);
  assert.notEqual(config.iceServers, iceServers, 'biblioteka dostaje kopię, nie zamrożoną konfigurację');
  assert.equal(debug, 0);
  peer.emit('open', 'live-creature-K7QM');
  assert.equal((await opening).id, 'live-creature-K7QM');
});

test('gość dostaje identyfikator losowy z serwera', async () => {
  const { peer, handle } = await openedPeer({ id: 'abc123' });
  assert.equal(peer.requestedId, undefined);
  assert.equal(handle.id, 'abc123');
});

test('błędy rejestracji mają własne kody, a peer zostaje zamknięty', async () => {
  const cases = [
    [{ type: 'unavailable-id' }, 'room-code-taken'],
    [{ type: 'network' }, 'signaling'],
    [{ type: 'server-error' }, 'signaling'],
    [{ type: 'browser-incompatible' }, 'unsupported'],
    [{ type: 'invalid-key' }, 'internal'],
    [{ type: 'toString' }, 'internal'],
    [new Error('bez typu'), 'internal'],
  ];
  for (const [peerError, code] of cases) {
    const library = fakeLibrary();
    const opening = openPeer({ roomCode: 'K7QM' }, library);
    await settle();
    library.peers[0].emit('error', peerError);
    await assert.rejects(opening, (error) => error.code === code && error.cause === peerError, String(peerError.type));
    assert.ok(library.peers[0].destroyed);
  }
});

test('serwer sygnalizacji nie odpowiada: po czasie błąd signaling', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const library = fakeLibrary();
  const opening = openPeer({ roomCode: 'K7QM' }, library);
  await settle();
  t.mock.timers.tick(signalingTimeoutMs);
  await assert.rejects(opening, { code: 'signaling' });
  assert.ok(library.peers[0].destroyed);
});

test('nieudane wczytanie biblioteki to błąd library (w Node plik PeerJS nie ma window)', async () => {
  await assert.rejects(loadPeerLibrary(), { code: 'library' });
  // Porażka nie zostaje zapamiętana na stałe: następna próba wczytuje od nowa i znowu zgłasza ten sam kod.
  await assert.rejects(openPeer({ roomCode: 'K7QM' }), { code: 'library' });
  assert.equal(globalThis.peerjs, undefined);
});

test('gość łączy się z hostem przez kanał raw i reliable; napisy płyną w obie strony', async () => {
  const { peer, handle } = await openedPeer();
  const linking = handle.connect('K7QM');
  const [conn] = peer.connections;
  assert.equal(conn.peer, 'live-creature-K7QM');
  assert.equal(conn.serialization, 'raw');
  assert.equal(conn.reliable, true);
  conn.simulateOpen();
  const link = await linking;
  assert.equal(link.remoteId, 'live-creature-K7QM');

  const events = [];
  link.listen((event) => events.push(event));
  assert.equal(link.send('{"a":1}'), true);
  assert.deepEqual(conn.sent, ['{"a":1}']);
  // Zajętość bufora: kanał WebRTC plus kolejka PeerJS (pełne ramki); bez kanału — zero.
  assert.equal(link.bufferedAmount(), 0);
  conn.dataChannel = { bufferedAmount: 5000 };
  assert.equal(link.bufferedAmount(), 5000);
  conn.bufferSize = 2;
  assert.equal(link.bufferedAmount(), 5000 + 2 * APP_CONFIG.network.maxFrameBytes);
  conn.emit('data', 'ramka');
  conn.emit('iceStateChanged', 'disconnected');
  conn.emit('close');
  conn.open = false;
  assert.equal(link.send('po zamknięciu'), false);
  assert.deepEqual(events, [
    { type: 'data', data: 'ramka' },
    { type: 'ice', state: 'disconnected' },
    { type: 'close' },
  ]);
});

test('brak pokoju: room-not-found i zamknięte połączenie; następna próba jest możliwa', async () => {
  const { peer, handle, events } = await openedPeer();
  const linking = handle.connect('K7QM');
  peer.emit('error', { type: 'peer-unavailable' });
  await assert.rejects(linking, { code: 'room-not-found' });
  assert.ok(peer.connections[0].closed);
  assert.deepEqual(events, [], 'błąd dotyczył łączenia, nie trafia drugi raz jako zdarzenie');

  const again = handle.connect('B86X');
  peer.connections[1].simulateOpen();
  assert.equal((await again).remoteId, 'live-creature-B86X');
});

test('porażka negocjacji ICE: p2p-failed i zamknięte połączenie', async () => {
  const { peer, handle } = await openedPeer();
  const linking = handle.connect('K7QM');
  peer.connections[0].emit('error', { type: 'negotiation-failed' });
  await assert.rejects(linking, { code: 'p2p-failed' });
  assert.ok(peer.connections[0].closed);
});

test('połączenie, które się nie otwiera: po czasie p2p-failed', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { peer, handle } = await openedPeer();
  const linking = handle.connect('K7QM');
  t.mock.timers.tick(connectTimeoutMs - 1);
  peer.connections[0].emit('iceStateChanged', 'checking');
  t.mock.timers.tick(1);
  await assert.rejects(linking, { code: 'p2p-failed' });
  assert.ok(peer.connections[0].closed);
});

test('drugie łączenie w trakcie pierwszego i łączenie bez serwera kończą się błędem', async () => {
  const { peer, handle, events } = await openedPeer();
  handle.connect('K7QM');
  await assert.rejects(handle.connect('B86X'), { code: 'internal' });
  peer.connections[0].simulateOpen();
  await settle();

  peer.disconnected = true;
  await assert.rejects(handle.connect('B86X'), { code: 'signaling' });
  assert.deepEqual(events.map((event) => event.error?.code), ['signaling']);
});

test('host przyjmuje tylko połączenia raw i reliable — i dopiero po ich otwarciu', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { peer, events } = await openedPeer({ roomCode: 'K7QM', id: 'live-creature-K7QM' });

  const guest = new FakeConnection('gosc1', { serialization: 'raw', reliable: true });
  peer.emit('connection', guest);
  assert.deepEqual(events, []);
  guest.simulateOpen();
  await settle();
  assert.equal(events.length, 1);
  assert.equal(events[0].type, 'incoming');
  assert.equal(events[0].link.remoteId, 'gosc1');

  const foreign = new FakeConnection('obcy', { serialization: 'binary', reliable: true });
  const unordered = new FakeConnection('obcy2', { serialization: 'raw', reliable: false });
  peer.emit('connection', foreign);
  peer.emit('connection', unordered);
  assert.ok(foreign.closed && unordered.closed);

  const silent = new FakeConnection('cichy', { serialization: 'raw', reliable: true });
  peer.emit('connection', silent);
  t.mock.timers.tick(connectTimeoutMs);
  await settle();
  assert.ok(silent.closed);
  assert.equal(events.length, 1, 'tylko połączenie, które się otworzyło');
});

test('zdarzenia sprzed listen() czekają w kolejce; błędy po rejestracji mają kody', async () => {
  const library = fakeLibrary();
  const opening = openPeer({ roomCode: 'K7QM' }, library);
  await settle();
  const [peer] = library.peers;
  peer.emit('open', 'live-creature-K7QM');
  const handle = await opening;
  peer.emit('disconnected', 'live-creature-K7QM');
  peer.emit('error', { type: 'socket-closed' });

  const events = [];
  handle.listen((event) => events.push(event));
  assert.equal(events[0].type, 'signaling-lost');
  assert.equal(events[1].type, 'error');
  assert.equal(events[1].error.code, 'signaling');
});

test('destroy: zamyka peera, przerywa łączenie i nie zgłasza własnego zamknięcia jako awarii', async () => {
  const { peer, handle, events } = await openedPeer();
  const linking = handle.connect('K7QM');
  handle.destroy();
  await assert.rejects(linking, { code: 'internal' });
  assert.ok(peer.destroyed);
  assert.ok(peer.connections[0].closed);
  peer.emit('error', { type: 'network' });
  assert.deepEqual(events, []);
});

test('utrata serwera: reconnect rejestruje peera ponownie, a udana rejestracja to signaling-restored', async () => {
  const { peer, handle, events } = await openedPeer({ roomCode: 'K7QM', id: 'live-creature-K7QM' });
  assert.equal(handle.reconnect(), false, 'peer połączony z serwerem');
  peer.loseServer();
  assert.deepEqual(
    events.map((event) => event.error?.code ?? event.type),
    ['signaling', 'signaling-lost'],
  );
  assert.equal(handle.reconnect(), true);
  assert.equal(peer.reconnects, 1);
  assert.equal(handle.reconnect(), false, 'rejestracja już trwa');
  peer.emit('open', 'live-creature-K7QM');
  assert.equal(events.at(-1).type, 'signaling-restored');
  assert.equal(handle.id, 'live-creature-K7QM');

  peer.loseServer();
  handle.destroy();
  assert.equal(handle.reconnect(), false, 'zamknięty peer nie wraca');
  const count = events.length;
  peer.emit('open', 'live-creature-K7QM');
  assert.equal(events.length, count);
});
