import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomIndex, randomString } from '../../src/utils/random.js';

test('randomIndex: liczby całkowite z [0, size) i wszystkie wartości osiągalne', () => {
  const seen = new Set();
  for (let i = 0; i < 2000; i += 1) {
    const value = randomIndex(7);
    assert.ok(Number.isInteger(value) && value >= 0 && value < 7, String(value));
    seen.add(value);
  }
  assert.equal(seen.size, 7);
});

test('randomString: długość, znaki alfabetu i podane źródło losowości', () => {
  assert.equal(randomString('ab', 0), '');
  const text = randomString('xyz', 50);
  assert.equal(text.length, 50);
  assert.match(text, /^[xyz]+$/);
  const picks = [2, 0, 1];
  assert.equal(randomString('xyz', 3, () => picks.shift()), 'zxy');
});
