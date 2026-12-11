// Testy bufora póz lustra (E6-06, D-02): zegar hosta przeliczony na zegar gościa z najszybszej dostawy,
// odtwarzanie z opóźnieniem i interpolacją, przytrzymanie przy luce, powtórki, nowa strona hosta i pełny
// bufor. Czas przyjścia i klatki podaje test — bez zegara i bez DOM (D-16).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPoseBuffer } from '../../src/creature/render/pose-buffer.js';
import { CREATURE_CONFIG } from '../../src/creature/creature-config.js';

const OPTIONS = Object.freeze({ count: 2, delayMs: 100, clockWindowMs: 2000, clockSlew: 0.05, resyncMs: 1000, capacity: 8 });

/** Poza dwuwęzłowa, w której każda liczba wynika z `value` — interpolację widać wprost. */
function poseAt(time, value, frame = [0, 0, 1000, 1000]) {
  return {
    time,
    spine: [value, 2 * value, 3 * value, 4 * value],
    girth: [1, 1 + value / 1000],
    open: Math.min(1, value / 100),
    look: [value / 1000, -value / 1000],
    frame,
  };
}

/** Wartość `value`, z której powstała próbka (z pierwszej współrzędnej). */
const valueOf = (sample) => sample.nodes[0];

function assertClose(actual, expected, eps, what) {
  assert.ok(Math.abs(actual - expected) <= eps, `${what}: ${actual}, oczekiwano ${expected} ±${eps}`);
}

test('parametry lustra w konfiguracji: opóźnienie, okno i krok zegara, próg przeskoku, pojemność (§4.5)', () => {
  const { mirror } = CREATURE_CONFIG;
  assert.ok(Object.isFrozen(mirror));
  assert.ok(mirror.delayMs > 0 && mirror.clockWindowMs > mirror.delayMs);
  assert.ok(mirror.clockSlew > 0 && mirror.clockSlew < 1);
  assert.ok(mirror.resyncMs > mirror.delayMs);
  // Pojemność musi pomieścić opóźnienie z zapasem przy kilkunastu pozach na sekundę.
  assert.ok(mirror.capacity >= 15 * (mirror.delayMs / 1000) * 4);
});

test('pusty bufor nie ma czego pokazać; jedna poza — pokazana od razu i trzymana', () => {
  const buffer = createPoseBuffer(OPTIONS);
  assert.equal(buffer.sample(0), null);
  assert.equal(buffer.size(), 0);
  assert.ok(buffer.push(poseAt(0, 7), 1000));
  const sample = buffer.sample(1000);
  assert.equal(valueOf(sample), 7, 'przed czasem pozy — i tak ona (nie ma starszej)');
  assert.deepEqual([...sample.widths], [1, 1.007]);
  assert.equal(sample.open, 0.07);
  assert.equal(sample.lookX, 0.007);
  assert.equal(sample.lookY, -0.007);
  assert.equal(buffer.sample(1016), null, 'poza bez zmian — lustro nie przerysowuje');
  assert.equal(buffer.sample(5000), null, 'brak nowych póz: lustro stoi na ostatniej');
});

