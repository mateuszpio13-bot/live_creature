// Testy szturchnięcia (E6-00): sylwetka do trafienia (kreska, wnętrze obrysu, końce ciała, przerwa
// w tuszu, bieżąca poza i grubość, zgięte szerokie ciało), kierunek i zasięg impulsu (także za końcem
// ciała, w czasie falowania i tuż obok węzła), masy, powrót
// do rysunku w limitach geometrii, seria szybkich stuknięć, odruch mrugania, tryb przesuwający
// (D-20: nowe miejsce w kształcie rysunku, granice sceny). Opis postaci z prawdziwego parsera,
// impuls przez rig — tak jak w silniku; przypadki brzegowe na łańcuchu złożonym ręcznie.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDrawing } from '../../src/creature/creature-parser.js';
import { createRig } from '../../src/creature/rig.js';
import { createEyes, chooseEyes } from '../../src/creature/animation/blinking.js';
import { createPoke } from '../../src/creature/physics/poke.js';
import { CREATURE_CONFIG } from '../../src/creature/creature-config.js';

// Bez falowania i oddechu: łańcuch stoi, dopóki go nie szturchnąć.
const CALM = Object.freeze({
  ...CREATURE_CONFIG,
  idle: Object.freeze({ ...CREATURE_CONFIG.idle, swayFraction: 0 }),
  breathing: Object.freeze({ ...CREATURE_CONFIG.breathing, depth: 0 }),
});
const FRAME_MS = 1000 / 60;

function segment(x0, y0, x1, y1, n) {
  const points = [];
  for (let i = 0; i < n; i += 1) {
    const f = i / (n - 1);
    points.push(x0 + (x1 - x0) * f, y0 + (y1 - y0) * f);
  }
  return points;
}

/** Wąż: pozioma kreska grubości 12 od x = 100 do 900 na y = 500; głowa z lewej, +d w dół. */
function describeSnake() {
  return parseDrawing({
    version: 1,
    width: 1000,
    height: 1000,
    strokes: [{ id: 1, points: segment(100, 500, 900, 500, 60), lineWidth: 12 }],
  });
}

/** Kleks: obrys koła o promieniu 200 wokół (500, 500) — gruby stworek bez tuszu w środku. */
function describeBlob() {
  const ring = [];
  for (let i = 0; i <= 96; i += 1) {
    ring.push(500 + 200 * Math.cos((2 * Math.PI * i) / 96), 500 + 200 * Math.sin((2 * Math.PI * i) / 96));
  }
  return parseDrawing({ version: 1, width: 1000, height: 1000, strokes: [{ id: 1, points: ring, lineWidth: 12 }] });
}

const speedOf = (rig, node) => Math.hypot(rig.chain.velocities[2 * node], rig.chain.velocities[2 * node + 1]);
const stands = (rig) => rig.chain.velocities.every((value) => value === 0);

/** Największe odchylenie długości segmentu od spoczynkowej (ułamek). */
function maxStretch(rig) {
  const { positions: p, restPose: r, count } = rig.chain;
  let worst = 0;
  for (let i = 0; i < count - 1; i += 1) {
    const now = Math.hypot(p[2 * i + 2] - p[2 * i], p[2 * i + 3] - p[2 * i + 1]);
    const rest = Math.hypot(r[2 * i + 2] - r[2 * i], r[2 * i + 3] - r[2 * i + 1]);
    worst = Math.max(worst, Math.abs(now - rest) / rest);
  }
  return worst;
}

/** Największa odległość zdeformowanych punktów od rysunku. */
function maxDeviation(rig, description) {
  let worst = 0;
  for (let s = 0; s < rig.strokes.length; s += 1) {
    const source = description.strokes[s].points;
    const now = rig.strokes[s].points;
    for (let i = 0; i < source.length; i += 2) worst = Math.max(worst, Math.hypot(now[i] - source[i], now[i + 1] - source[i + 1]));
  }
  return worst;
}

