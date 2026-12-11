// Testy oczu i mrugania (E4-05): wybór narysowanych oczu (para przy głowie, rola „eye”, cyklop),
// odrzucanie pyłu po gumce, dorysowanie oczu, mruganie z wstrzykniętym źródłem losowości
// i jazda oczu za szkieletem. Opis postaci i szkielet są prawdziwe (parser + rig).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDrawing } from '../../src/creature/creature-parser.js';
import { createRig } from '../../src/creature/rig.js';
import { createEyeLayout, createEyes } from '../../src/creature/animation/blinking.js';
import { CREATURE_CONFIG } from '../../src/creature/creature-config.js';

function segment(x0, y0, x1, y1, n = 13) {
  const points = [];
  for (let i = 0; i < n; i += 1) {
    const f = i / (n - 1);
    points.push(x0 + (x1 - x0) * f, y0 + (y1 - y0) * f);
  }
  return points;
}

/** Pionowe ciało (głowa u góry) plus podane kreski. */
function bodyWith(...strokes) {
  return parseDrawing({
    version: 1,
    width: 1000,
    height: 1000,
    strokes: [
      { id: 1, points: segment(500, 200, 500, 800, 25), lineWidth: 12 },
      ...strokes.map((stroke, i) => ({ id: i + 2, lineWidth: 10, ...stroke })),
    ],
  });
}

function eyesFor(description, options) {
  const rig = createRig(description);
  return { rig, eyes: createEyes(description, rig, CREATURE_CONFIG, options) };
}

test('dwie kropki przy głowie po obu stronach osi to prawdziwe oczy', () => {
  const description = bodyWith({ points: [470, 300] }, { points: [530, 300] });
  const { eyes } = eyesFor(description);
  assert.deepEqual(eyes.eyes.map((eye) => eye.strokeIndex).sort(), [1, 2]);
  for (const eye of eyes.eyes) {
    assert.equal(eye.openness, 1);
    assert.ok(Math.abs(eye.y - 300) < 1e-6, `oko na wysokości kropki: ${eye.y}`);
    assert.ok(Math.abs(Math.abs(eye.x - 500) - 30) < 1e-6, `oko w miejscu kropki: ${eye.x}`);
  }
});

test('rysunek bez oczu dostaje dwa dorysowane, w skali ciała, przy głowie', () => {
  const description = bodyWith();
  const { eyes } = eyesFor(description);
  const [left, right] = [...eyes.eyes].sort((a, b) => a.x - b.x);
  assert.equal(left.strokeIndex, -1);
  assert.equal(right.strokeIndex, -1);
  const length = description.axis.length;
  assert.ok(Math.abs(right.x - left.x - CREATURE_CONFIG.eyes.spacingFraction * length) < 1e-6, 'rozstaw oczu');
  assert.ok(Math.abs(left.y - (200 + CREATURE_CONFIG.eyes.placement * length)) < 1e-6, `wysokość oczu: ${left.y}`);
  assert.ok(Math.abs(left.radius - CREATURE_CONFIG.eyes.radiusFraction * length) < 1e-9, 'promień oka');
});

test('jedyny mały ślad rysunku przy głowie to celowe pojedyncze oko (cyklop)', () => {
  const description = bodyWith({ points: [480, 280] });
  const { eyes } = eyesFor(description);
  assert.equal(eyes.eyes.length, 1);
  assert.equal(eyes.eyes[0].strokeIndex, 1);
});

test('dwie plamki po jednej stronie osi (pył po gumce) nie są parą — oczy zostają dorysowane', () => {
  const description = bodyWith({ points: [410, 300] }, { points: [420, 310] });
  const { eyes } = eyesFor(description);
  assert.deepEqual(eyes.eyes.map((eye) => eye.strokeIndex), [-1, -1]);
});

test('para o bardzo różnych rozmiarach nie jest oczami', () => {
  const description = bodyWith({ points: [470, 300], lineWidth: 6 }, { points: [530, 300], lineWidth: 36 });
  const { eyes } = eyesFor(description);
  assert.deepEqual(eyes.eyes.map((eye) => eye.strokeIndex), [-1, -1]);
});

test('rola „eye” wygrywa z heurystyką — także dla dużej kreski', () => {
  const description = bodyWith({ points: segment(380, 320, 620, 320, 9), lineWidth: 12, role: 'eye' });
  const { eyes } = eyesFor(description);
  assert.deepEqual(eyes.eyes.map((eye) => eye.strokeIndex), [1]);
});

