// Testy parsera rysunku (E4-02): oś ciała, przypisanie kresek, kandydaci na oczy.
// Rysunki budowane wprost jako migawki K-1 — parser nie może zakładać niczego o liczbie,
// kolejności ani ciągłości kresek (gumka tnie, cofnięcie starcia zmienia kolejność).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeWithSkeleton, parseDrawing, skeletonOf } from '../../src/creature/creature-parser.js';
import { CREATURE_CONFIG } from '../../src/creature/creature-config.js';

/** Migawka K-1 z podanych kresek (identyfikatory nadawane po kolei, gdy brak). */
function snapshotOf(...strokes) {
  return {
    version: 1,
    width: 1000,
    height: 1000,
    strokes: strokes.map((stroke, i) => ({ id: stroke.id ?? i + 1, lineWidth: 12, ...stroke })),
  };
}

/** Płaska lista punktów odcinka od (x0,y0) do (x1,y1) z n punktami. */
function segment(x0, y0, x1, y1, n = 9) {
  const points = [];
  for (let i = 0; i < n; i += 1) {
    const f = i / (n - 1);
    points.push(x0 + (x1 - x0) * f, y0 + (y1 - y0) * f);
  }
  return points;
}

/** Okrąg z punktów — rysunek „okrągły”, bez wyraźnego kierunku. */
function circle(cx, cy, r, n = 36) {
  const points = [];
  for (let i = 0; i < n; i += 1) {
    const a = (2 * Math.PI * i) / n;
    points.push(cx + r * Math.cos(a), cy + r * Math.sin(a));
  }
  return points;
}

function assertClose(actual, expected, eps, what) {
  assert.ok(Math.abs(actual - expected) <= eps, `${what}: ${actual}, oczekiwano ${expected} ±${eps}`);
}

/** Odtwarza punkt z przypięcia (s, d) — dokładnie tak policzy go rig (D-13). */
function rebuild(axis, s, d) {
  return {
    x: axis.headX + axis.dirX * s * axis.length + axis.normX * d,
    y: axis.headY + axis.dirY * s * axis.length + axis.normY * d,
  };
}

test('pionowy rysunek: oś wzdłuż ciała, głowa u góry, kręgosłup równo od głowy do ogona', () => {
  const body = parseDrawing(snapshotOf({ points: segment(500, 200, 500, 800, 25) }));
  assertClose(body.axis.headX, 500, 1e-6, 'głowa x');
  assertClose(body.axis.headY, 200, 1e-6, 'głowa y');
  assertClose(body.axis.tailY, 800, 1e-6, 'ogon y');
  assertClose(body.axis.length, 600, 1e-6, 'długość osi');
  const nodes = CREATURE_CONFIG.parser.spinePoints;
  assert.equal(body.spine.length, nodes * 2);
  for (let i = 0; i < nodes; i += 1) {
    assertClose(body.spine[2 * i], 500, 1e-6, `węzeł ${i} x`);
    assertClose(body.spine[2 * i + 1], 200 + (600 * i) / (nodes - 1), 1e-6, `węzeł ${i} y`);
  }
});

test('kolejność kresek nie zmienia osi ani przypięć — cofnięcie starcia zmienia kolejność', () => {
  const a = { id: 7, points: segment(480, 150, 520, 500, 13) };
  const b = { id: 8, points: segment(520, 500, 490, 850, 13) };
  const c = { id: 9, points: [500, 300], lineWidth: 8 };
  const first = parseDrawing(snapshotOf(a, b, c));
  const second = parseDrawing(snapshotOf(c, b, a));
  for (const key of ['headX', 'headY', 'tailX', 'tailY', 'length']) {
    assertClose(second.axis[key], first.axis[key], 1e-6, `oś ${key}`);
  }
  for (const stroke of first.strokes) {
    const other = second.strokes.find((s) => s.id === stroke.id);
    assert.ok(other, `kreska ${stroke.id} po przetasowaniu`);
    for (let p = 0; p < stroke.pins.length; p += 1) {
      assertClose(other.pins[p], stroke.pins[p], 1e-6, `pin ${p} kreski ${stroke.id}`);
    }
  }
});