/** Grubość ciała w miejscu s: odsunięcie punktu (s, 100) od osi względem rysunku. */
function widthAt(rig, s) {
  const onAxis = { x: 0, y: 0 };
  const beside = { x: 0, y: 0 };
  rig.locate(s, 0, onAxis);
  rig.locate(s, 100, beside);
  return Math.hypot(beside.x - onAxis.x, beside.y - onAxis.y) / 100;
}

test('trafia kreska stworka i jej grubość, a punkt obok — dopiero z zapasem trafienia', () => {
  const rig = createRig(describeSnake(), CALM);
  assert.equal(rig.poke(500, 503, 0), true, 'w grubości kreski');
  rig.chain.velocities.fill(0);
  assert.equal(rig.poke(500, 520, 0), false, '20 j. od osi, kreska ma pół grubości 6');
  assert.ok(stands(rig), 'chybienie nie rusza łańcucha');
  assert.equal(rig.poke(500, 520, 16), true, 'z zapasem 16 j.');
});

test('za końcem ciała wystaje tylko grubość kreski (plus zapas)', () => {
  const rig = createRig(describeSnake(), CALM);
  assert.equal(rig.poke(95, 500, 0), true, '5 j. za głową');
  assert.equal(rig.poke(80, 500, 0), false, '20 j. za głową');
  assert.equal(rig.poke(80, 500, 16), true, '20 j. za głową z zapasem 16');
  assert.equal(rig.poke(930, 500, 0), false, '30 j. za ogonem');
});

test('wnętrze narysowanego obrysu też jest stworkiem, a punkt za obrysem nie', () => {
  const rig = createRig(describeBlob(), CALM);
  assert.equal(rig.poke(500, 500, 0), true, 'środek kleksa — bez tuszu, ale w sylwetce');
  assert.equal(rig.poke(560, 540, 0), true, 'wnętrze poza osią');
  assert.equal(rig.poke(705, 500, 0), true, 'na obrysie');
  rig.chain.velocities.fill(0);
  assert.equal(rig.poke(712, 500, 0), false, 'tuż za obrysem');
  assert.equal(rig.poke(800, 500, 16), false, 'daleko za obrysem, także z zapasem');
  assert.ok(stands(rig));
});

test('dorysowane oczy chudego stworka należą do sylwetki, ale nie wydłużają jej za głowę', () => {
  // Wąż bez oczu dostaje dwa przy głowie, daleko poza kreską grubości 12 — to najbardziej oczywisty
  // cel dla palca, a stuknięcie w środek oka chybiało.
  const description = describeSnake();
  const rig = createRig(description, CALM);
  const added = chooseEyes(description);
  assert.deepEqual(
    added.map(({ strokeIndex }) => strokeIndex),
    [-1, -1],
  );
  const at = { x: 0, y: 0 };
  for (const { s, d, radius } of added) {
    assert.ok(Math.abs(d) - radius > 6 + 1, 'oko w całości poza kreską');
    for (const [ds, dd] of [
      [0, 0],
      [0, 0.8],
      [0, -0.8],
      [0.8, 0],
      [-0.8, 0],
    ]) {
      rig.locate(s + (ds * radius) / description.axis.length, d + dd * radius, at);
      assert.equal(rig.poke(at.x, at.y, 0), true, `oko (${s}, ${d}) w punkcie ${ds}, ${dd}`);
      rig.chain.velocities.fill(0);
    }
  }
  assert.equal(rig.poke(80, 500, 0), false, '20 j. za głową — jak bez oczu');
  rig.locate(0.5, added[1].d, at);
  assert.equal(rig.poke(at.x, at.y, 0), false, 'w połowie ciała na wysokości oka — obok kreski');
});

test('przerwa w tuszu wzdłuż osi: sylwetka ciągnie się przez nią, ale nie poszerza', () => {
  // Głowa-kropka odsunięta od tułowia o 150 j.: pasma między nimi nie mają tuszu.
  const description = parseDrawing({
    version: 1,
    width: 1000,
    height: 1000,
    strokes: [
      { id: 1, points: [500, 150], lineWidth: 20 },
      { id: 2, points: segment(500, 300, 500, 800, 30), lineWidth: 12 },
    ],
  });
  const rig = createRig(description, CALM);
  assert.equal(rig.poke(500, 220, 0), true, 'na osi w przerwie');
  assert.equal(rig.poke(530, 220, 0), false, '30 j. obok osi w przerwie');
});

