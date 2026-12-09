import { test } from 'node:test';
import assert from 'node:assert/strict';
import { APP_CONFIG } from '../../src/config/app-config.js';
import {
  generateRoomCode,
  guestSearch,
  guestUrl,
  isValidRoomCode,
  normalizeRoomCode,
  roomCodeFromInput,
  roomCodeFromSearch,
} from '../../src/network/room-code.js';

const { codeLength, codeAlphabet } = APP_CONFIG.room;

test('alfabet kodu: bez mylących się znaków, samogłosek i powtórzeń', () => {
  assert.equal(codeLength, 4);
  assert.equal(new Set(codeAlphabet).size, codeAlphabet.length, 'powtórzony znak');
  for (const char of '0O1I2Z5S34AEUY') assert.ok(!codeAlphabet.includes(char), `znak ${char} w alfabecie`);
  assert.equal(codeAlphabet, normalizeRoomCode(codeAlphabet), 'alfabet musi być w postaci ujednoliconej');
});

test('losowy kod jest poprawny, przechodzi przez adres i używa całego alfabetu', () => {
  const seen = new Set();
  for (let i = 0; i < 2000; i += 1) {
    const code = generateRoomCode();
    assert.ok(isValidRoomCode(code), `niepoprawny kod ${code}`);
    assert.equal(roomCodeFromSearch(guestSearch(code)), code);
    for (const char of code) seen.add(char);
  }
  // 8000 losowań z 22 znaków: szansa, że któryś nie padnie, jest astronomicznie mała.
  assert.equal(seen.size, codeAlphabet.length);
});

test('losowanie bierze znaki wskazane przez źródło losowości', () => {
  let call = 0;
  const sizes = [];
  const code = generateRoomCode((size) => {
    sizes.push(size);
    return [0, size - 1, 5, 1][call++];
  });
  assert.equal(code, codeAlphabet[0] + codeAlphabet.at(-1) + codeAlphabet[5] + codeAlphabet[1]);
  assert.deepEqual(sizes, [codeAlphabet.length, codeAlphabet.length, codeAlphabet.length, codeAlphabet.length]);
});

test('walidacja: długość, alfabet i postać ujednolicona', () => {
  assert.ok(isValidRoomCode('K7QM'));
  assert.ok(isValidRoomCode('6789'));
  for (const bad of ['', 'K7Q', 'K7QMM', 'K0QM', 'KOQM', 'K1QM', 'KAQM', 'K5QM', 'k7qm', 'K7 Q', 'K7Q́M']) {
    assert.equal(isValidRoomCode(bad), false, `przeszedł „${bad}”`);
  }
  for (const bad of [null, undefined, 1234, ['K', '7', 'Q', 'M'], { length: 4 }]) {
    assert.equal(isValidRoomCode(bad), false, `przeszło ${JSON.stringify(bad)}`);
  }
});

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

test('link gościa: adres strony hosta z ?room=KOD zamiast parametrów i bez #', () => {
  assert.equal(guestUrl('K7QM', 'https://example.org/live-creature/'), 'https://example.org/live-creature/?room=K7QM');
  assert.equal(guestUrl('k7qm', 'https://example.org/app/?room=OLD&x=1#y'), 'https://example.org/app/?room=K7QM');
  assert.equal(guestUrl('K7QM', 'http://192.168.1.20:8080/index.html'), 'http://192.168.1.20:8080/index.html?room=K7QM');
  // Link trafia do QR, które koduje bajty — znaki spoza ASCII są zakodowane procentowo.
  const link = guestUrl('K7QM', 'https://zażółć.example/ścieżka/');
  assert.match(link, /^[\x21-\x7e]+$/);
  assert.equal(roomCodeFromInput(link), 'K7QM');
});

test('pole kodu: wpisany kod jest ujednolicany', () => {
  assert.equal(roomCodeFromInput('k7qm'), 'K7QM');
  assert.equal(roomCodeFromInput('  k7 q m\n'), 'K7QM');
  assert.equal(roomCodeFromInput(''), '');
  assert.equal(roomCodeFromInput(null), '');
  assert.equal(roomCodeFromInput(undefined), '');
});

test('pole kodu: wklejony cały link też działa', () => {
  const pasted = [
    'https://ktos.github.io/live_creature/?room=K7QM',
    'http://192.168.1.20:8080/?room=k7qm',
    'https://ktos.github.io/live_creature/?room=K7QM#start',
    'ktos.github.io/live_creature/?x=1&room=K7QM&y=2',
    '?room=K7QM',
    '  https://ktos.github.io/?room=K7QM  ',
    'Wejdź tu: https://ktos.github.io/?room=K7QM i rysuj!',
    'https://ktos.github.io/?room=K7%20QM',
  ];
  for (const text of pasted) assert.equal(roomCodeFromInput(text), 'K7QM', text);
});

test('pole kodu: link bez kodu albo z pustym kodem nie daje poprawnego kodu', () => {
  assert.equal(roomCodeFromInput('https://ktos.github.io/live_creature/?room='), '');
  assert.equal(roomCodeFromInput('https://ktos.github.io/?room=#x'), '');
  // Inny parametr o podobnej nazwie to nie kod pokoju.
  assert.equal(isValidRoomCode(roomCodeFromInput('https://ktos.github.io/?myroom=K7QM')), false);
  assert.equal(isValidRoomCode(roomCodeFromInput('https://ktos.github.io/live_creature/')), false);
});