/** Źródło „losowości” ze skryptu: kolejne wywołania oddają kolejne wartości, ostatnia się powtarza. */
function scripted(...values) {
  let next = 0;
  return () => values[Math.min(next++, values.length - 1)];
}

// Kolejność losowań w blinking.js: odstęp do pierwszego mrugnięcia; po każdym mrugnięciu —
// czy będzie podwójne (wartość poniżej doubleBlinkChance znaczy tak), a jeśli nie, to odstęp.
const NO_DOUBLE = 0.99;

test('mruganie: losowy odstęp, szybkie domknięcie do szparki i wolniejszy powrót; cykl się powtarza', () => {
  const description = bodyWith();
  const { eyes } = eyesFor(description, { random: scripted(0, NO_DOUBLE, 0) });
  const { minGapS, durationS, closeFraction } = CREATURE_CONFIG.blinking;
  const { minOpen } = CREATURE_CONFIG.eyes;
  eyes.update(minGapS - 0.05);
  assert.equal(eyes.eyes[0].openness, 1, 'przed mrugnięciem otwarte');
  eyes.update(minGapS); // start mrugnięcia
  eyes.update(minGapS + closeFraction * durationS);
  assert.ok(Math.abs(eyes.eyes[0].openness - minOpen) < 1e-9, 'na szczycie domknięcia szparka');
  assert.equal(eyes.eyes[0].openness, eyes.eyes[1].openness, 'oba oczy naraz');
  // Powieka opada szybciej, niż się podnosi: w połowie czasu mrugnięcia oko już się otwiera,
  // ale jest jeszcze wyraźnie przymknięte.
  eyes.update(minGapS + durationS / 2);
  const reopening = eyes.eyes[0].openness;
  assert.ok(reopening > minOpen + 0.05 && reopening < 0.5, `w połowie mrugnięcia: ${reopening}`);
  eyes.update(minGapS + durationS + 0.01);
  assert.equal(eyes.eyes[0].openness, 1, 'po mrugnięciu otwarte');
  // Następne mrugnięcie po kolejnym odstępie od końca poprzedniego (start w pierwszym
  // wywołaniu za progiem, domknięcie w następnym).
  const second = minGapS + durationS + 0.01 + minGapS;
  eyes.update(second - 0.05);
  assert.equal(eyes.eyes[0].openness, 1, 'przed drugim mrugnięciem otwarte');
  eyes.update(second);
  eyes.update(second + closeFraction * durationS);
  assert.ok(eyes.eyes[0].openness < 0.5, 'drugie mrugnięcie');
});

test('podwójne mrugnięcie: drugie przychodzi zaraz po pierwszym, trzeciego już nie ma (E5-07)', () => {
  const description = bodyWith();
  // Odstęp minimalny, po pierwszym mrugnięciu „tak” dla podwójnego, potem zwykły odstęp.
  const { eyes } = eyesFor(description, { random: scripted(0, 0, 0) });
  const { minGapS, durationS, closeFraction, doubleBlinkGapS } = CREATURE_CONFIG.blinking;
  eyes.update(minGapS);
  const firstEnd = minGapS + durationS + 0.001;
  eyes.update(firstEnd);
  assert.equal(eyes.eyes[0].openness, 1, 'między mrugnięciami otwarte');
  const secondStart = firstEnd + doubleBlinkGapS;
  eyes.update(secondStart);
  eyes.update(secondStart + closeFraction * durationS);
  assert.ok(eyes.eyes[0].openness < 0.5, `drugie mrugnięcie zaraz po pierwszym: ${eyes.eyes[0].openness}`);
  const secondEnd = secondStart + durationS + 0.001;
  eyes.update(secondEnd);
  // Po podwójnym mrugnięciu obowiązuje zwykły odstęp — nawet gdy los znów mówi „podwójne”.
  eyes.update(secondEnd + doubleBlinkGapS);
  eyes.update(secondEnd + doubleBlinkGapS + closeFraction * durationS);
  assert.equal(eyes.eyes[0].openness, 1, 'trzeciego mrugnięcia z rzędu nie ma');
});