test('sylwetka idzie za bieżącą pozą: trafia tam, gdzie stworek jest teraz', () => {
  const rig = createRig(describeSnake(), CALM);
  for (let i = 1; i < rig.chain.positions.length; i += 2) rig.chain.positions[i] += 100;
  assert.equal(rig.poke(500, 500, 0), false, 'miejsce z rysunku jest już puste');
  assert.equal(rig.poke(500, 600, 0), true, 'stworek przesunięty o 100 j. w dół');
});

/** Rysowana poza prostego łańcucha wzdłuż osi x od 0 do 200, z grubością ciała `scale` (jak rig.locate). */
function straightPlace(scale) {
  return (s, d, target) => {
    target.x = 200 * s;
    target.y = d * scale;
    target.dirX = 1;
    target.dirY = 0;
  };
}

test('zgięte szerokie ciało: każdy widoczny punkt tuszu trafia, a punkt obok ciała — nie', () => {
  // Elipsa 700 × 500: tusz sięga ~0,36 osi od kręgosłupa — dalej niż długość segmentu. Rzut na
  // łamaną kręgosłupa gubił tu przy zgięciu część rysunku (pomiar E6-00); sylwetka w ramce tuszu nie.
  const ring = [];
  for (let i = 0; i <= 120; i += 1) {
    ring.push(500 + 350 * Math.cos((2 * Math.PI * i) / 120), 500 + 250 * Math.sin((2 * Math.PI * i) / 120));
  }
  const description = parseDrawing({ version: 1, width: 1000, height: 1000, strokes: [{ id: 1, points: ring, lineWidth: 12 }] });
  const rig = createRig(description, CALM);
  const { chain } = rig;
  const length = description.axis.length;
  // Łuk: każdy segment skręca o 20° względem poprzedniego (jak w serii szybkich stuknięć).
  let angle = Math.atan2(description.axis.dirY, description.axis.dirX);
  for (let i = 1; i < chain.count; i += 1) {
    chain.positions[2 * i] = chain.positions[2 * i - 2] + (Math.cos(angle) * length) / (chain.count - 1);
    chain.positions[2 * i + 1] = chain.positions[2 * i - 1] + (Math.sin(angle) * length) / (chain.count - 1);
    angle += (20 * Math.PI) / 180;
  }
  rig.pose();
  const slop = 0.01 * length; // cięciwa czworoboku pasma odstaje od łuku tuszu o ułamek procenta osi
  let misses = 0;
  const points = rig.strokes[0].points;
  for (let i = 0; i < points.length; i += 2) {
    if (!rig.poke(points[i], points[i + 1], slop)) misses += 1;
    chain.velocities.fill(0);
  }
  assert.equal(misses, 0, `pudła na widocznym tuszu: ${misses}/${points.length / 2}`);
  const outside = { x: 0, y: 0 };
  rig.locate(0.5, 400, outside); // ~0,2 osi za obrysem, po zewnętrznej stronie łuku
  assert.equal(rig.poke(outside.x, outside.y, slop), false, 'obok zgiętego ciała');
});