test('odtwarzanie o delayMs za najszybszą dostawą, z interpolacją między sąsiednimi pozami', () => {
  const buffer = createPoseBuffer(OPTIONS);
  // Zegar hosta 1000 ms za zegarem gościa, dostawa bez opóźnienia.
  buffer.push(poseAt(0, 0, [0, 0, 1000, 1000]), 1000);
  buffer.push(poseAt(100, 10, [50, 0, 900, 1000]), 1100);
  buffer.push(poseAt(200, 20, [50, 0, 900, 1000]), 1200);
  // Gość w chwili 1250: odtwarza chwilę hosta 1250 − 1000 − 100 = 150 — w pół drogi między 2. a 3. pozą.
  const sample = buffer.sample(1250);
  assertClose(sample.time, 150, 1e-9, 'chwila odtwarzania');
  assertClose(valueOf(sample), 15, 1e-9, 'węzły');
  assertClose(sample.nodes[3], 60, 1e-9, 'ostatnia współrzędna');
  assertClose(sample.widths[1], 1.015, 1e-12, 'grubość');
  assertClose(sample.open, 0.15, 1e-12, 'powieki');
  assertClose(sample.lookX, 0.015, 1e-12, 'spojrzenie x');
  assertClose(sample.lookY, -0.015, 1e-12, 'spojrzenie y');
  assert.deepEqual([sample.frameX, sample.frameY, sample.frameWidth, sample.frameHeight], [50, 0, 900, 1000]);
  assert.equal(buffer.size(), 2, 'pozy starsze niż odtwarzana wypadają');
  // Kadr skokiem: między pozą z kartką a pozą z nowym kadrem — jeszcze kartka (nie „rozjeżdża się”).
  const early = createPoseBuffer(OPTIONS);
  early.push(poseAt(0, 0, [0, 0, 1000, 1000]), 1000);
  early.push(poseAt(100, 10, [50, 0, 900, 1000]), 1100);
  const between = early.sample(1150);
  assertClose(valueOf(between), 5, 1e-9, 'węzły w pół drogi');
  assert.deepEqual([between.frameX, between.frameWidth], [0, 1000], 'kadr z pozy, która już nastała');
});

test('próbka to zawsze ten sam obiekt — odczyt w klatce niczego nie tworzy (§4.4)', () => {
  const buffer = createPoseBuffer(OPTIONS);
  buffer.push(poseAt(0, 0), 1000);
  buffer.push(poseAt(100, 10), 1100);
  const first = buffer.sample(1120);
  const second = buffer.sample(1160);
  assert.ok(first !== null && second !== null);
  assert.equal(first, second);
});

test('powtórzona albo spóźniona poza jest odrzucana, a bufor zostaje bez zmian', () => {
  const buffer = createPoseBuffer(OPTIONS);
  assert.ok(buffer.push(poseAt(100, 1), 1100));
  assert.ok(!buffer.push(poseAt(100, 2), 1110), 'ten sam czas');
  assert.ok(!buffer.push(poseAt(40, 3), 1120), 'starsza o mniej niż resyncMs');
  assert.equal(buffer.size(), 1);
  assert.equal(valueOf(buffer.sample(1300)), 1);
});

test('nowa strona hosta (zegar cofnięty o ponad resyncMs): bufor zaczyna od nowa z nowym zegarem', () => {
  const buffer = createPoseBuffer(OPTIONS);
  for (let i = 0; i < 5; i += 1) buffer.push(poseAt(50_000 + 100 * i, i), 10_000 + 100 * i);
  buffer.sample(10_500);
  // Host odświeżył stronę: jego zegar liczy od nowa, a gość dostaje pozy dalej.
  assert.ok(buffer.push(poseAt(300, 42), 11_000));
  assert.equal(buffer.size(), 1);
  assert.equal(valueOf(buffer.sample(11_000)), 42);
  assert.ok(buffer.push(poseAt(400, 43), 11_100));
  assertClose(valueOf(buffer.sample(11_150)), 42.5, 1e-9, 'nowy zegar: 11 150 − 10 700 − 100 = 350');
});

// --- Gość w czasie: pozy co 66 ms (kilkanaście na sekundę) z opóźnieniem sieci, klatki gościa co 16 ms,
// parametry z konfiguracji. Ruch hosta jest liniowy (wartość = czas/10), więc wierne odtwarzanie to
// wartość z chwili odtwarzania, a każdy przeskok widać w kroku tej chwili. ---

const LIVE = Object.freeze({ count: 2, ...CREATURE_CONFIG.mirror });
const FRAME_MS = 16;

/** Czasy póz hosta co 66 ms w [from, to]. */
function times(from, to) {
  const list = [];
  for (let time = from; time <= to; time += 66) list.push(time);
  return list;
}

