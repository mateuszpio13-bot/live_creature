// Testy szkieletu (E4-03, D-13): stały krok z akumulatorem, limit skoku czasu, dokładny
// spoczynek (poza odtwarza rysunek co do punktu), powrót po zaburzeniu i brak rozjechania
// w długiej symulacji. Opis postaci pochodzi z prawdziwego parsera (E4-02).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDrawing } from '../../src/creature/creature-parser.js';
import { createRig } from '../../src/creature/rig.js';
import { CREATURE_CONFIG } from '../../src/creature/creature-config.js';

// Konfiguracja z wyciszonym falowaniem spoczynkowym: testy czystej fizyki szkieletu.
const CALM = Object.freeze({ ...CREATURE_CONFIG, idle: Object.freeze({ ...CREATURE_CONFIG.idle, swayFraction: 0 }) });

function segment(x0, y0, x1, y1, n = 9) {
  const points = [];
  for (let i = 0; i < n; i += 1) {
    const f = i / (n - 1);
    points.push(x0 + (x1 - x0) * f, y0 + (y1 - y0) * f);
  }
  return points;
}

/** Opis pionowego stworka: ciało, ukośna kreska i oko-kropka. */
function describeBody() {
  return parseDrawing({
    version: 1,
    width: 1000,
    height: 1000,
    strokes: [
      { id: 1, points: segment(500, 200, 500, 800, 25), lineWidth: 12 },
      { id: 2, points: segment(420, 400, 580, 480, 9), lineWidth: 9.5 },
      { id: 3, points: [540, 260], lineWidth: 8 },
    ],
  });
}

/** Największa odległość zdeformowanych punktów od punktów rysunku. */
function maxDeviation(rig, description) {
  let worst = 0;
  for (let s = 0; s < rig.strokes.length; s += 1) {
    const source = description.strokes[s].points;
    const deformed = rig.strokes[s].points;
    for (let i = 0; i < source.length; i += 2) {
      const distance = Math.hypot(deformed[i] - source[i], deformed[i + 1] - source[i + 1]);
      if (distance > worst) worst = distance;
    }
  }
  return worst;
}

test('bez falowania poza odtwarza rysunek co do punktu — także po długim czasie', () => {
  const description = describeBody();
  const rig = createRig(description, CALM);
  assert.ok(maxDeviation(rig, description) < 1e-9, 'poza od pierwszej klatki');
  // 10 minut animacji bez zaburzeń: akumulator i fizyka nie wnoszą dryfu (test etapu).
  for (let i = 0; i < 6000; i += 1) rig.update(100);
  rig.pose();
  assert.ok(maxDeviation(rig, description) < 1e-9, 'poza po 10 minutach');
});

test('falowanie spoczynkowe: stworek się rusza, ale kształt zostaje w ryzach — też po 10 minutach', () => {
  const description = describeBody();
  const rig = createRig(description);
  const bound = 3 * CREATURE_CONFIG.idle.swayFraction * description.axis.length + 1;
  let peak = 0;
  for (let i = 0; i < 120; i += 1) {
    rig.update(100);
    rig.pose();
    peak = Math.max(peak, maxDeviation(rig, description));
  }
  assert.ok(peak > 2, `ruch zbyt mały, by było go widać: ${peak}`);
  assert.ok(peak <= bound, `wychylenie ${peak} ponad granicę ${bound}`);
  for (let i = 0; i < 6000; i += 1) rig.update(100);
  rig.pose();
  assert.ok(maxDeviation(rig, description) <= bound, `po 10 minutach: ${maxDeviation(rig, description)}`);
});