test('grubość ciała poszerza sylwetkę; punkt z wartością nieskończoną nigdy nie trafia', () => {
  // Łańcuch wzdłuż osi x, tusz po obu stronach do 20 j. we wszystkich pasmach.
  const pins = [];
  for (const s of [0, 0.3, 0.5, 0.8, 1]) pins.push(s, -20, s, 20);
  const make = (scale) => {
    const chain = {
      count: 3,
      positions: Float64Array.from([0, 0, 100, 0, 200, 0]),
      velocities: new Float64Array(6),
    };
    const body = {
      strokes: [{ pins, lineWidth: 0 }],
      masses: [1, 1, 1],
      axisLength: 200,
      girth: 0.1,
      place: straightPlace(scale),
    };
    return createPoke(chain, body, { ...CREATURE_CONFIG.poke, profileBins: 4 });
  };
  assert.equal(make(1).hits(100, 25, 0), false, 'grubość z rysunku: 25 j. to już obok');
  assert.equal(make(1.5).hits(100, 25, 0), true, 'ciało ściśnięte i szersze o połowę');
  const poker = make(1);
  for (const [x, y] of [
    [Number.NaN, 0],
    [100, Infinity],
    [-Infinity, 5],
  ]) {
    assert.equal(poker.poke(x, y, 16), false, `${x}, ${y}`);
  }
  assert.equal(poker.hits(100, 60, Number.NaN), false, 'zapas NaN liczy się jak brak zapasu');
});

test('kierunek: ciało odskakuje od palca i ściska się w stronę miejsca dotknięcia', () => {
  const rig = createRig(describeSnake(), CALM);
  const before = Float64Array.from(rig.chain.positions);
  // Palec 3 j. nad środkiem węża (węzeł 3 leży dokładnie w x = 500).
  assert.equal(rig.poke(500, 497, 0), true);
  const v = rig.chain.velocities;
  assert.ok(Math.abs(v[6]) < 1e-9, `środek nie ma kierunku ściśnięcia: vx = ${v[6]}`);
  assert.ok(v[7] > 0, 'środek odskakuje w dół, od palca');
  assert.ok(v[4] > 0 && v[8] < 0, 'sąsiedzi ruszają ku miejscu dotknięcia (ściśnięcie)');
  assert.ok(Math.abs(v[4] + v[8]) < 1e-6, 'symetrycznie po obu stronach');
  assert.deepEqual(rig.chain.positions, before, 'stuknięcie zmienia prędkości, nie położenia');
});

test('falowanie: stuknięcie za głową albo ogonem pcha koniec ciała w głąb, bez szarpnięcia w bok', () => {
  // Z falowaniem stan fizyki wyprzedza rysowaną pozę o niedogonioną część kroku. Kierunek ściśnięcia
  // liczony między nimi dawał końcowi ciała prędkość w bok równą odepchnięciu.
  for (const [s, sign] of [
    [1, 1],
    [0, -1],
  ]) {
    const rig = createRig(describeSnake());
    for (let frame = 0; frame < 90; frame += 1) rig.update(FRAME_MS);
    rig.update(5); // klatka w połowie kroku fizyki — poza zostaje za stanem fizyki
    const end = { x: 0, y: 0, dirX: 0, dirY: 0 };
    rig.locate(s, 0, end);
    const node = s === 1 ? rig.chain.count - 1 : 0;
    const before = [rig.chain.velocities[2 * node], rig.chain.velocities[2 * node + 1]];
    assert.equal(rig.poke(end.x + sign * end.dirX * 8, end.y + sign * end.dirY * 8, 16), true);
    const dvx = rig.chain.velocities[2 * node] - before[0];
    const dvy = rig.chain.velocities[2 * node + 1] - before[1];
    const inward = -sign * (dvx * end.dirX + dvy * end.dirY);
    const across = Math.abs(-dvx * end.dirY + dvy * end.dirX);
    assert.ok(inward > 0, `koniec ${s} wpychany w głąb: ${inward}`);
    assert.ok(across < 1e-9 * inward, `koniec ${s}: w bok ${across}, w głąb ${inward}`);
  }
});

test('palec za końcem ciała wpycha je w głąb: całe ciało, słabnąc wzdłuż, a nie sam czubek', () => {
  const rig = createRig(describeSnake(), CALM);
  assert.equal(rig.poke(95, 500, 0), true, '5 j. za głową');
  const v = rig.chain.velocities;
  for (let i = 0; i < rig.chain.count; i += 1) assert.ok(Math.abs(v[2 * i + 1]) < 1e-9, `węzeł ${i} bez ruchu w bok`);
  assert.ok(v[0] > 0, 'głowa w głąb');
  // Ściśnięcie biegło tu dokładnie przeciw odepchnięciu i znosiło je co do bitu: ruszała sama głowa.
  assert.ok(v[2] > 0.2 * v[0], `drugi węzeł też w głąb: ${v[2] / v[0]} prędkości głowy`);
  assert.ok(v[4] < v[2], 'dalej słabiej');
});