test('rysunek okrągły nie ma wiarygodnego kierunku — oś staje pionowo', () => {
  const blob = parseDrawing(snapshotOf({ points: circle(500, 500, 250) }));
  assert.ok(blob.axis.elongation < CREATURE_CONFIG.parser.minElongation, `wydłużoność ${blob.axis.elongation}`);
  assertClose(Math.abs(blob.axis.dirY), 1, 1e-9, 'kierunek pionowy');
  assertClose(blob.axis.headY, 250, 1e-6, 'głowa na górze okręgu');
  assertClose(blob.axis.length, 500, 1e-6, 'oś przez całą wysokość');
});

test('rysunek wydłużony ukośnie: oś po przekątnej, głowa na górnym końcu', () => {
  const diagonal = parseDrawing(snapshotOf({ points: segment(100, 100, 600, 600, 21) }));
  assert.ok(diagonal.axis.elongation > 100, `wydłużoność ${diagonal.axis.elongation}`);
  assertClose(diagonal.axis.headX, 100, 1e-6, 'głowa x');
  assertClose(diagonal.axis.headY, 100, 1e-6, 'głowa y');
  assertClose(diagonal.axis.length, Math.hypot(500, 500), 1e-6, 'długość osi');
});

test('poziomy rysunek bez oczu: głowa z lewej; oko po prawej przenosi głowę w prawo', () => {
  const body = { points: segment(200, 500, 800, 500, 25) };
  const plain = parseDrawing(snapshotOf(body));
  assertClose(plain.axis.headX, 200, 1e-6, 'głowa bez oczu');
  const withEye = parseDrawing(snapshotOf(body, { points: [750, 470], lineWidth: 8 }));
  assert.equal(withEye.eyes.length, 1);
  assert.ok(withEye.axis.headX > 700, `głowa przy oku: x = ${withEye.axis.headX}`);
});

test('przypięcia odtwarzają każdy punkt rysunku co do ułamka jednostki', () => {
  const described = parseDrawing(
    snapshotOf(
      { points: segment(300, 220, 650, 740, 17) },
      { points: circle(480, 400, 140, 24) },
      { points: [700, 300], lineWidth: 9.5 },
      { points: segment(260, 700, 340, 660, 5) },
    ),
  );
  for (const stroke of described.strokes) {
    assert.equal(stroke.pins.length, stroke.points.length);
    for (let p = 0; p < stroke.points.length; p += 2) {
      const s = stroke.pins[p];
      assert.ok(s >= 0 && s <= 1, `s poza [0, 1]: ${s}`);
      const point = rebuild(described.axis, s, stroke.pins[p + 1]);
      assertClose(point.x, stroke.points[p], 1e-6, 'odtworzony x');
      assertClose(point.y, stroke.points[p + 1], 1e-6, 'odtworzony y');
    }
  }
});

test('kropka: oś o minimalnej długości, przypięcie w środku; sama kropka nie jest własnym okiem', () => {
  const dot = parseDrawing(snapshotOf({ points: [500, 500], lineWidth: 12 }));
  const minLength = CREATURE_CONFIG.parser.minSpineLength;
  assertClose(dot.axis.length, minLength, 1e-9, 'minimalna oś');
  assertClose(dot.axis.headY, 500 - minLength / 2, 1e-9, 'oś wyśrodkowana na kropce');
  assertClose(dot.strokes[0].pins[0], 0.5, 1e-9, 's kropki');
  assertClose(dot.strokes[0].pins[1], 0, 1e-9, 'd kropki');
  assert.equal(dot.eyes.length, 0);
});

test('oczy z rysunku: kropki przy dużym ciele tak, samo ciało nie, rola „eye” wymusza', () => {
  const body = { id: 1, points: circle(500, 550, 300, 40) };
  const left = { id: 2, points: [430, 420], lineWidth: 10 };
  const right = { id: 3, points: [570, 420], lineWidth: 10 };
  const plain = parseDrawing(snapshotOf(body, left, right));
  assert.deepEqual(plain.eyes.map((eye) => plain.strokes[eye.strokeIndex].id), [2, 3]);
  assert.deepEqual(plain.eyes.map((eye) => eye.marked), [false, false]);
  assertClose(plain.eyes[0].x, 430, 1e-9, 'środek oka');
  assertClose(plain.eyes[0].radius, 5, 1e-9, 'promień oka');
  const marked = parseDrawing(snapshotOf(body, { id: 4, points: segment(300, 300, 700, 300, 9), role: 'eye' }));
  assert.deepEqual(marked.eyes.map((eye) => marked.strokes[eye.strokeIndex].id), [4]);
  assert.equal(marked.eyes[0].marked, true);
});

