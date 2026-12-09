import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NOTICE_ACTIONS, STATUS_STATES, connectionNotice, statusLabel } from '../../src/ui/status-ui.js';

test('każdy stan ma opis dla hosta i dla gościa', () => {
  assert.deepEqual(STATUS_STATES, ['idle', 'waiting', 'connecting', 'connected', 'reconnecting', 'disconnected', 'error']);
  for (const role of ['host', 'guest']) {
    for (const state of STATUS_STATES) assert.ok(statusLabel(role, state).length > 0);
  }
  assert.equal(statusLabel('guest', 'connected'), 'Połączono');
});

test('nieznany stan lub rola to błąd, a nie pusty napis', () => {
  assert.throws(() => statusLabel('host', 'paused'));
  assert.throws(() => statusLabel('host', 'constructor'));
  assert.throws(() => statusLabel('admin', 'idle'));
});

// Kody błędów, które może zgłosić sieć (peer-manager.js i network.js), oraz stan `disconnected`.
const HOST_CODES = ['library', 'unsupported', 'signaling', 'room-code-taken', 'internal'];
const GUEST_CODES = [
  'library',
  'unsupported',
  'signaling',
  'room-not-found',
  'p2p-failed',
  'internal',
  'invalid-code',
  'room-busy',
  'protocol',
  'handshake',
  'room-closed',
  'room-gone',
  'disconnected',
];

const ALL_HANDLERS = Object.fromEntries(Object.keys(NOTICE_ACTIONS).map((key) => [key, () => key]));

test('każdy kod błędu ma własny komunikat: co się stało i co zrobić', () => {
  const generic = connectionNotice('guest', 'internal');
  for (const [role, codes] of [['host', HOST_CODES], ['guest', GUEST_CODES]]) {
    for (const code of codes) {
      const notice = connectionNotice(role, code, ALL_HANDLERS);
      assert.ok(notice.title.length > 0 && notice.text.length > 0, `${role}/${code}`);
      if (code !== 'internal') assert.notEqual(notice.text, generic.text, `${role}/${code} ma tylko ogólny komunikat`);
      for (const action of notice.actions) assert.ok(Object.values(NOTICE_ACTIONS).includes(action.label));
      // Tylko przeglądarka bez WebRTC nie ma wyjścia w tej aplikacji — reszta proponuje co najmniej jedno działanie.
      if (code !== 'unsupported') assert.ok(notice.actions.length > 0, `${role}/${code} bez działania`);
    }
  }
  // Host mówi o pokoju, który nie powstał — gość o połączeniu z pokojem.
  assert.notEqual(connectionNotice('host', 'signaling').title, connectionNotice('guest', 'signaling').title);
});

test('przyciski: tylko działania z obsługą, pierwsze z nich jest główne', () => {
  const calls = [];
  const notice = connectionNotice('guest', 'room-not-found', {
    'change-code': () => calls.push('change-code'),
    reload: () => calls.push('reload'),
  });
  assert.deepEqual(
    notice.actions.map(({ label, primary }) => [label, primary]),
    [['Wpisz inny kod', true]],
  );
  notice.actions[0].onSelect();
  assert.deepEqual(calls, ['change-code']);
  assert.deepEqual(connectionNotice('guest', 'room-not-found').actions, []);
  assert.deepEqual(
    connectionNotice('guest', 'room-busy', ALL_HANDLERS).actions.map(({ label, primary }) => [label, primary]),
    [['Spróbuj ponownie', true], ['Wpisz inny kod', false]],
  );
});

test('nieznany kod dostaje ogólny komunikat zamiast pustego miejsca', () => {
  assert.deepEqual(connectionNotice('guest', 'coś-nowego'), connectionNotice('guest', 'internal'));
  assert.deepEqual(connectionNotice('host', 'toString'), connectionNotice('host', 'internal'));
  assert.throws(() => connectionNotice('admin', 'signaling'));
});