test('przy samym palcu ściśnięcie słabnie: kierunek nie przeskakuje, gdy palec mija węzeł', () => {
  // Palec 3 j. nad wężem, pół jednostki przed i za węzłem 3 (x = 500).
  const along = (x) => {
    const rig = createRig(describeSnake(), CALM);
    assert.equal(rig.poke(x, 497, 0), true);
    return Array.from({ length: rig.chain.count }, (_, i) => rig.chain.velocities[2 * i]);
  };
  const before = along(499.5);
  const after = along(500.5);
  const kick = (CREATURE_CONFIG.poke.speedAxes * describeSnake().axis.length) / describeSnake().spineMasses[3];
  assert.ok(Math.abs(before[3] - after[3]) < 0.05 * kick, `węzeł pod palcem: ${before[3]} → ${after[3]}`);
  // Sąsiedzi o segment dalej — pełne ściśnięcie ku palcowi, jak dotąd.
  for (const v of [before, after]) assert.ok(v[2] > 0 && v[4] < 0, 'sąsiedzi ku miejscu dotknięcia');
});

test('zasięg wzdłuż ciała: chudy stworek wygina się w miejscu dotknięcia, gruby odskakuje w całości', () => {
  const snake = createRig(describeSnake(), CALM);
  snake.poke(120, 500, 0); // przy głowie
  const snakeFar = speedOf(snake, 6) / speedOf(snake, 0);
  const blob = createRig(describeBlob(), CALM);
  blob.poke(500, 320, 0); // przy głowie (górze)
  const blobFar = speedOf(blob, 6) / speedOf(blob, 0);
  assert.ok(snakeFar < 1e-3, `ogon węża prawie stoi: ${snakeFar}`);
  assert.ok(blobFar > 0.1, `dół kleksa rusza razem z górą: ${blobFar}`);
});

test('masa węzła: dwa razy cięższy węzeł dostaje dwa razy mniejszą prędkość', () => {
  const speedAt = (masses) => {
    const chain = { count: 3, positions: Float64Array.from([0, 0, 100, 0, 200, 0]), velocities: new Float64Array(6) };
    const body = {
      strokes: [{ pins: [0, 0, 0.5, 0, 1, 0], lineWidth: 20 }],
      masses,
      axisLength: 200,
      girth: 0,
      place: straightPlace(1),
    };
    createPoke(chain, body, CREATURE_CONFIG.poke).poke(100, -5, 0);
    return Math.hypot(chain.velocities[2], chain.velocities[3]);
  };
  const light = speedAt([1, 1, 1]);
  const heavy = speedAt([1, 2, 1]);
  assert.ok(light > 0);
  assert.ok(Math.abs(heavy / light - 0.5) < 1e-12, `stosunek ${heavy / light}`);
});

test('squash & stretch w ruchu: szturchnięty w środek kleks grubieje i chudnie, a bez ściśnięcia prawie nie', () => {
  const description = describeBlob();
  const range = (config) => {
    const rig = createRig(description, config);
    rig.poke(500, 500, 0);
    let low = 1;
    let high = 1;
    for (let frame = 0; frame < 60; frame += 1) {
      rig.update(FRAME_MS);
      for (const s of [0.3, 0.5, 0.7]) {
        low = Math.min(low, widthAt(rig, s));
        high = Math.max(high, widthAt(rig, s));
      }
    }
    return { low, high };
  };
  const squeezed = range(CALM);
  assert.ok(squeezed.high > 1.15 && squeezed.low < 0.95, `grubość ${squeezed.low}–${squeezed.high}`);
  const flat = range({ ...CALM, poke: { ...CALM.poke, squashShare: 0 } });
  assert.ok(flat.high < 1.05 && flat.low > 0.95, `bez ściśnięcia ${flat.low}–${flat.high}`);
});