test('kawałki po gumce (krótkie kreski i kropki) dostają skończone przypięcia', () => {
  const pieces = parseDrawing(
    snapshotOf(
      { id: 90, points: segment(400, 300, 420, 360, 3) },
      { id: 91, points: [450, 410] },
      { id: 92, points: segment(470, 450, 520, 560, 4) },
      { id: 93, points: [530, 600, 540, 620] },
    ),
  );
  assert.equal(pieces.strokes.length, 4);
  for (const stroke of pieces.strokes) {
    for (const value of stroke.pins) assert.ok(Number.isFinite(value), `pin ${value} kreski ${stroke.id}`);
  }
  for (const value of pieces.spine) assert.ok(Number.isFinite(value), `węzeł kręgosłupa ${value}`);
  assert.ok(pieces.axis.length >= CREATURE_CONFIG.parser.minSpineLength, 'oś nie krótsza niż minimum');
});

test('migawka z sieci z samymi kreskami zerowej długości (powtórzone punkty) nie daje NaN', () => {
  // Model odrzuca powtórzone punkty przy rysowaniu, ale walidacja wczytywanej migawki ich nie
  // wyklucza — spreparowany klient mógłby tak wyzerować wagi tuszu (ustalenie audytu E4).
  const degenerate = parseDrawing({
    version: 1,
    width: 1000,
    height: 1000,
    strokes: [
      { id: 1, points: [100, 100, 100, 100], lineWidth: 12 },
      { id: 2, points: [300, 400, 300, 400, 300, 400], lineWidth: 9.5 },
    ],
  });
  for (const value of degenerate.spine) assert.ok(Number.isFinite(value), `węzeł ${value}`);
  for (const stroke of degenerate.strokes) {
    for (const value of stroke.pins) assert.ok(Number.isFinite(value), `pin ${value}`);
  }
  assert.ok(degenerate.axis.length >= CREATURE_CONFIG.parser.minSpineLength, 'oś ma długość');
});

test('ramka tuszu obejmuje grubość kresek', () => {
  const inked = parseDrawing(snapshotOf({ points: segment(300, 400, 700, 400, 5), lineWidth: 20 }));
  assertClose(inked.bounds.minX, 290, 1e-9, 'lewy brzeg');
  assertClose(inked.bounds.maxX, 710, 1e-9, 'prawy brzeg');
  assertClose(inked.bounds.minY, 390, 1e-9, 'górny brzeg');
  assertClose(inked.bounds.maxY, 410, 1e-9, 'dolny brzeg');
});

test('masy kręgosłupa idą za tuszem: gęsta głowa cięższa niż cienki ogon (E5-03)', () => {
  // Dwa gęste koła u góry i jedna cienka kreska w dół: oś pionowa, głowa u góry.
  const body = parseDrawing(
    snapshotOf(
      { points: circle(500, 250, 120, 60) },
      { points: circle(500, 250, 90, 48) },
      { points: segment(500, 370, 500, 900, 12) },
    ),
  );
  const masses = body.spineMasses;
  assert.equal(masses.length, CREATURE_CONFIG.parser.spinePoints);
  const { massMin, massMax } = CREATURE_CONFIG.spine;
  let sum = 0;
  for (const mass of masses) {
    assert.ok(Number.isFinite(mass) && mass >= massMin && mass <= massMax, `masa ${mass} poza widełkami`);
    sum += mass;
  }
  assert.ok(sum > 0, 'masy nie mogą być zerowe');
  assert.ok(masses[1] > 2 * masses[5], `węzeł przy głowie ${masses[1]} powinien być wyraźnie cięższy niż przy ogonie ${masses[5]}`);
});

test('masy kręgosłupa: kropka i kreski zerowej długości nie dają NaN ani zera (E5-03)', () => {
  const { massMin, massMax } = CREATURE_CONFIG.spine;
  for (const description of [
    parseDrawing(snapshotOf({ points: [500, 500] })),
    parseDrawing(snapshotOf({ points: [400, 400, 400, 400, 400, 400] }, { points: [600, 600, 600, 600] })),
  ]) {
    for (const mass of description.spineMasses) {
      assert.ok(Number.isFinite(mass) && mass >= massMin && mass <= massMax, `masa ${mass} poza widełkami`);
    }
  }
});

