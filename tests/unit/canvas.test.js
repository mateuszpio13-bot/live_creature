import { test } from 'node:test';
import assert from 'node:assert/strict';
import { backingSize } from '../../src/drawing/canvas.js';

test('bufor płótna ma rozmiar w pikselach urządzenia', () => {
  assert.deepEqual(backingSize(388, 517.33, 2.625), { width: 1019, height: 1358 });
  assert.deepEqual(backingSize(300, 400, 1), { width: 300, height: 400 });
});

test('zła gęstość ekranu i zerowy rozmiar nie psują płótna', () => {
  assert.deepEqual(backingSize(100, 50, 0), { width: 100, height: 50 });
  assert.deepEqual(backingSize(100, 50, Number.NaN), { width: 100, height: 50 });
  assert.deepEqual(backingSize(0, 0, 2), { width: 1, height: 1 });
});