/** Szarpie głową: skok prędkości węzłów przy głowie o podaną wartość (sam stan, bez kroku fizyki). */
function jolt(rig, speed) {
  rig.chain.velocities[0] = speed;
  rig.chain.velocities[2] = speed;
}

test('odruch: szarpnięcie głową zamyka oczy od razu, ale nie częściej niż co chwilę (E5-07)', () => {
  const description = bodyWith();
  const { rig, eyes } = eyesFor(description, { random: scripted(1, NO_DOUBLE, 1) }); // samoistne mrugnięcia daleko
  const { durationS, closeFraction, startleAccelAxes, startleRefractoryS } = CREATURE_CONFIG.blinking;
  // Skok prędkości w ciągu 10 ms odpowiadający trzykrotności progu przyspieszenia.
  const kick = 3 * startleAccelAxes * description.axis.length * 0.01;
  eyes.update(0.49);
  jolt(rig, kick);
  eyes.update(0.5);
  eyes.update(0.5 + closeFraction * durationS);
  assert.ok(eyes.eyes[0].openness < 0.2, `odruchowe mrugnięcie: ${eyes.eyes[0].openness}`);
  const end = 0.5 + durationS + 0.001;
  eyes.update(end);
  // Drugie szarpnięcie zaraz po pierwszym: oczy nie trzepoczą, następny odruch dopiero po przerwie.
  eyes.update(end + 0.04);
  jolt(rig, -kick);
  eyes.update(end + 0.05);
  eyes.update(end + 0.05 + closeFraction * durationS);
  assert.equal(eyes.eyes[0].openness, 1, 'w przerwie po odruchu oczy otwarte');
  const again = end + startleRefractoryS + 0.01;
  eyes.update(again - 0.01);
  jolt(rig, kick);
  eyes.update(again);
  eyes.update(again + closeFraction * durationS);
  assert.ok(eyes.eyes[0].openness < 0.2, 'po przerwie odruch działa znowu');
});

test('stworek jadący szybko i równo nie mruga odruchowo: liczy się szarpnięcie, nie prędkość (audyt E5)', () => {
  const description = bodyWith();
  const { rig, eyes } = eyesFor(description, { random: scripted(1, NO_DOUBLE, 1) }); // samoistne mrugnięcia daleko
  // Rozpędzanie przez pół sekundy do 1,5 długości osi na sekundę, potem równa jazda przez 4 s.
  const cruise = 1.5 * description.axis.length;
  let closed = 0;
  for (let frame = 1; frame <= 270; frame += 1) {
    jolt(rig, cruise * Math.min(1, frame / 30));
    eyes.update(frame / 60);
    if (eyes.eyes[0].openness < 1) closed += 1;
  }
  assert.equal(closed, 0, `klatek z przymkniętymi oczami: ${closed}`);
});

test('zwykłe falowanie nie rusza oczu: daleko od progu odruchu i od progu patrzenia za ruchem', () => {
  // Mały stworek faluje najszybciej, duży najwolniej — oba muszą zostać poniżej progów.
  const small = parseDrawing({ version: 1, width: 1000, height: 1000, strokes: [{ id: 1, points: [500, 500], lineWidth: 12 }] });
  const large = parseDrawing({
    version: 1,
    width: 1000,
    height: 2000,
    strokes: [{ id: 1, points: segment(500, 100, 500, 1900, 40), lineWidth: 12 }],
  });
  for (const description of [small, bodyWith(), large]) {
    const rig = createRig(description);
    const length = description.axis.length;
    const count = rig.chain.count;
    const previous = new Float64Array(count * 2);
    let sharpest = 0; // największa zmiana prędkości węzła na sekundę (długości osi na s²)
    let fastestHead = 0; // największa prędkość węzłów przy głowie (długości osi na s)
    for (let frame = 0; frame < 1800; frame += 1) {
      previous.set(rig.chain.velocities);
      rig.update(1000 / 60);
      const v = rig.chain.velocities;
      for (let i = 0; i < count; i += 1) {
        if (frame > 0) sharpest = Math.max(sharpest, Math.hypot(v[2 * i] - previous[2 * i], v[2 * i + 1] - previous[2 * i + 1]) * 60 / length);
        if (i <= 2) fastestHead = Math.max(fastestHead, Math.hypot(v[2 * i], v[2 * i + 1]) / length);
      }
    }
    const { startleAccelAxes } = CREATURE_CONFIG.blinking;
    const { followMinSpeedAxes } = CREATURE_CONFIG.gaze;
    assert.ok(sharpest < startleAccelAxes / 3, `oś ${length}: zmiana prędkości ${sharpest} osi/s², próg odruchu ${startleAccelAxes}`);
    assert.ok(fastestHead < followMinSpeedAxes, `oś ${length}: głowa ${fastestHead} osi/s, próg patrzenia za ruchem ${followMinSpeedAxes}`);
  }
});

