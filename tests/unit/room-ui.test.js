import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isLocalOnlyUrl } from '../../src/ui/room-ui.js';

test('adres tylko tego komputera: localhost, 127.x.x.x i ::1', () => {
  for (const href of [
    'http://localhost:8080/?room=K7QM',
    'http://app.localhost/',
    'http://127.0.0.1:51286/?room=K7QM',
    'http://127.1.2.3/',
    'http://[::1]:8080/',
  ]) {
    assert.equal(isLocalOnlyUrl(href), true, href);
  }
});

test('adresy, które telefon może otworzyć, i śmieci nie są „tylko lokalne”', () => {
  for (const href of [
    'http://192.168.1.20:8080/?room=K7QM',
    'https://example.org/live-creature/?room=K7QM',
    'https://localhost.example.org/',
    'http://127.0.0.1.example.org/',
    'to nie adres',
    '',
  ]) {
    assert.equal(isLocalOnlyUrl(href), false, href);
  }
});