test('bardzo duży rysunek: długa kreska przez całą kartkę 1000×2000 i wiele kresek — falowanie w ryzach', () => {
  const strokes = [];
  const long = [];
  for (let i = 0; i < 400; i += 1) {
    long.push(Math.round((500 + 450 * Math.sin(i / 7)) * 10) / 10, Math.round((50 + (1900 * i) / 399) * 10) / 10);
  }
  strokes.push({ id: 1, points: long, lineWidth: 12 });
  for (let k = 0; k < 40; k += 1) {
    strokes.push({ id: k + 2, points: segment(50 + k * 20, 100 + k * 40, 150 + k * 20, 160 + k * 40, 5), lineWidth: 7 });
  }
  const description = parseDrawing({ version: 1, width: 1000, height: 2000, strokes });
  const rig = createRig(description);
  const bound = 3 * CREATURE_CONFIG.idle.swayFraction * description.axis.length + 1;
  for (let i = 0; i < 600; i += 1) rig.update(100); // minuta animacji
  rig.pose();
  const deviation = maxDeviation(rig, description);
  assert.ok(deviation <= bound, `odchylenie ${deviation} ponad granicę ${bound}`);
  for (const stroke of rig.strokes) {
    for (const value of stroke.points) assert.ok(Number.isFinite(value), `punkt ${value}`);
  }
});

test('zegar symulacji rośnie o wykonane kroki i stoi bez update', () => {
  const rig = createRig(describeBody());
  assert.equal(rig.time(), 0);
  rig.update(100); // 12 pełnych kroków po 8 ms, 4 ms zostają w akumulatorze
  assert.ok(Math.abs(rig.time() - 0.096) < 1e-12, `zegar: ${rig.time()}`);
  rig.pose();
  assert.ok(Math.abs(rig.time() - 0.096) < 1e-12, 'pose nie przesuwa zegara');
});

test('akumulator stałego kroku: podział czasu na klatki nie zmienia wyniku', () => {
  const first = createRig(describeBody());
  const second = createRig(describeBody());
  for (const rig of [first, second]) {
    rig.chain.positions[2] += 40;
    rig.chain.velocities[6] = 50;
  }
  first.update(4);
  first.update(4);
  first.update(8);
  second.update(16);
  assert.deepEqual(Array.from(first.chain.positions), Array.from(second.chain.positions));
});

test('limit skoku czasu: powrót z nieaktywnej karty liczy się jak jedna krótka klatka', () => {
  const first = createRig(describeBody());
  const second = createRig(describeBody());
  for (const rig of [first, second]) rig.chain.positions[4] += 70;
  first.update(10 * 60 * 1000);
  second.update(CREATURE_CONFIG.physics.maxFrameDeltaMs);
  assert.deepEqual(Array.from(first.chain.positions), Array.from(second.chain.positions));
});

test('po zaburzeniu kształt wraca do rysunku', () => {
  const description = describeBody();
  const rig = createRig(description, CALM);
  rig.chain.positions[6] += 60;
  rig.chain.positions[7] -= 30;
  for (let i = 0; i < 50; i += 1) rig.update(100);
  rig.pose();
  assert.ok(maxDeviation(rig, description) < 0.5, `odchylenie ${maxDeviation(rig, description)}`);
});

test('zgięcie kręgosłupa deformuje kreski spójnie: głowa stoi, ogon idzie za węzłem', () => {
  const description = parseDrawing({
    version: 1,
    width: 1000,
    height: 1000,
    strokes: [{ id: 1, points: segment(500, 200, 500, 800, 13), lineWidth: 12 }],
  });
  const rig = createRig(description);
  const tail = (rig.chain.count - 1) * 2;
  rig.chain.positions[tail] += 100; // ogon w bok, bez kroku fizyki — czysta geometria pozy
  rig.pose();
  const body = rig.strokes[0].points;
  assert.ok(Math.abs(body[0] - 500) < 1e-9, 'początek (głowa) bez zmian');
  assert.ok(Math.abs(body[1] - 200) < 1e-9, 'początek (głowa) bez zmian w pionie');
  const last = body.length - 2;
  assert.ok(Math.abs(body[last] - 600) < 1e-9, `koniec kreski za węzłem ogona: x = ${body[last]}`);
});

test('zdeformowane kreski zachowują kształt rysunku dla renderera (id, grubość, liczba punktów)', () => {
  const description = describeBody();
  const rig = createRig(description);
  assert.equal(rig.strokes.length, description.strokes.length);
  for (let s = 0; s < rig.strokes.length; s += 1) {
    assert.equal(rig.strokes[s].id, description.strokes[s].id);
    assert.equal(rig.strokes[s].lineWidth, description.strokes[s].lineWidth);
    assert.equal(rig.strokes[s].points.length, description.strokes[s].points.length);
  }
});
