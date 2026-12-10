// Testy szkieletu (E4-03, D-13): stały krok z akumulatorem, limit skoku czasu, dokładny
// spoczynek (poza odtwarza rysunek co do punktu), powrót po zaburzeniu i brak rozjechania
// w długiej symulacji. Opis postaci pochodzi z prawdziwego parsera (E4-02).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDrawing } from '../../src/creature/creature-parser.js';
import { createRig } from '../../src/creature/rig.js';
import { CREATURE_CONFIG } from '../../src/creature/creature-config.js';

// Konfiguracja z wyciszonym ruchem spoczynkowym (falowanie i oddychanie): testy czystej fizyki szkieletu.
const NO_BREATH = Object.freeze({ ...CREATURE_CONFIG.breathing, depth: 0 });
const CALM = Object.freeze({
  ...CREATURE_CONFIG,
  idle: Object.freeze({ ...CREATURE_CONFIG.idle, swayFraction: 0 }),
  breathing: NO_BREATH,
});
// Samo falowanie, bez oddychania — do testów, które mierzą grubość ciała z innych przyczyn.
const SWAY_ONLY = Object.freeze({ ...CREATURE_CONFIG, breathing: NO_BREATH });
// Samo oddychanie, bez falowania — kręgosłup stoi, zmienia się tylko grubość.
const BREATH_ONLY = Object.freeze({ ...CREATURE_CONFIG, idle: Object.freeze({ ...CREATURE_CONFIG.idle, swayFraction: 0 }) });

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

/**
 * Ustawia łańcuch w czysty łuk: segmenty o długości spoczynkowej, kierunek skręca równomiernie
 * o totalTurn radianów na całym ciele. Bez kroku fizyki — czysta geometria pozy (jak w E5-01).
 */
function bendChain(rig, description, totalTurn) {
  const { chain } = rig;
  const segments = chain.count - 1;
  const step = totalTurn / (segments - 1);
  const segLen = description.axis.length / segments;
  let angle = Math.atan2(description.axis.dirY, description.axis.dirX);
  let x = chain.restPose[0];
  let y = chain.restPose[1];
  for (let i = 1; i < chain.count; i += 1) {
    x += Math.cos(angle) * segLen;
    y += Math.sin(angle) * segLen;
    chain.positions[2 * i] = x;
    chain.positions[2 * i + 1] = y;
    angle += step;
  }
}

