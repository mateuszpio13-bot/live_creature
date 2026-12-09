import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadQrLibrary, qrMatrix, qrPath } from '../../src/ui/qr-code.js';

const LINK = 'https://example.org/live-creature/?room=K7QM';

// Wzór wyszukiwania w rogu (7×7): ciemna ramka, jasny pierścień, ciemny środek 3×3 — i jasna linia za nim.
function assertFinder(matrix, top, left, label) {
  for (let i = -1; i <= 7; i += 1) {
    for (let j = -1; j <= 7; j += 1) {
      const row = top + i;
      const col = left + j;
      if (row < 0 || col < 0 || row >= matrix.length || col >= matrix.length) continue;
      const inside = i >= 0 && i <= 6 && j >= 0 && j <= 6;
      const ring = i === 0 || i === 6 || j === 0 || j === 6;
      const core = i >= 2 && i <= 4 && j >= 2 && j <= 4;
      assert.equal(matrix[row][col], inside && (ring || core), `${label}: pole (${row}, ${col})`);
    }
  }
}

// Najpierw porażki — biblioteka jest zapamiętywana na cały plik testów, a porażka nie może zostać w pamięci.
test('nieudane wczytanie biblioteki nie zostaje zapamiętane', async () => {
  await assert.rejects(loadQrLibrary(() => Promise.reject(new Error('brak pliku'))), /brak pliku/);
  await assert.rejects(loadQrLibrary(() => Promise.resolve({})), /nie udostępniła funkcji qrcode/);
  assert.equal(typeof (await loadQrLibrary()), 'function');
});

test('biblioteka z vendor/ daje poprawny kod QR dla linku pokoju', async () => {
  const matrix = qrMatrix(await loadQrLibrary(), LINK);
  const size = matrix.length;
  // Wersja v ma 17 + 4v pól; link pokoju mieści się w małej wersji (duże pola na ekranie).
  assert.equal((size - 17) % 4, 0);
  assert.ok(size >= 21 && size <= 41, `rozmiar ${size}`);
  assert.ok(matrix.every((row) => row.length === size));
  assertFinder(matrix, 0, 0, 'lewy górny');
  assertFinder(matrix, 0, size - 7, 'prawy górny');
  assertFinder(matrix, size - 7, 0, 'lewy dolny');
  // Prawego dolnego rogu nie ma wzoru — po tym czytnik poznaje obrót kodu.
  assert.notDeepEqual(matrix.slice(size - 7).map((row) => row.slice(size - 7)), matrix.slice(0, 7).map((row) => row.slice(0, 7)));
  // Linie synchronizacji: naprzemienne pola w wierszu i kolumnie 6, między wzorami.
  for (let k = 8; k < size - 8; k += 1) {
    assert.equal(matrix[6][k], k % 2 === 0, `wiersz 6, kolumna ${k}`);
    assert.equal(matrix[k][6], k % 2 === 0, `kolumna 6, wiersz ${k}`);
  }
  // Stałe ciemne pole normy: wiersz 4v + 9 = rozmiar − 8, kolumna 8.
  assert.equal(matrix[size - 8][8], true);
});

test('dłuższy tekst daje większą wersję, ten sam tekst — ten sam kod', async () => {
  const qrcode = await loadQrLibrary();
  const short = qrMatrix(qrcode, LINK);
  assert.deepEqual(qrMatrix(qrcode, LINK), short);
  assert.ok(qrMatrix(qrcode, `${LINK}&${'x'.repeat(100)}`).length > short.length);
});

test('tekst spoza ASCII jest odrzucany — biblioteka obcięłaby go do bajtów', async () => {
  const qrcode = await loadQrLibrary();
  assert.throws(() => qrMatrix(qrcode, 'https://zażółć.example/'), TypeError);
});

test('ścieżka SVG: ciemne pola w wierszu łączą się w prostokąty, z marginesem', () => {
  const matrix = [
    [true, true, false],
    [false, true, true],
    [true, false, true],
  ];
  assert.equal(qrPath(matrix, 1), 'M1 1h2v1h-2zM2 2h2v1h-2zM1 3h1v1h-1zM3 3h1v1h-1z');
  assert.equal(qrPath(matrix, 0), 'M0 0h2v1h-2zM1 1h2v1h-2zM0 2h1v1h-1zM2 2h1v1h-1z');
  assert.equal(qrPath([[false, false], [false, false]], 4), '');
});
