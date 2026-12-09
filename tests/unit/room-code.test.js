import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guestSearch, normalizeRoomCode, roomCodeFromSearch } from '../../src/network/room-code.js';

test('bez kodu w adresie nie ma pokoju', () => {
  assert.equal(roomCodeFromSearch(''), '');
  assert.equal(roomCodeFromSearch('?room='), '');
  assert.equal(roomCodeFromSearch('?room=%20%20'), '');
  assert.equal(roomCodeFromSearch('?inne=1'), '');
});

test('?room=KOD daje ujednolicony kod', () => {
  assert.equal(roomCodeFromSearch('?room=ABCD'), 'ABCD');
  assert.equal(roomCodeFromSearch('?room=ab%20cd&x=1'), 'ABCD');
});

test('kod wpisany przez gościa prowadzi do tego samego adresu co link', () => {
  assert.equal(guestSearch(' ab cd '), '?room=ABCD');
  assert.equal(roomCodeFromSearch(guestSearch('x/y&z')), 'X/Y&Z');
  assert.equal(normalizeRoomCode(null), '');
});