test('po szturchnięciu stworek wraca do rysunku, a segmenty przez cały czas zostają w paśmie długości', () => {
  for (const [description, x, y] of [
    [describeSnake(), 300, 494],
    [describeBlob(), 640, 450],
  ]) {
    const rig = createRig(description, CALM);
    assert.equal(rig.poke(x, y, 0), true);
    let worst = 0;
    let moved = 0;
    for (let frame = 0; frame < 600; frame += 1) {
      rig.update(FRAME_MS);
      rig.pose();
      worst = Math.max(worst, maxStretch(rig));
      moved = Math.max(moved, maxDeviation(rig, description));
    }
    assert.ok(moved > 0.05 * description.axis.length, `szturchnięcie widać: ${moved}`);
    assert.ok(worst <= CREATURE_CONFIG.physics.stretchTolerance + 1e-9, `rozciąg ${worst}`);
    assert.ok(maxDeviation(rig, description) < 0.01, `po 10 s: ${maxDeviation(rig, description)}`);
  }
});

test('seria szybkich stuknięć nie rozrywa stworka i nie kumuluje energii', () => {
  const description = describeBlob();
  const rig = createRig(description, CALM);
  const spots = [
    [500, 500],
    [620, 420],
    [380, 600],
    [500, 330],
    [560, 650],
  ];
  let worst = 0;
  let finite = true;
  for (let frame = 0; frame < 60; frame += 1) {
    if (frame % 2 === 0) {
      const [x, y] = spots[(frame / 2) % spots.length];
      rig.poke(x, y, 20);
    }
    rig.update(FRAME_MS);
    worst = Math.max(worst, maxStretch(rig));
    if (!rig.chain.positions.every(Number.isFinite)) finite = false;
  }
  assert.ok(finite, 'wartości skończone');
  assert.ok(worst <= CREATURE_CONFIG.physics.stretchTolerance + 1e-9, `rozciąg ${worst}`);
  for (let frame = 0; frame < 300; frame += 1) rig.update(FRAME_MS);
  rig.pose();
  assert.ok(maxDeviation(rig, description) < 0.02 * description.axis.length, 'po 5 s stworek jest z powrotem w rysunku');
});

test('odruch mrugania: stuknięcie przy głowie zamyka oczy od razu, stuknięcie w ogon — nie', () => {
  const blinkAfterPoke = (x, y) => {
    const description = describeSnake();
    const rig = createRig(description, CALM);
    // Zwykłe mrugnięcia dopiero po ~5,5 s — w oknie pomiaru mruga tylko odruch.
    const eyes = createEyes(description, rig, CALM, { random: () => 0.999, gazeRandom: () => 0.999 });
    for (let frame = 0; frame < 60; frame += 1) {
      rig.update(FRAME_MS);
      eyes.update(rig.time());
    }
    const start = rig.time();
    rig.poke(x, y, 0);
    for (let frame = 0; frame < 120; frame += 1) {
      rig.update(FRAME_MS);
      eyes.update(rig.time());
      if (eyes.eyes[0].openness < 1) return rig.time() - start;
    }
    return Infinity;
  };
  // Oczy dorysowane przy głowie: 16% osi od lewego końca (x ≈ 228).
  assert.ok(blinkAfterPoke(228, 497) < 0.1, 'mrugnięcie zaraz po stuknięciu przy głowie');
  assert.equal(blinkAfterPoke(880, 497), Infinity, 'stuknięcie w ogon nie szarpie głową');
});

/** Przesunięcie stworka względem rysunku: przesunięcie pozy spoczynkowej (ruchomej kotwicy, D-20). */
function anchorOffset(rig, description) {
  return [rig.chain.restPose[0] - description.spine[0], rig.chain.restPose[1] - description.spine[1]];
}

/** Największa odległość kresek od rysunku przesuniętego o (dx, dy). */
function deviationFromMoved(rig, description, dx, dy) {
  let worst = 0;
  for (let s = 0; s < rig.strokes.length; s += 1) {
    const source = description.strokes[s].points;
    const now = rig.strokes[s].points;
    for (let i = 0; i < source.length; i += 2) {
      worst = Math.max(worst, Math.hypot(now[i] - source[i] - dx, now[i + 1] - source[i + 1] - dy));
    }
  }
  return worst;
}