/** Opis z jednej długiej kreski wzdłuż kartki — oś pewna, do testów geometrii ramki. */
function describeSpineStroke() {
  return parseDrawing({
    version: 1,
    width: 1000,
    height: 1000,
    strokes: [{ id: 1, points: segment(500, 150, 500, 850, 15), lineWidth: 12 }],
  });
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

test('ramka jest ciągła: punkt odsunięty w bok nie skacze na granicach segmentów (E5-02)', () => {
  const description = describeSpineStroke();
  const rig = createRig(description);
  bendChain(rig, description, (2 * Math.PI) / 3); // zgięcie 120° — stara ramka skakała o dziesiątki jednostek
  const d = 0.25 * description.axis.length;
  const before = { x: 0, y: 0 };
  const after = { x: 0, y: 0 };
  const segments = rig.chain.count - 1;
  for (let k = 1; k < segments; k += 1) {
    const s = k / segments;
    rig.locate(s - 1e-6, d, before);
    rig.locate(s + 1e-6, d, after);
    const jump = Math.hypot(after.x - before.x, after.y - before.y);
    assert.ok(jump < 0.05, `skok ${jump} przy węźle ${k}`);
  }
});

test('przy zgięciu tusz odsunięty w bok nie zawraca po wewnętrznej stronie łuku (E5-02)', () => {
  const description = describeSpineStroke();
  const rig = createRig(description);
  bendChain(rig, description, Math.PI / 3); // zgięcie 60°
  const probe = { x: 0, y: 0 };
  for (const side of [-1, 1]) {
    const d = side * 0.2 * description.axis.length;
    let prevX = 0;
    let prevY = 0;
    let prevDx = 0;
    let prevDy = 0;
    for (let i = 0; i <= 400; i += 1) {
      rig.locate(i / 400, d, probe);
      if (i > 0) {
        const dx = probe.x - prevX;
        const dy = probe.y - prevY;
        if (i > 1) assert.ok(dx * prevDx + dy * prevDy >= 0, `tusz zawraca przy s=${i / 400}, d=${d}`);
        prevDx = dx;
        prevDy = dy;
      }
      prevX = probe.x;
      prevY = probe.y;
    }
  }
});

test('na prostym kręgosłupie ramka odtwarza odwzorowanie osi parsera także poza osią (E5-02)', () => {
  const description = describeBody();
  const rig = createRig(description, CALM);
  const { axis } = description;
  const target = { x: 0, y: 0 };
  for (const [s, d] of [[0, 0], [0.5, 120], [0.37, -80], [1, 45], [0.999, 200]]) {
    rig.locate(s, d, target);
    const ex = axis.headX + axis.dirX * s * axis.length + axis.normX * d;
    const ey = axis.headY + axis.dirY * s * axis.length + axis.normY * d;
    const off = Math.hypot(target.x - ex, target.y - ey);
    assert.ok(off < 1e-9, `(s=${s}, d=${d}) odchyłka ${off}`);
  }
});

test('dynamika zależy od wielkości: mały stworek faluje szybciej niż duży (E5-03)', () => {
  // Przejścia bocznego wychylenia ogona przez zero w 30 s — miara częstotliwości falowania.
  const crossings = (description) => {
    const rig = createRig(description);
    const { normX, normY } = description.axis;
    const rest = rig.chain.restPose;
    const tail = (rig.chain.count - 1) * 2;
    let count = 0;
    let prev = 0;
    for (let i = 0; i < 1800; i += 1) {
      rig.update(1000 / 60);
      const off =
        (rig.chain.positions[tail] - rest[tail]) * normX + (rig.chain.positions[tail + 1] - rest[tail + 1]) * normY;
      if (i > 60 && prev < 0 && off >= 0) count += 1;
      prev = off;
    }
    return count;
  };
  const small = crossings(parseDrawing({ version: 1, width: 1000, height: 1000, strokes: [{ id: 1, points: [500, 500], lineWidth: 12 }] }));
  const large = crossings(
    parseDrawing({ version: 1, width: 1000, height: 2000, strokes: [{ id: 1, points: segment(100, 100, 900, 1900, 40), lineWidth: 12 }] }),
  );
  assert.ok(small > large * 1.8, `mały ${small} przejść vs duży ${large}`);
  assert.ok(small >= 12 && large <= 11, `wartości poza oczekiwanym rzędem: ${small}, ${large}`);
});

test('wydłużony stworek faluje falą wędrującą, okrągły kołysze się w całości (E5-03)', () => {
  // Średnia liczba zmian znaku wychylenia wzdłuż ciała: fala wędrująca daje ich wyraźnie więcej.
  const signChanges = (description) => {
    const rig = createRig(description);
    const { normX, normY } = description.axis;
    const rest = rig.chain.restPose;
    let total = 0;
    let frames = 0;
    for (let i = 0; i < 720; i += 1) {
      rig.update(1000 / 60);
      if (i < 120) continue; // rozbieg 2 s
      let changes = 0;
      let prevSign = 0;
      for (let n = 0; n < rig.chain.count; n += 1) {
        const off =
          (rig.chain.positions[2 * n] - rest[2 * n]) * normX + (rig.chain.positions[2 * n + 1] - rest[2 * n + 1]) * normY;
        const sign = off > 1e-9 ? 1 : off < -1e-9 ? -1 : 0;
        if (sign !== 0 && prevSign !== 0 && sign !== prevSign) changes += 1;
        if (sign !== 0) prevSign = sign;
      }
      total += changes;
      frames += 1;
    }
    return total / frames;
  };
  const ring = [];
  for (let i = 0; i < 48; i += 1) {
    ring.push(500 + 200 * Math.cos((2 * Math.PI * i) / 48), 500 + 200 * Math.sin((2 * Math.PI * i) / 48));
  }
  const snake = signChanges(
    parseDrawing({ version: 1, width: 1000, height: 1000, strokes: [{ id: 1, points: segment(100, 500, 900, 500, 40), lineWidth: 12 }] }),
  );
  const blob = signChanges(parseDrawing({ version: 1, width: 1000, height: 1000, strokes: [{ id: 1, points: ring, lineWidth: 12 }] }));
  assert.ok(snake > blob + 1, `wąż ${snake} vs kleks ${blob}`);
  assert.ok(snake > 1.8 && blob < 1.4, `wartości poza oczekiwanym rzędem: ${snake}, ${blob}`);
});

/** Największe względne odchylenie długości segmentu kręgosłupa od długości spoczynkowej. */
function maxStretch(rig) {
  const { chain } = rig;
  let worst = 0;
  for (let i = 0; i < chain.count - 1; i += 1) {
    const length = Math.hypot(
      chain.positions[2 * i + 2] - chain.positions[2 * i],
      chain.positions[2 * i + 3] - chain.positions[2 * i + 1],
    );
    const rest = Math.hypot(
      chain.restPose[2 * i + 2] - chain.restPose[2 * i],
      chain.restPose[2 * i + 3] - chain.restPose[2 * i + 1],
    );
    worst = Math.max(worst, Math.abs(length - rest) / rest);
  }
  return worst;
}

test('gwałtowne zaburzenie: rozciąg segmentów zostaje w paśmie w każdej klatce (E5-04)', () => {
  const description = describeBody();
  const rig = createRig(description);
  const limit = CREATURE_CONFIG.physics.stretchTolerance + 1e-9;
  // Głowa wystrzelona w bok, ogon szarpnięty o pół ciała — dawniej segmenty rozciągały się o 40–130%.
  rig.chain.velocities[0] = 1e6;
  const tail = (rig.chain.count - 1) * 2;
  rig.chain.positions[tail] += 300;
  rig.chain.positions[tail + 1] += 150;
  for (let frame = 0; frame < 600; frame += 1) {
    // Co dwie sekundy kolejny losowo-deterministyczny kopniak w inny węzeł.
    if (frame % 120 === 60) rig.chain.velocities[2 * ((frame / 60) % rig.chain.count) + 1] = -5e5;
    rig.update(1000 / 60);
    assert.ok(maxStretch(rig) <= limit, `klatka ${frame}: rozciąg ${maxStretch(rig)}`);
  }
  // Po zaburzeniach stworek wraca do okolic rysunku (zostaje tylko falowanie spoczynkowe).
  for (let i = 0; i < 300; i += 1) rig.update(1000 / 60);
  rig.pose();
  const bound = 3 * CREATURE_CONFIG.idle.swayFraction * description.axis.length + 1;
  assert.ok(maxDeviation(rig, description) <= bound, `po zaburzeniach: ${maxDeviation(rig, description)}`);
});

test('limit prędkości jest względny do osi: malutki stworek ma go w swojej skali (E5-04)', () => {
  const description = parseDrawing({
    version: 1,
    width: 1000,
    height: 1000,
    strokes: [{ id: 1, points: [500, 500], lineWidth: 12 }],
  });
  const rig = createRig(description);
  const limit = CREATURE_CONFIG.physics.maxSpeedAxes * description.axis.length;
  for (let i = 0; i < rig.chain.count * 2; i += 1) rig.chain.velocities[i] = i % 2 === 0 ? 1e6 : -1e6;
  rig.update(CREATURE_CONFIG.physics.stepMs);
  for (let i = 0; i < rig.chain.count; i += 1) {
    const speed = Math.hypot(rig.chain.velocities[2 * i], rig.chain.velocities[2 * i + 1]);
    assert.ok(speed <= limit + 1e-6, `węzeł ${i}: prędkość ${speed} ponad limit ${limit}`);
  }
  // Ten sam zabójczy impuls nie rozrywa geometrii malutkiego stworka (dawniej: setki procent).
  for (let frame = 0; frame < 120; frame += 1) {
    rig.update(1000 / 60);
    assert.ok(maxStretch(rig) <= CREATURE_CONFIG.physics.stretchTolerance + 1e-9, `klatka ${frame}`);
  }
});

test('wartość nieskończona zapisana w łańcuchu nie zabiera stworka z ekranu (E5-04)', () => {
  const description = describeBody();
  const rig = createRig(description);
  assert.equal(rig.update(1000 / 60), 0, 'zdrowy stworek: bezpiecznik niczego nie naprawia');
  rig.chain.positions[4] = Number.NaN;
  rig.chain.velocities[7] = Number.POSITIVE_INFINITY;
  assert.ok(rig.update(1000 / 60) > 0, 'update zgłasza naprawione węzły — wołający wpisuje to do dziennika');
  rig.pose();
  for (const stroke of rig.strokes) {
    for (const value of stroke.points) assert.ok(Number.isFinite(value), `punkt ${value}`);
  }
  for (let i = 0; i < 300; i += 1) rig.update(1000 / 60);
  rig.pose();
  const bound = 3 * CREATURE_CONFIG.idle.swayFraction * description.axis.length + 1;
  assert.ok(maxDeviation(rig, description) <= bound, `po powrocie: ${maxDeviation(rig, description)}`);
});

/** Skala grubości ciała w miejscu s: stosunek bieżącego odsunięcia punktu (s, d) od osi do d. */
function widthAt(rig, s) {
  const onAxis = { x: 0, y: 0 };
  const beside = { x: 0, y: 0 };
  rig.locate(s, 0, onAxis);
  rig.locate(s, 100, beside);
  return Math.hypot(beside.x - onAxis.x, beside.y - onAxis.y) / 100;
}

test('squash & stretch: szarpnięty wzdłuż osi ogon chudnie, a potem wraca do grubości z rysunku (E5-05)', () => {
  const description = describeBody();
  const rig = createRig(description, CALM);
  assert.equal(widthAt(rig, 0.95), 1);
  // Ogon wystrzelony od ciała wzdłuż osi: ostatnie segmenty rozciągają się do brzegu pasma.
  const tail = (rig.chain.count - 1) * 2;
  const speed = CREATURE_CONFIG.physics.maxSpeedAxes * description.axis.length;
  rig.chain.velocities[tail] = description.axis.dirX * speed;
  rig.chain.velocities[tail + 1] = description.axis.dirY * speed;
  let thinnest = 1;
  for (let frame = 0; frame < 60; frame += 1) {
    rig.update(1000 / 60);
    thinnest = Math.min(thinnest, widthAt(rig, 0.95));
  }
  assert.ok(thinnest < 0.95, `ogon powinien wyraźnie schudnąć, najmniejsza grubość: ${thinnest}`);
  assert.ok(thinnest >= CREATURE_CONFIG.squashStretch.minScale, `poniżej widełek: ${thinnest}`);
  for (let frame = 0; frame < 600; frame += 1) rig.update(1000 / 60);
  assert.ok(Math.abs(widthAt(rig, 0.95) - 1) < 1e-3, `po 10 s grubość ${widthAt(rig, 0.95)}`);
});

test('w spoczynku grubość nie pompuje: falowanie zmienia ją o ułamek procenta (E5-05)', () => {
  const rig = createRig(describeBody(), SWAY_ONLY);
  let worst = 0;
  for (let frame = 0; frame < 3600; frame += 1) {
    rig.update(1000 / 60);
    for (const s of [0.1, 0.5, 0.9]) worst = Math.max(worst, Math.abs(widthAt(rig, s) - 1));
  }
  assert.ok(worst < 0.01, `grubość odchyla się w spoczynku o ${worst}`);
});

test('oddychanie: tułów miarowo grubieje i wraca do rysunku, a kręgosłup stoi (E5-06)', () => {
  const description = describeBody();
  const rig = createRig(description, BREATH_ONLY);
  const { depth, depthVariation } = CREATURE_CONFIG.breathing;
  let thinnest = Infinity;
  let thickest = 0;
  let exhaled = 0;
  for (let frame = 0; frame < 1800; frame += 1) {
    rig.update(1000 / 60);
    const width = widthAt(rig, 0.4); // okolica najgęstszego tuszu: tułów
    thinnest = Math.min(thinnest, width);
    thickest = Math.max(thickest, width);
    if (frame > 60 && width < 1 + depth * 0.02) exhaled += 1;
  }
  assert.ok(thinnest >= 1 - 1e-12, `oddech tylko dodaje grubości, najmniej: ${thinnest}`);
  assert.ok(thickest > 1 + depth * 0.5, `tułów powinien wyraźnie grubieć, najwięcej: ${thickest}`);
  assert.ok(thickest <= 1 + depth * (1 + depthVariation) + 1e-9, `ponad głębokość oddechu: ${thickest}`);
  assert.ok(exhaled > 0, 'między oddechami tułów wraca do grubości z rysunku');
  // Oddychanie nie dotyka fizyki: bez falowania łańcuch zostaje dokładnie w pozie spoczynkowej.
  assert.deepEqual(Array.from(rig.chain.positions), Array.from(rig.chain.restPose));
});

test('pierwsza poza to dokładnie rysunek, także z oddychaniem i falowaniem (E5-06)', () => {
  const description = describeBody();
  const rig = createRig(description);
  assert.ok(maxDeviation(rig, description) < 1e-9, `odchyłka pierwszej pozy: ${maxDeviation(rig, description)}`);
});

test('podział czasu na klatki nie zmienia pozy: oddychanie liczy krokami symulacji (E5-06)', () => {
  const first = createRig(describeBody());
  const second = createRig(describeBody());
  for (let i = 0; i < 400; i += 1) {
    first.update(4);
    first.update(4);
    first.update(8);
    second.update(16);
  }
  first.pose();
  second.pose();
  for (let s = 0; s < first.strokes.length; s += 1) {
    assert.deepEqual(Array.from(first.strokes[s].points), Array.from(second.strokes[s].points));
  }
});

// --- Ustalenia z testów etapu 5: limit zgięcia zależny od obwodu i wygładzenie pozy między krokami. ---

/** Okrągły, gruby stworek: obrys leży w odległości połowy długości osi od kręgosłupa. */
function describeBlob() {
  const ring = [];
  for (let i = 0; i <= 96; i += 1) {
    ring.push(500 + 200 * Math.cos((2 * Math.PI * i) / 96), 500 + 200 * Math.sin((2 * Math.PI * i) / 96));
  }
  return parseDrawing({ version: 1, width: 1000, height: 1000, strokes: [{ id: 1, points: ring, lineWidth: 12 }] });
}

/** Chudy stworek: jedna kreska wzdłuż osi. */
function describeSnake() {
  return parseDrawing({
    version: 1,
    width: 1000,
    height: 1000,
    strokes: [{ id: 1, points: segment(100, 500, 900, 500, 60), lineWidth: 12 }],
  });
}

/** Największy kąt (radiany) między sąsiednimi segmentami kręgosłupa. */
function maxBend(rig) {
  const p = rig.chain.positions;
  let worst = 0;
  for (let i = 1; i < rig.chain.count - 1; i += 1) {
    const ax = p[2 * i] - p[2 * i - 2];
    const ay = p[2 * i + 1] - p[2 * i - 1];
    const bx = p[2 * i + 2] - p[2 * i];
    const by = p[2 * i + 3] - p[2 * i + 1];
    worst = Math.max(worst, Math.abs(Math.atan2(ax * by - ay * bx, ax * bx + ay * by)));
  }
  return worst;
}

/**
 * Seria kopnięć z pełną dozwoloną prędkością w losowe węzły i strony (ziarno stałe): co 0,3 s
 * przez 20 s. Po każdej klatce woła `afterFrame`.
 */
function barrage(rig, description, afterFrame) {
  let seed = 7;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const speed = CREATURE_CONFIG.physics.maxSpeedAxes * description.axis.length;
  for (let frame = 0; frame < 1200; frame += 1) {
    if (frame % 18 === 0) {
      const node = Math.floor(random() * rig.chain.count);
      const angle = random() * 2 * Math.PI;
      rig.chain.velocities[2 * node] = Math.cos(angle) * speed;
      rig.chain.velocities[2 * node + 1] = Math.sin(angle) * speed;
    }
    rig.update(1000 / 60);
    afterFrame();
  }
}

test('gruby stworek zgina się mniej niż chudy: limit zgięcia zależy od obwodu', () => {
  const blobDescription = describeBlob();
  const blob = createRig(blobDescription);
  let blobBend = 0;
  barrage(blob, blobDescription, () => {
    blobBend = Math.max(blobBend, maxBend(blob));
  });
  const snakeDescription = describeSnake();
  const snake = createRig(snakeDescription);
  let snakeBend = 0;
  barrage(snake, snakeDescription, () => {
    snakeBend = Math.max(snakeBend, maxBend(snake));
  });
  const degrees = (radians) => (radians * 180) / Math.PI;
  assert.ok(degrees(blobBend) < 25, `kleks zgina się o ${degrees(blobBend)}° na węzeł`);
  assert.ok(degrees(snakeBend) > 45, `wąż ma zostać giętki, a zgina się tylko o ${degrees(snakeBend)}°`);
  assert.ok(degrees(snakeBend) <= CREATURE_CONFIG.physics.maxBendDegrees + 1e-6, `wąż ponad limit: ${degrees(snakeBend)}°`);
});

test('obrys grubego stworka nie rozrywa się przy serii kopnięć: tusz rozciąga się najwyżej kilkukrotnie', () => {
  const description = describeBlob();
  const rig = createRig(description);
  const source = description.strokes[0].points;
  let worst = 0;
  let stretched = 0;
  let samples = 0;
  barrage(rig, description, () => {
    rig.pose();
    const now = rig.strokes[0].points;
    for (let i = 2; i < now.length; i += 2) {
      const drawn = Math.hypot(source[i] - source[i - 2], source[i + 1] - source[i - 1]);
      const ratio = Math.hypot(now[i] - now[i - 2], now[i + 1] - now[i - 1]) / drawn;
      worst = Math.max(worst, ratio);
      samples += 1;
      if (ratio > 3) stretched += 1;
    }
  });
  // Bez limitu od obwodu obrys rozciągał się tu chwilami ponad piętnastokrotnie (testy etapu 5).
  assert.ok(worst < 6, `największe rozciągnięcie odcinka obrysu: ×${worst}`);
  assert.ok(stretched / samples < 0.02, `odcinków rozciągniętych ponad trzykrotnie: ${(100 * stretched) / samples}%`);
});

test('poza przesuwa się równo z czasem mimo stałego kroku fizyki — bez schodków co klatkę', () => {
  // Miara schodkowania: średnia zmiana przesunięcia końca ogona między kolejnymi klatkami.
  // Zwraca ją osobno dla surowego stanu fizyki i dla pozy (rig.locate).
  const unevenness = (frameMs, frames) => {
    const rig = createRig(describeBody(), SWAY_ONLY);
    const tail = (rig.chain.count - 1) * 2;
    const drawn = { x: 0, y: 0 };
    let rawPrev = 0;
    let rawStep = 0;
    let rawSum = 0;
    let drawnPrev = 0;
    let drawnStep = 0;
    let drawnSum = 0;
    for (let frame = 0; frame < frames; frame += 1) {
      rig.update(frameMs);
      rig.locate(1, 0, drawn);
      const raw = rig.chain.positions[tail];
      if (frame > 1) {
        rawSum += Math.abs(raw - rawPrev - rawStep);
        drawnSum += Math.abs(drawn.x - drawnPrev - drawnStep);
      }
      rawStep = raw - rawPrev;
      drawnStep = drawn.x - drawnPrev;
      rawPrev = raw;
      drawnPrev = drawn.x;
    }
    return { raw: rawSum / (frames - 2), drawn: drawnSum / (frames - 2) };
  };
  // Wzorzec bez schodków: klatka równa dokładnie dwóm krokom fizyki. Zmiana przesunięcia rośnie
  // z kwadratem długości klatki, stąd przeliczenie na klatkę 60 Hz.
  const stepMs = CREATURE_CONFIG.physics.stepMs;
  const smooth = unevenness(2 * stepMs, 1250).raw * (1000 / 60 / (2 * stepMs)) ** 2;
  // 60 Hz: klatki dostają na przemian 2 albo 3 kroki — surowa fizyka skacze, poza nie.
  const at60 = unevenness(1000 / 60, 1200);
  assert.ok(at60.raw > smooth * 1.8, `surowa fizyka powinna schodkować: ${at60.raw} wobec wzorca ${smooth}`);
  assert.ok(at60.drawn < smooth * 1.15, `poza przy 60 Hz: ${at60.drawn} wobec wzorca ${smooth}`);
  // 144 Hz: klatki dostają 0 albo 1 krok — poza jest wielokrotnie równiejsza od surowej fizyki.
  const at144 = unevenness(1000 / 144, 2880);
  assert.ok(at144.drawn < at144.raw / 5, `poza przy 144 Hz: ${at144.drawn} wobec surowej fizyki ${at144.raw}`);
});

test('klatka krótsza niż krok fizyki (ekran 200 Hz): poza i tak rusza się w każdej klatce', () => {
  const description = describeBody();
  const rig = createRig(description, SWAY_ONLY);
  for (let i = 0; i < 120; i += 1) rig.update(1000 / 60); // rozbieg falowania
  const drawn = { x: 0, y: 0 };
  rig.locate(1, 0, drawn);
  let previous = drawn.x;
  let frozen = 0;
  for (let frame = 0; frame < 200; frame += 1) {
    rig.update(5); // 5 ms < krok 8 ms: co druga–trzecia klatka nie dostaje żadnego kroku fizyki
    rig.locate(1, 0, drawn);
    if (drawn.x === previous) frozen += 1;
    previous = drawn.x;
  }
  assert.equal(frozen, 0, `klatek ze stojącą pozą: ${frozen}`);
});

test('zapis wprost do łańcucha widać w pozie od razu — także w trakcie animacji', () => {
  const description = parseDrawing({
    version: 1,
    width: 1000,
    height: 1000,
    strokes: [{ id: 1, points: segment(500, 200, 500, 800, 13), lineWidth: 12 }],
  });
  const rig = createRig(description, CALM);
  for (let i = 0; i < 30; i += 1) rig.update(1000 / 60);
  const tail = (rig.chain.count - 1) * 2;
  rig.chain.positions[tail] += 100; // np. zachowanie przestawia węzeł ogona
  rig.pose();
  const body = rig.strokes[0].points;
  assert.ok(Math.abs(body[body.length - 2] - 600) < 1e-9, `koniec kreski za węzłem: x = ${body[body.length - 2]}`);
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
