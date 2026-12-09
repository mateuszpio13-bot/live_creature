import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLogger } from '../../src/utils/logger.js';

function setup(options = {}) {
  const calls = [];
  const record = (level) => (...args) => calls.push([level, ...args]);
  let time = 0;
  const log = createLogger({
    sink: { error: record('error'), warn: record('warn'), info: record('info') },
    repeatWindowMs: 1000,
    maxTrackedKeys: 3,
    now: () => time,
    ...options,
  });
  return { calls, log, advance: (ms) => (time += ms) };
}

test('powtórka w oknie czasowym jest pomijana, a następny wpis podaje ich liczbę', () => {
  const { calls, log, advance } = setup();
  assert.equal(log.error('net', new Error('timeout')), true);
  advance(100);
  assert.equal(log.error('net', new Error('timeout')), false);
  assert.equal(log.error('net', new Error('timeout')), false);
  assert.equal(log.error('net', new Error('inny')), true);
  assert.equal(calls.length, 2);
  assert.equal(calls[0][1], '[net] timeout');
  advance(1000);
  assert.equal(log.error('net', new Error('timeout')), true);
  assert.equal(calls[2][1], '[net] timeout (pominięte powtórzenia: 2)');
});

test('druga awaria po upływie okna znowu trafia do logu', () => {
  const { calls, log, advance } = setup();
  log.warn('net', 'rozłączono');
  advance(5000);
  log.warn('net', 'rozłączono');
  assert.deepEqual(calls.map((c) => c[1]), ['[net] rozłączono', '[net] rozłączono']);
});

test('pamięć loggera ma limit — najstarszy komunikat jest zapominany', () => {
  const { calls, log } = setup();
  for (const n of [1, 2, 3, 4]) log.error('loop', `błąd ${n}`);
  log.error('loop', 'błąd 1'); // zapomniany, więc wypisany ponownie mimo okna czasowego
  log.error('loop', 'błąd 4'); // pamiętany, więc pominięty
  assert.equal(calls.length, 5);
});

test('info pojawia się tylko w trybie debug', () => {
  const quiet = setup();
  quiet.log.info('app', 'start');
  assert.equal(quiet.calls.length, 0);
  const loud = setup({ debug: true });
  loud.log.info('app', 'start');
  assert.deepEqual(loud.calls, [['info', '[app] start']]);
});

test('setDebug włącza i wyłącza wpisy info w działającym loggerze', () => {
  const { calls, log } = setup();
  log.setDebug(true);
  log.info('network', 'cisza pulsu');
  log.setDebug(false);
  log.info('network', 'utrata serwera');
  assert.deepEqual(calls, [['info', '[network] cisza pulsu']]);
});