test('tryb przesuwający: stworek sunie od palca i staje w nowym miejscu dokładnie w kształcie rysunku', () => {
  const description = describeSnake();
  const length = description.axis.length;
  const rig = createRig(description, CALM);
  // Palec 3 j. nad środkiem węża: odepchnięcie w dół.
  assert.equal(rig.poke(500, 497, 0, 'push'), true);
  for (let frame = 0; frame < 900; frame += 1) rig.update(FRAME_MS);
  rig.pose();
  const [dx, dy] = anchorOffset(rig, description);
  assert.ok(Math.abs(dx) < 1e-9 * length, `bez znoszenia w bok: ${dx}`);
  assert.ok(dy > 0.3 * length && dy < 0.5 * length, `droga ${(dy / length).toFixed(3)} osi w dół`);
  const worst = deviationFromMoved(rig, description, dx, dy);
  assert.ok(worst < 1e-6 * length, `kształt rysunku w nowym miejscu: odchyłka ${worst}`);
});

test('po przesunięciu tryb sprężysty wraca w nowe miejsce, a nie do rysunku', () => {
  const description = describeSnake();
  const rig = createRig(description, CALM);
  rig.poke(500, 497, 0, 'push');
  for (let frame = 0; frame < 900; frame += 1) rig.update(FRAME_MS);
  const [dx, dy] = anchorOffset(rig, description);
  const finger = { x: 0, y: 0 };
  rig.locate(0.3, -3, finger);
  assert.equal(rig.poke(finger.x, finger.y, 0, 'spring'), true);
  rig.locate(0.7, -3, finger);
  assert.equal(rig.poke(finger.x, finger.y, 0), true, 'bez trybu — sprężyste');
  for (let frame = 0; frame < 900; frame += 1) rig.update(FRAME_MS);
  rig.pose();
  assert.deepEqual(anchorOffset(rig, description), [dx, dy], 'kotwica stoi');
  assert.ok(deviationFromMoved(rig, description, dx, dy) < 0.01, 'stworek wrócił w nowe miejsce');
});

test('granice sceny: seria przesuwających stuknięć w stronę brzegu nie wypycha tuszu za scenę', () => {
  const description = describeSnake();
  const rig = createRig(description); // z falowaniem i oddechem — jak na ekranie
  assert.equal(rig.setBounds(0, 0, 1000, 1000), true);
  const finger = { x: 0, y: 0 };
  let lowest = -Infinity;
  let farthest = 0;
  let finite = true;
  for (let frame = 0; frame < 900; frame += 1) {
    // Co 0,4 s przez 10 s stuknięcie tuż nad środkiem ciała: każde pcha w dół, ku brzegowi sceny.
    if (frame % 24 === 0 && frame < 600) {
      rig.locate(0.5, -3, finger);
      rig.poke(finger.x, finger.y, 0, 'push');
    }
    rig.update(FRAME_MS);
    farthest = Math.max(farthest, anchorOffset(rig, description)[1]);
    rig.pose();
    for (const { points } of rig.strokes) {
      for (let i = 1; i < points.length; i += 2) {
        lowest = Math.max(lowest, points[i]);
        if (!Number.isFinite(points[i])) finite = false;
      }
    }
  }
  assert.ok(finite, 'wartości skończone');
  assert.ok(lowest <= 1000, `tusz najniżej na y = ${lowest.toFixed(1)}, brzeg sceny 1000`);
  // Kotwica dojeżdża do brzegu pomniejszonego o zapas (od dołu ramki tuszu), ale nie dalej.
  const edge = 1000 - CREATURE_CONFIG.anchor.edgeMarginAxes * description.axis.length - description.bounds.maxY;
  assert.ok(Math.abs(farthest - edge) < 1e-9, `kotwica najdalej ${farthest}, brzeg z zapasem ${edge}`);
});