// --- Wybór oczu i głowy (E5-07): oczy przed głową, widok z boku, pył po gumce, zalew drobiazgów. ---

/** Elipsa z punktów — tułów widziany z boku. */
function ellipse(cx, cy, rx, ry, n = 60) {
  const points = [];
  for (let i = 0; i < n; i += 1) {
    const a = (2 * Math.PI * i) / n;
    points.push(cx + rx * Math.cos(a), cy + ry * Math.sin(a));
  }
  return points;
}

test('widok z boku: dwie kropki nad poziomą osią to oczy, głowa jest przy nich, a przypięcie zgadza się z osią', () => {
  const body = { points: segment(200, 500, 800, 500, 25) };
  const side = parseDrawing(snapshotOf(body, { points: [700, 440], lineWidth: 10 }, { points: [750, 445], lineWidth: 10 }));
  assert.deepEqual(side.eyes.map((eye) => eye.strokeIndex), [1, 2]);
  assert.ok(side.axis.headX > 700, `głowa przy oczach: x = ${side.axis.headX}`);
  for (const eye of side.eyes) {
    const point = rebuild(side.axis, eye.s, eye.d);
    assertClose(point.x, eye.x, 1e-6, 'oko odtworzone z przypięcia: x');
    assertClose(point.y, eye.y, 1e-6, 'oko odtworzone z przypięcia: y');
  }
});

test('pozioma oś: dwie kreseczki nad osią (kawałki po gumce) nie są oczami, głowa zostaje z lewej', () => {
  const body = { points: segment(200, 500, 800, 500, 25) };
  const dusty = parseDrawing(
    snapshotOf(body, { points: segment(690, 400, 715, 406, 3) }, { points: segment(740, 402, 765, 408, 3) }),
  );
  assert.equal(dusty.eyes.length, 0);
  assert.ok(dusty.axis.headX < 300, `głowa domyślnie z lewej: x = ${dusty.axis.headX}`);
});

test('samotna kreseczka nie jest okiem — w odróżnieniu od samotnej kropki', () => {
  const body = { points: segment(200, 500, 800, 500, 25) };
  const dash = parseDrawing(snapshotOf(body, { points: segment(700, 440, 730, 446, 3) }));
  assert.equal(dash.eyes.length, 0);
  assert.ok(dash.axis.headX < 300, `kreseczka nie przenosi głowy: x = ${dash.axis.headX}`);
});

test('pionowa oś: dwie kropki z boku ciała to pył, ale wewnątrz narysowanej głowy — oczy', () => {
  const body = { points: segment(500, 200, 500, 800, 25) };
  const left = { points: [380, 290], lineWidth: 10 };
  const right = { points: [420, 290], lineWidth: 10 };
  const loose = parseDrawing(snapshotOf(body, left, right));
  assert.equal(loose.eyes.length, 0, 'bez głowy wokół to dwie plamki z jednej strony osi');
  const head = { points: circle(400, 300, 90, 40) };
  const framed = parseDrawing(snapshotOf(body, head, left, right));
  assert.deepEqual(framed.eyes.map((eye) => eye.strokeIndex), [2, 3]);
});

test('pył przy ogonie nie przeciąga głowy: oczy w głowie wygrywają z plamkami obok tuszu', () => {
  const creature = parseDrawing(
    snapshotOf(
      { points: ellipse(550, 480, 250, 140) }, // tułów
      { points: circle(250, 400, 90, 40) }, // głowa z lewej
      { points: [230, 380], lineWidth: 12 },
      { points: [275, 378], lineWidth: 12 },
      { points: [860, 330], lineWidth: 6 }, // dwie plamki po gumce nad ogonem
      { points: [885, 335], lineWidth: 6 },
    ),
  );
  assert.deepEqual(creature.eyes.map((eye) => eye.strokeIndex), [2, 3]);
  assert.ok(creature.axis.headX < 300, `głowa przy oczach, nie przy pyle: x = ${creature.axis.headX}`);
});

test('zalew drobiazgów: rysunek z samych krótkich kresek nie ma oczu z rysunku', () => {
  const pieces = [];
  for (let i = 0; i < 30; i += 1) {
    const x = 200 + ((i * 97) % 600);
    const y = 200 + ((i * 61) % 600);
    pieces.push({ points: segment(x, y, x + 24, y + 18, 3) });
  }
  const scribble = parseDrawing(snapshotOf(...pieces));
  assert.equal(scribble.eyes.length, 0);
});