test('powieki zamykają się w poprzek linii łączącej oczy — od frontu i z boku (E5-07)', () => {
  // Od frontu: oczy obok siebie w poprzek pionowego ciała → powieki zamykają się w pionie.
  const front = eyesFor(bodyWith({ points: [470, 300] }, { points: [530, 300] })).eyes;
  for (const eye of front.eyes) assert.ok(Math.abs(Math.abs(eye.lidY) - 1) < 1e-6, `front: (${eye.lidX}, ${eye.lidY})`);
  // Z boku: oczy obok siebie wzdłuż poziomego ciała → powieki dalej zamykają się w pionie.
  const side = eyesFor(
    parseDrawing({
      version: 1,
      width: 1000,
      height: 1000,
      strokes: [
        { id: 1, points: segment(200, 500, 800, 500, 25), lineWidth: 12 },
        { id: 2, points: [700, 440], lineWidth: 10 },
        { id: 3, points: [750, 440], lineWidth: 10 },
      ],
    }),
  ).eyes;
  assert.equal(side.eyes.length, 2);
  for (const eye of side.eyes) assert.ok(Math.abs(eye.lidY) > 0.99, `bok: (${eye.lidX}, ${eye.lidY})`);
  // Pojedyncze oko nie ma pary: mruga w pionie rysunku.
  const single = eyesFor(bodyWith({ points: [480, 280] })).eyes;
  assert.ok(Math.abs(Math.abs(single.eyes[0].lidY) - 1) < 1e-6, 'pojedyncze oko');
});

test('powieki obracają się razem z głową: obrót ciała o 90° obraca kierunek mrugania (E5-07)', () => {
  const description = bodyWith({ points: [470, 300] }, { points: [530, 300] });
  const { rig, eyes } = eyesFor(description);
  assert.ok(Math.abs(Math.abs(eyes.eyes[0].lidY) - 1) < 1e-6, 'w spoczynku w pionie');
  // Cały kręgosłup obrócony o 90° wokół głowy (bez fizyki — czysta geometria pozy).
  const { positions, restPose, count } = rig.chain;
  for (let i = 0; i < count; i += 1) {
    const dx = restPose[2 * i] - restPose[0];
    const dy = restPose[2 * i + 1] - restPose[1];
    positions[2 * i] = restPose[0] - dy;
    positions[2 * i + 1] = restPose[1] + dx;
  }
  eyes.update(0.001);
  for (const eye of eyes.eyes) {
    assert.ok(Math.abs(Math.abs(eye.lidX) - 1) < 1e-6, `po obrocie powieki w poziomie: (${eye.lidX}, ${eye.lidY})`);
  }
});

test('oczy jadą za szkieletem: przesunięcie węzła głowy przesuwa dorysowane oczy', () => {
  const description = bodyWith();
  const { rig, eyes } = eyesFor(description);
  const before = eyes.eyes.map((eye) => eye.x);
  rig.chain.positions[0] += 80; // węzeł głowy w bok, bez fizyki
  rig.chain.positions[2] += 80; // i następny — oczy leżą na pierwszym odcinku
  eyes.update(0.001);
  for (let i = 0; i < eyes.eyes.length; i += 1) {
    assert.ok(eyes.eyes[i].x > before[i] + 40, `oko ${i} nie pojechało za głową: ${eyes.eyes[i].x}`);
  }
});

