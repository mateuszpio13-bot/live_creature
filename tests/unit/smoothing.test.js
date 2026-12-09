import { test } from 'node:test';
import assert from 'node:assert/strict';
import { farEnough, traceSmoothPath } from '../../src/drawing/smoothing.js';

/** Atrapa ścieżki: zapisuje wywołania. */
function recordingPath() {
  const calls = [];
  const path = {};
  for (const name of ['moveTo', 'lineTo', 'quadraticCurveTo']) path[name] = (...args) => calls.push([name, ...args]);
  return { path, calls };
}

test('odstęp punktów liczony jest w linii prostej, z granicą włącznie', () => {
  assert.equal(farEnough(0, 0, 2, 0, 2), true);
  assert.equal(farEnough(0, 0, 1.4, 1.4, 2), false); // ok. 1,98
  assert.equal(farEnough(0, 0, 1.5, 1.5, 2), true); // ok. 2,12
  assert.equal(farEnough(5, 5, 5, 5, 2), false);
  assert.equal(farEnough(5, 5, 5, 5, 0), true, 'bez progu przechodzi każdy punkt');
});

test('dwa punkty to prosty odcinek', () => {
  const { path, calls } = recordingPath();
  traceSmoothPath(path, [0, 0, 10, 20]);
  assert.deepEqual(calls, [['moveTo', 0, 0], ['lineTo', 10, 20]]);
});

test('punkty pośrednie są punktami kontrolnymi łuków między środkami odcinków', () => {
  const { path, calls } = recordingPath();
  traceSmoothPath(path, [0, 0, 100, 50, 200, 0, 300, 50]);
  assert.deepEqual(calls, [
    ['moveTo', 0, 0],
    ['lineTo', 50, 25],
    ['quadraticCurveTo', 100, 50, 150, 25],
    ['quadraticCurveTo', 200, 0, 250, 25],
    ['lineTo', 300, 50],
  ]);
});

test('kreska zaczyna się w pierwszym i kończy w ostatnim punkcie — bez opóźnienia za palcem', () => {
  const points = [3, 4, 10, 30, 25, 28, 40, 60, 41, 90];
  const { path, calls } = recordingPath();
  traceSmoothPath(path, points);
  assert.deepEqual(calls[0], ['moveTo', 3, 4]);
  assert.deepEqual(calls.at(-1), ['lineTo', 41, 90]);
});

test('punkty na prostej dają ścieżkę na tej samej prostej', () => {
  const { path, calls } = recordingPath();
  traceSmoothPath(path, [0, 0, 10, 10, 25, 25, 40, 40]);
  for (const [, ...coords] of calls) {
    for (let i = 0; i < coords.length; i += 2) assert.equal(coords[i], coords[i + 1], JSON.stringify(coords));
  }
});