test('stworek pionowy: para w dolnej części ciała to nie oczy, a głowa zostaje u góry', () => {
  const body = { points: segment(500, 200, 500, 800, 25) };
  const low = parseDrawing(snapshotOf(body, { points: [470, 720], lineWidth: 10 }, { points: [530, 720], lineWidth: 10 }));
  assert.equal(low.eyes.length, 0);
  assertClose(low.axis.headY, 200, 1e-6, 'głowa u góry');
});

// --- Ustalenia audytu etapu 5: oko z częściami, mała głowa, cętki. ---

test('oko jako kółko ze źrenicą: okiem jest kółko, a kropka w środku jego źrenicą — w obu kolejnościach rysowania', () => {
  const body = { points: ellipse(500, 650, 260, 330, 120) };
  const ringLeft = { points: circle(410, 480, 30, 24) };
  const ringRight = { points: circle(590, 480, 30, 24) };
  const dotLeft = { points: [410, 480] };
  const dotRight = { points: [590, 480] };
  // Najpierw kółka, potem źrenice.
  const ringsFirst = parseDrawing(snapshotOf(body, ringLeft, ringRight, dotLeft, dotRight));
  assert.deepEqual(ringsFirst.eyes.map((eye) => eye.strokeIndex), [1, 2]);
  assert.deepEqual(ringsFirst.eyes.map((eye) => eye.pupils), [[3], [4]]);
  // Najpierw kropki, potem kółka wokół nich: okiem i tak zostaje kółko.
  const dotsFirst = parseDrawing(snapshotOf(body, dotLeft, dotRight, ringLeft, ringRight));
  assert.deepEqual(dotsFirst.eyes.map((eye) => eye.strokeIndex), [3, 4]);
  assert.deepEqual(dotsFirst.eyes.map((eye) => eye.pupils), [[1], [2]]);
  for (const eye of [...ringsFirst.eyes, ...dotsFirst.eyes]) {
    assertClose(eye.inner, 24, 1e-6, 'wnętrze oka: promień kółka minus pół kreski');
    assertClose(eye.pupilRadius, 6, 1e-9, 'promień źrenicy-kropki');
  }
});

test('oko bez części ma pustą listę źrenic', () => {
  const plain = parseDrawing(snapshotOf({ points: circle(500, 550, 300, 40) }, { points: [430, 420] }, { points: [570, 420] }));
  assert.deepEqual(plain.eyes.map((eye) => eye.pupils), [[], []]);
});

test('mała głowa wokół obu oczu nie jest okiem i nie odbiera rysunkowi oczu', () => {
  // Patyczak z małą głową: kółko głowy jest „małym śladem”, ale leżą w nim dwa oczy.
  const figure = parseDrawing(
    snapshotOf(
      { points: segment(500, 250, 500, 1000, 30) },
      { points: circle(500, 200, 50, 30) },
      { points: [480, 190] },
      { points: [520, 190] },
    ),
  );
  assert.deepEqual(figure.eyes.map((eye) => eye.strokeIndex), [2, 3]);
  assert.deepEqual(figure.eyes.map((eye) => eye.pupils), [[], []]);
});

test('tułów i dwadzieścia cętek: za dużo drobiazgów, oczu z rysunku nie zgadujemy', () => {
  const dots = [];
  for (let i = 0; i < 20; i += 1) dots.push({ points: [360 + ((i * 53) % 280), 420 + ((i * 97) % 420)] });
  const spotted = parseDrawing(snapshotOf({ points: ellipse(500, 650, 220, 300, 120) }, ...dots));
  assert.equal(spotted.eyes.length, 0);
  // Kilka cętek obok pary oczu nie przeszkadza: limit dotyczy dziesiątek drobiazgów.
  const few = parseDrawing(
    snapshotOf({ points: ellipse(500, 650, 220, 300, 120) }, { points: [450, 480] }, { points: [550, 480] }, ...dots.slice(0, 5)),
  );
  assert.equal(few.eyes.length, 2);
});