test('układ oczu (E6-06): te same oczy co u żywego stworka, a ustawione z tej samej pozy — co do bitu', () => {
  for (const description of [bodyWith({ points: [470, 300] }, { points: [530, 300] }), bodyWith()]) {
    const { rig, eyes } = eyesFor(description);
    const layout = createEyeLayout(description);
    const build = ({ strokeIndex, s, d, radius, travel, pupils }) => ({ strokeIndex, s, d, radius, travel, pupils });
    assert.deepEqual(layout.eyes.map(build), eyes.eyes.map(build), 'oczy, zasięg spojrzenia i źrenice');
    // Kręgosłup obrócony o 90° wokół głowy (bez fizyki): oczy żywego stworka po kroku oczu…
    const { positions, restPose, count } = rig.chain;
    for (let i = 0; i < count; i += 1) {
      positions[2 * i] = restPose[0] - (restPose[2 * i + 1] - restPose[1]);
      positions[2 * i + 1] = restPose[1] + (restPose[2 * i] - restPose[0]);
    }
    eyes.update(0.001);
    // …i układ ustawiony z tej samej pozy, otwarcia i spojrzenia (lustro u gościa) są identyczne.
    layout.place(rig.locate, eyes.eyes[0].openness);
    layout.look(eyes.eyes[0].lookX / eyes.eyes[0].travel, eyes.eyes[0].lookY / eyes.eyes[0].travel);
    const pose = ({ x, y, dirX, dirY, openness, lidX, lidY, lookX, lookY }) => ({ x, y, dirX, dirY, openness, lidX, lidY, lookX, lookY });
    assert.deepEqual(layout.eyes.map(pose), eyes.eyes.map(pose));
  }
});

test('układ oczu: place ustawia otwarcie powiek, a look przesuwa każde oko o swój zasięg spojrzenia (E6-06)', () => {
  const description = bodyWith();
  const { rig } = eyesFor(description);
  const layout = createEyeLayout(description);
  layout.place(rig.locate, 0.3);
  layout.look(0.6, -0.8);
  for (const eye of layout.eyes) {
    assert.equal(eye.openness, 0.3);
    assert.equal(eye.lookX, 0.6 * eye.travel);
    assert.equal(eye.lookY, -0.8 * eye.travel);
    const middle = { x: 0, y: 0 };
    rig.locate(eye.s, eye.d, middle);
    assert.deepEqual([eye.x, eye.y], [middle.x, middle.y], 'środek oka z pozy');
  }
});

// --- Wzrok (E5-07): spojrzenie z gaze.js zamienione na przesunięcie źrenicy albo kreski oka. ---

/** Prowadzi oczy przez podany czas klatkami po 1/60 s, zaczynając od chwili `from`. */
function watch(eyes, from, seconds) {
  let time = from;
  for (let i = 0; i < Math.round(seconds * 60); i += 1) {
    time += 1 / 60;
    eyes.update(time);
  }
  return time;
}

// Zerknięcia daleko w przyszłości: testy wzroku mierzą tylko wskazany punkt i ruch głowy.
const NO_GLANCES = { gazeRandom: scripted(1) };

test('w chwili ożywienia wzrok jest na wprost: oczy dokładnie tam, gdzie na rysunku (E5-07)', () => {
  const { eyes } = eyesFor(bodyWith({ points: [470, 300] }, { points: [530, 300] }));
  for (const eye of eyes.eyes) {
    assert.equal(eye.lookX, 0);
    assert.equal(eye.lookY, 0);
  }
});

test('dorysowane oczy patrzą na wskazany punkt, źrenica zostaje w obwódce, a zwolniony wzrok wraca (E5-07)', () => {
  const { eyes } = eyesFor(bodyWith(), NO_GLANCES);
  const { outlineFraction, pupilFraction } = CREATURE_CONFIG.eyes;
  const travel = eyes.eyes[0].radius * (1 - outlineFraction - pupilFraction);
  eyes.lookAt(5000, eyes.eyes[0].y); // daleko w prawo, na wysokości oczu
  let time = watch(eyes, 0, 0.5);
  for (const eye of eyes.eyes) {
    assert.ok(eye.lookX > travel * 0.95, `źrenica w prawo: ${eye.lookX} z ${travel}`);
    assert.ok(Math.abs(eye.lookY) < travel * 0.05, `bez odchylenia w pionie: ${eye.lookY}`);
    assert.ok(Math.hypot(eye.lookX, eye.lookY) <= travel + 1e-9, 'źrenica w obwódce');
  }
  eyes.lookAhead();
  time = watch(eyes, time, 0.5);
  for (const eye of eyes.eyes) {
    assert.ok(Math.hypot(eye.lookX, eye.lookY) < travel * 0.01, `po zwolnieniu na wprost: ${eye.lookX}`);
  }
});