/** Dostawy w kolejności wysłania (kanał uporządkowany, K-2): poza nie wyprzedzi poprzedniej. */
function inOrder(poseTimes, delayOf) {
  let last = -Infinity;
  return poseTimes.map((time, k) => {
    last = Math.max(last, time + delayOf(time, k));
    return { time, arrival: last };
  });
}

/**
 * Klatki gościa od `from` do `to`: przed każdą pozy, które do tej chwili dotarły, potem próbka.
 * @returns {Array<{ now: number, time: number }>} chwila hosta widoczna w każdej klatce — także w klatce
 *   bez zmian (próbka null: lustro nie przerysowuje, więc widać poprzednią); klatki przed pierwszą pozą pominięte
 */
function play(buffer, deliveries, from, to) {
  const shown = [];
  let next = 0;
  let visible = NaN;
  for (let now = from; now <= to; now += FRAME_MS) {
    while (next < deliveries.length && deliveries[next].arrival <= now) {
      const { time, arrival } = deliveries[next];
      buffer.push(poseAt(time, time / 10), arrival);
      next += 1;
    }
    const sample = buffer.sample(now);
    if (sample !== null) {
      assertClose(valueOf(sample), sample.time / 10, 1e-9, `chwila ${now}: poza z chwili odtwarzania`);
      visible = sample.time;
    }
    if (!Number.isNaN(visible)) shown.push({ now, time: visible });
  }
  return shown;
}

/** Każdy krok odtwarzania: nie wstecz i najwyżej o clockSlew szybciej niż czas gościa. @returns największy krok względny */
function assertSmooth(shown, what) {
  let fastest = 0;
  for (let i = 1; i < shown.length; i += 1) {
    const step = shown[i].time - shown[i - 1].time;
    const elapsed = shown[i].now - shown[i - 1].now;
    assert.ok(step >= 0, `${what}: odtwarzanie cofa się w chwili ${shown[i].now} (${step})`);
    assert.ok(step <= elapsed * (1 + LIVE.clockSlew) + 1e-9, `${what}: przeskok w chwili ${shown[i].now} (${step} w ${elapsed} ms)`);
    fastest = Math.max(fastest, step / elapsed);
  }
  return fastest;
}

test('rozrzut dostaw w zapasie bufora: ruch równy, dokładnie delayMs za najszybszą dostawą', () => {
  // Zegar hosta 5000 ms za gościem; opóźnienie 20…90 ms — rozrzut mniejszy niż delayMs minus odstęp póz.
  const delays = [90, 20, 75, 45, 60, 25, 85, 20, 50, 35];
  const deliveries = inOrder(times(0, 3000), (time, k) => 5000 + delays[k % delays.length]);
  const buffer = createPoseBuffer(LIVE);
  const shown = play(buffer, deliveries, 5000, 8000);
  assertSmooth(shown, 'rozrzut');
  const last = shown[shown.length - 1];
  assertClose(last.time, last.now - 5000 - 20 - LIVE.delayMs, 1e-6, 'chwila odtwarzania');
});

test('szybsza sieć: przesunięcie zegara dochodzi płynnie, najwyżej o clockSlew szybciej niż czas gościa', () => {
  // Przez pierwsze 3 s dostawa po 400 ms, potem po 100 ms.
  const deliveries = inOrder(times(0, 12_000), (time) => (time < 3000 ? 400 : 100));
  const buffer = createPoseBuffer(LIVE);
  const shown = play(buffer, deliveries, 0, 12_000);
  const fastest = assertSmooth(shown, 'szybsza sieć');
  assert.ok(fastest > 1.01, 'odtwarzanie przyspieszało, żeby dogonić szybszą sieć');
  const last = shown[shown.length - 1];
  assertClose(last.time, last.now - 100 - LIVE.delayMs, 1e-6, 'po dogonieniu: najszybsza dostawa 100 ms');
});

