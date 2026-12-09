import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STATUS_STATES, statusLabel } from '../../src/ui/status-ui.js';

test('każdy stan ma opis dla hosta i dla gościa', () => {
  assert.deepEqual(STATUS_STATES, ['idle', 'waiting', 'connecting', 'connected', 'error']);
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