test('narysowane oko bez źrenicy przesuwa się w stronę spojrzenia najwyżej o ułamek grubości kreski (E5-07)', () => {
  const { eyes } = eyesFor(bodyWith({ points: [470, 300] }, { points: [530, 300] }), NO_GLANCES);
  eyes.lookAt(-5000, 300); // daleko w lewo
  watch(eyes, 0, 0.5);
  for (const eye of eyes.eyes) {
    const limit = 10 * CREATURE_CONFIG.gaze.drawnEyeShift; // kropki z bodyWith mają kreskę 10 j.
    assert.ok(eye.lookX < -limit * 0.95 && eye.lookX >= -limit - 1e-9, `przesunięcie ${eye.lookX}, granica ${limit}`);
    // Środek oka (do mrugania i przypięcia) zostaje na miejscu — przesuwa się tylko rysowana kreska.
    assert.ok(Math.abs(eye.y - 300) < 1e-6);
  }
});

test('wzrok podąża za ruchem głowy: szybki ruch w bok zwraca oczy w tę stronę (E5-07)', () => {
  const description = bodyWith();
  const { rig, eyes } = eyesFor(description, { ...NO_GLANCES, random: scripted(1, NO_DOUBLE, 1) });
  // Węzły przy głowie pędzą w prawo szybciej niż górny próg patrzenia za ruchem (sam stan, bez fizyki).
  const speed = 2 * CREATURE_CONFIG.gaze.followFullSpeedAxes * description.axis.length;
  rig.chain.velocities[0] = speed;
  rig.chain.velocities[2] = speed;
  watch(eyes, 0, 0.5);
  for (const eye of eyes.eyes) assert.ok(eye.lookX > eye.travel * 0.95, `oczy za ruchem: ${eye.lookX}`);
});

// --- Ustalenia audytu etapu 5: oko ze źrenicą i wartości nieskończone we wzroku. ---

test('oko ze źrenicą: patrzy sama źrenica i zostaje wewnątrz oka (audyt E5)', () => {
  const ring = (cx, cy, r) => {
    const points = [];
    for (let i = 0; i < 24; i += 1) points.push(cx + r * Math.cos((2 * Math.PI * i) / 24), cy + r * Math.sin((2 * Math.PI * i) / 24));
    return points;
  };
  const description = bodyWith(
    { points: ring(440, 300, 30), lineWidth: 12 },
    { points: ring(560, 300, 30), lineWidth: 12 },
    { points: [440, 300], lineWidth: 12 },
    { points: [560, 300], lineWidth: 12 },
  );
  const { eyes } = eyesFor(description, NO_GLANCES);
  assert.deepEqual(eyes.eyes.map((eye) => eye.strokeIndex), [1, 2]);
  assert.deepEqual(eyes.eyes.map((eye) => eye.pupils), [[3], [4]]);
  // Wnętrze oka 24 j. (promień 30 minus pół kreski), źrenica 6 j.: do krawędzi zostaje 18 j.
  const reach = 18 * CREATURE_CONFIG.gaze.pupilReach;
  eyes.lookAt(5000, 300);
  watch(eyes, 0, 0.5);
  for (const eye of eyes.eyes) {
    assert.ok(Math.abs(eye.travel - reach) < 1e-6, `zasięg źrenicy ${eye.travel}, oczekiwano ${reach}`);
    assert.ok(eye.lookX > reach * 0.95 && eye.lookX <= reach + 1e-9, `źrenica w prawo: ${eye.lookX}`);
  }
});

test('punkt do patrzenia z wartością nieskończoną jest pomijany i nie zatruwa wzroku (audyt E5)', () => {
  const { eyes } = eyesFor(bodyWith(), NO_GLANCES);
  eyes.lookAt(Number.POSITIVE_INFINITY, 300);
  eyes.lookAt(200, Number.NaN);
  const time = watch(eyes, 0, 0.5);
  for (const eye of eyes.eyes) {
    assert.equal(eye.lookX, 0);
    assert.equal(eye.lookY, 0);
  }
  // Poprawny punkt po błędnych działa normalnie.
  eyes.lookAt(5000, eyes.eyes[0].y);
  watch(eyes, time, 0.5);
  assert.ok(eyes.eyes[0].lookX > 0, `po poprawnym punkcie wzrok rusza: ${eyes.eyes[0].lookX}`);
});