test('spóźniona dostawa (skok ponad zapas bufora): lustro staje i rusza z tego samego miejsca, potem dogania', () => {
  // Dostawa po 30 ms, ale pozy z chwil 2000…2400 utknęły i przyszły razem dopiero w chwili 2800.
  const deliveries = inOrder(times(0, 20_000), (time) => (time >= 2000 && time < 2400 ? 2800 - time : 30));
  const buffer = createPoseBuffer(LIVE);
  const shown = play(buffer, deliveries, 0, 20_000);
  // Każda klatka: bez cofania i bez przeskoku — także pierwsza po zatorze.
  assertSmooth(shown, 'skok opóźnienia');
  // Postój: od chwili, gdy odtwarzanie doszło do ostatniej pozy sprzed zatoru (1980 + 30 + delayMs),
  // aż do dostawy gość pokazuje właśnie ją — bez zgadywania ruchu.
  const held = shown.filter(({ now }) => now >= 1980 + 30 + LIVE.delayMs + FRAME_MS && now < 2800);
  assert.ok(held.length > 10, 'zator dłuższy niż zapas bufora');
  assert.ok(held.every(({ time }) => time === 1980), 'w zatorze lustro stoi na ostatniej pozie');
  // Klatka z dostawą: jeden krok od miejsca postoju (klatka, czyli najwyżej o clockSlew dłużej).
  const resumed = shown.find(({ now }) => now >= 2800);
  assert.ok(resumed.time > 1980 && resumed.time <= 1980 + FRAME_MS * (1 + LIVE.clockSlew) + 1e-9, `po zatorze rusza z miejsca postoju: ${resumed.time}`);
  const last = shown[shown.length - 1];
  assertClose(last.time, last.now - 30 - LIVE.delayMs, 1e-6, 'po dogonieniu: znów delayMs za dostawą');
});

test('długa luka (ponad resyncMs): po powrocie dostaw lustro od razu pokazuje bieżącą chwilę hosta', () => {
  const deliveries = inOrder([...times(0, 990), ...times(2970, 6000)], () => 30);
  const buffer = createPoseBuffer(LIVE);
  const shown = play(buffer, deliveries, 0, 6000);
  // Do luki — równo; w luce stoi na ostatniej pozie sprzed niej.
  assertSmooth(shown.filter(({ now }) => now < 2970), 'przed luką');
  const before = shown.filter(({ now }) => now < 2970 + 30);
  assert.equal(before[before.length - 1].time, 990, 'w luce — ostatnia poza');
  // Pierwsza klatka po dostawie: przejście do bieżącej chwili (bez dziesięciu sekund doganiania).
  const after = shown.find(({ now }) => now >= 2970 + 30);
  assertClose(after.time, after.now - 30 - LIVE.delayMs, 1e-6, 'od razu bieżąca chwila');
  assertSmooth(shown.filter(({ now }) => now >= after.now), 'po luce');
});

test('pełny bufor oddaje najstarszą pozę', () => {
  const buffer = createPoseBuffer(OPTIONS);
  for (let i = 0; i < OPTIONS.capacity + 3; i += 1) assert.ok(buffer.push(poseAt(100 * i, i), 1000 + 100 * i));
  assert.equal(buffer.size(), OPTIONS.capacity);
  // Odtwarzanie sprzed wszystkich póz pokazuje najstarszą zachowaną — trzecią.
  assert.equal(valueOf(buffer.sample(1000)), 3);
});

test('clear zaczyna od nowa: pusty bufor i nowy zegar', () => {
  const buffer = createPoseBuffer(OPTIONS);
  buffer.push(poseAt(0, 1), 1000);
  buffer.sample(1000);
  buffer.clear();
  assert.equal(buffer.size(), 0);
  assert.equal(buffer.sample(1100), null);
  assert.ok(buffer.push(poseAt(0, 2), 5000), 'ten sam czas co przed clear — przyjęty');
  assert.equal(valueOf(buffer.sample(5000)), 2);
});