test('duże kółka-oczy na chudym stworku to nie zalew drobiazgów, a kilka samych kreseczek — tak', () => {
  // Robak z wielkimi oczami: kółka niosą ponad jedną trzecią tuszu, a mimo to są oczami.
  const worm = parseDrawing(
    snapshotOf({ points: segment(500, 200, 500, 800, 25) }, { points: circle(440, 300, 30, 24) }, { points: circle(560, 300, 30, 24) }),
  );
  assert.deepEqual(worm.eyes.map((eye) => eye.strokeIndex), [1, 2]);
  // Rysunek z sześciu krótkich kresek, bez ciała: nie ma z czego zgadywać oczu.
  const pieces = [];
  for (let i = 0; i < 6; i += 1) pieces.push({ points: segment(300 + i * 70, 300 + (i % 2) * 40, 330 + i * 70, 320 + (i % 2) * 40, 3) });
  assert.equal(parseDrawing(snapshotOf(...pieces)).eyes.length, 0);
});

test('duże oczy ze źrenicami: kółka za duże na „mały ślad” i tak są oczami, gdy każda kropka ma własne', () => {
  // Robak z wielkimi oczami: kółka mają ponad 18% przekątnej rysunku, więc same kandydatami nie są.
  const worm = parseDrawing(
    snapshotOf(
      { points: segment(500, 330, 500, 900, 25) },
      { points: [...circle(400, 220, 75, 36), 475, 220] }, // domknięte kółko
      { points: [...circle(600, 220, 75, 36), 675, 220] },
      { points: [400, 220] },
      { points: [600, 220] },
    ),
  );
  assert.deepEqual(worm.eyes.map((eye) => eye.strokeIndex), [1, 2]);
  assert.deepEqual(worm.eyes.map((eye) => eye.pupils), [[3], [4]]);
  assertClose(worm.eyes[0].inner, 69, 1e-6, 'wnętrze dużego oka');
});

test('jedno oko w małej głowie: okiem jest kropka, nie kółko głowy, i to ono wskazuje głowę', () => {
  // Ptak z boku: tułów w poziomie, mała głowa-kółko z prawej, w niej jedno oko.
  const bird = parseDrawing(
    snapshotOf({ points: segment(200, 500, 760, 500, 25) }, { points: [...circle(800, 470, 45, 30), 845, 470] }, { points: [810, 460] }),
  );
  assert.deepEqual(bird.eyes.map((eye) => eye.strokeIndex), [2]);
  assert.deepEqual(bird.eyes[0].pupils, []);
  assert.ok(bird.axis.headX > 700, `głowa przy oku: x = ${bird.axis.headX}`);
});

// --- Szkielet dla lustra u gościa (E6-06, D-02): host wysyła oś i oczy ze swojej analizy rysunku, a gość
// przypina do nich tę samą migawkę — bez własnej analizy, więc obie strony deformują ten sam rysunek. ---

/** Rysunki o różnych osiach i oczach: pionowy z oczami ze źrenicami, poziomy z jednym okiem, ukośny bez oczu. */
function skeletonDrawings() {
  return {
    'pionowy, oczy ze źrenicami': snapshotOf(
      { points: ellipse(500, 650, 260, 330, 120) },
      { points: circle(410, 480, 30, 24) },
      { points: circle(590, 480, 30, 24) },
      { points: [410, 480] },
      { points: [590, 480] },
    ),
    'poziomy, jedno oko': snapshotOf(
      { points: segment(200, 500, 760, 500, 25) },
      { points: [...circle(800, 470, 45, 30), 845, 470] },
      { points: [810, 460] },
    ),
    'ukośny bez oczu': snapshotOf({ points: segment(150, 820, 830, 240, 30) }, { points: segment(300, 600, 420, 760, 7) }),
  };
}

test('szkielet (E6-06): kopia węzłów osi i wybranych oczu, bez strat w JSON (K-2)', () => {
  for (const [name, snapshot] of Object.entries(skeletonDrawings())) {
    const description = parseDrawing(snapshot);
    const skeleton = skeletonOf(description);
    assert.deepEqual(JSON.parse(JSON.stringify(skeleton)), skeleton, `${name}: JSON`);
    assert.deepEqual(skeleton.spine, description.spine, `${name}: węzły spoczynkowe osi`);
    assert.notEqual(skeleton.spine, description.spine, `${name}: kopia, nie tablica parsera`);
    assert.deepEqual(
      skeleton.eyes,
      description.eyes.map(({ strokeIndex, s, d, radius, pupils, inner, pupilRadius }) => ({ strokeIndex, s, d, radius, pupils, inner, pupilRadius })),
      `${name}: oczy z rysunku (bez położenia na kartce — lustro liczy je z pozy)`,
    );
  }
});

test('opis ze szkieletu (E6-06): ta sama oś, przypięcia kresek i oczy co z parsera — lustro deformuje to samo', () => {
  for (const [name, snapshot] of Object.entries(skeletonDrawings())) {
    const description = parseDrawing(snapshot);
    // Szkielet przez JSON, jak przez sieć (K-2).
    const mirrored = describeWithSkeleton(snapshot, JSON.parse(JSON.stringify(skeletonOf(description))));
    for (const key of ['headX', 'headY', 'tailX', 'tailY', 'length', 'dirX', 'dirY', 'normX', 'normY']) {
      assertClose(mirrored.axis[key], description.axis[key], 1e-9, `${name}: oś ${key}`);
    }
    assert.deepEqual(mirrored.spine, description.spine, `${name}: kręgosłup`);
    assert.equal(mirrored.strokes.length, description.strokes.length);
    let worst = 0;
    mirrored.strokes.forEach((stroke, i) => {
      const original = description.strokes[i];
      assert.equal(stroke.id, original.id);
      assert.equal(stroke.lineWidth, original.lineWidth);
      assert.equal(stroke.points, original.points, 'punkty migawki, bez kopii');
      for (let p = 0; p < stroke.pins.length; p += 1) worst = Math.max(worst, Math.abs(stroke.pins[p] - original.pins[p]));
    });
    assert.ok(worst < 1e-9, `${name}: przypięcia różne o ${worst}`);
    assert.deepEqual(
      mirrored.eyes,
      description.eyes.map(({ strokeIndex, s, d, radius, pupils, inner, pupilRadius }) => ({ strokeIndex, s, d, radius, pupils, inner, pupilRadius })),
      `${name}: oczy`,
    );
  }
});

test('opis ze szkieletu: szkielet z sieci niespójny z migawką to TypeError — lustro nie powstaje', () => {
  const snapshot = skeletonDrawings()['pionowy, oczy ze źrenicami'];
  const good = skeletonOf(parseDrawing(snapshot));
  const eye = good.eyes[0];
  const broken = {
    'brak szkieletu': undefined,
    'kręgosłup z jednym węzłem': { ...good, spine: good.spine.slice(0, 2) },
    'kręgosłup z nieparzystą liczbą współrzędnych': { ...good, spine: good.spine.slice(0, -1) },
    'kręgosłup z NaN': { ...good, spine: good.spine.map((value, i) => (i === 3 ? NaN : value)) },
    'kręgosłup jako tekst': { ...good, spine: good.spine.map(String) },
    'oś bez długości': { ...good, spine: good.spine.map((value, i) => good.spine[i % 2]) },
    'oczy nie są listą': { ...good, eyes: null },
    'oko spoza kresek': { ...good, eyes: [{ ...eye, strokeIndex: snapshot.strokes.length }] },
    'oko dorysowane w szkielecie': { ...good, eyes: [{ ...eye, strokeIndex: -1 }] },
    'położenie wzdłuż osi poza 0…1': { ...good, eyes: [{ ...eye, s: 1.5 }] },
    'odsunięcie nieskończone': { ...good, eyes: [{ ...eye, d: Infinity }] },
    'promień zerowy': { ...good, eyes: [{ ...eye, radius: 0 }] },
    'źrenica spoza kresek': { ...good, eyes: [{ ...eye, pupils: [99] }] },
    'źrenice nie są listą': { ...good, eyes: [{ ...eye, pupils: 3 }] },
    'ujemne wnętrze oka': { ...good, eyes: [{ ...eye, inner: -1 }] },
    'promień źrenicy NaN': { ...good, eyes: [{ ...eye, pupilRadius: NaN }] },
  };
  for (const [name, skeleton] of Object.entries(broken)) {
    assert.throws(() => describeWithSkeleton(snapshot, skeleton), TypeError, name);
  }
  // Szkielet bez oczu (rysunek ich nie miał — lustro je dorysuje) jest poprawny.
  assert.equal(describeWithSkeleton(snapshot, { ...good, eyes: [] }).eyes.length, 0);
});
