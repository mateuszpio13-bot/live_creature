// Testy ruchu stworka na realistycznych rysunkach — lista „Testy etapu” z etapu 5 planu jako jawne
// sprawdzenia: oczy i głowa, ruchy łagodne i gwałtowne, długie kończyny, rysunki rzadkie i gęste,
// dużo niezależnych kresek, brak eksplozji energii, brak drgań w spoczynku, kształt zachowany przy
// skręcaniu. Pełny potok parser → rig w Node, bez przeglądarki i bez zależności (D-16).
//
// Po co osobne narzędzie obok testów jednostkowych: testy modułów sprawdzają pojedyncze reguły na
// prostych kształtach, a wady jakości ruchu wychodzą dopiero na całych rysunkach (w etapie 5 ten
// zestaw wykrył łamanie się grubych stworków i schodkowanie ruchu, których testy modułów nie widziały).
// Uruchamiaj po zmianach w fizyce, deformacji, oczach albo ich parametrach i na koniec etapu.
//
// Użycie (z folderu projektu):
//   node tools/creature-stage-tests.mjs      wynik PASS albo FAIL (kod wyjścia 1), ok. 10 s
//
// Rysunki są syntetyczne, ale budowane jak z ręki: punkty co kilka jednostek, drżenie dłoni,
// zaokrąglenie do 0,1 (K-1); losowość ma stałe ziarno, więc wyniki są powtarzalne. Progi stoją
// w LIMITS z uzasadnieniem — zmiana progu wymaga tego samego co zmiana kodu: powodu i pomiaru.

import { parseDrawing } from '../src/creature/creature-parser.js';
import { createRig } from '../src/creature/rig.js';
import { CREATURE_CONFIG } from '../src/creature/creature-config.js';

const LIMITS = Object.freeze({
  // Falowanie spoczynkowe ma być widoczne, ale łagodne: największe wychylenie węzła jako ułamek osi.
  restAmplitudeMin: 0.005,
  restAmplitudeMax: 0.035,
  // …i bez skoków: największe przesunięcie węzła w jednej klatce 60 Hz (ułamek osi).
  restFrameStep: 0.005,
  // Rysowana poza ma się przesuwać równo z czasem: jej nierówność najwyżej tyle razy większa od
  // wzorca bez schodków (klatka równa dokładnie dwóm krokom fizyki).
  poseUnevenness: 1.2,
  // Bez falowania i oddechu stworek po impulsie staje dokładnie w rysunku (ułamek osi, osi/s).
  restResidue: 1e-6,
  // Po serii kopnięć stworek wraca do koperty spoczynku najpóźniej po tylu sekundach…
  settleSeconds: 4,
  // …gdzie koperta to wychył i rozciąg segmentów jak przy zwykłym falowaniu.
  settledOffset: 0.04,
  settledStretch: 0.02,
  // Tusz przy skrajnej serii kopnięć: żaden odcinek kreski nie rozciąga się ponad tyle razy, a ponad
  // trzykrotnie rozciąga się najwyżej taki ułamek próbek (przed limitem zgięcia od obwodu: ×15 i 9%).
  inkStretchMax: 6,
  inkStretchNoticeable: 3,
  inkStretchShare: 0.02,
  // Energia nie kumuluje się: tuż przed kolejnym kopnięciem (5 s po poprzednim) najwyżej tyle razy
  // przekracza największą energię samego falowania.
  energyBeforeKick: 1.5,
  // Zgięty kręgosłup: poza punktu odsuniętego od osi nie skacze na granicy segmentów (ułamek osi).
  bendJump: 1e-5,
  // Limity K-1 (1000 kresek, 20 000 punktów): fizyka i poza mieszczą się w połowie klatki 60 Hz (ms).
  frameBudgetMs: 8,
});

const FRAME_MS = 1000 / 60;
const TAU = 2 * Math.PI;

/** Losowość ze stałym ziarnem — rysunki i kopnięcia są te same w każdym przebiegu. */
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const round = (value) => Math.round(value * 10) / 10;

/** Kreska „z ręki”: krzywa fn(0…1) próbkowana co `spacing` jednostek, z drżeniem dłoni. */
function handPath(fn, spacing, random, jitter = 1.2) {
  const points = [];
  let [previousX, previousY] = fn(0);
  points.push(round(previousX), round(previousY));
  for (let i = 1; i <= 2000; i += 1) {
    const [x, y] = fn(i / 2000);
    if (Math.hypot(x - previousX, y - previousY) >= spacing || i === 2000) {
      points.push(round(x + (random() - 0.5) * jitter), round(y + (random() - 0.5) * jitter));
      previousX = x;
      previousY = y;
    }
  }
  return points;
}

/** Migawka K-1 z listy kresek (płaskie listy punktów); grubość pióra domyślna. */
function snapshot(width, height, strokes) {
  return {
    version: 1,
    width,
    height,
    strokes: strokes.map((points, index) => ({ id: index + 1, points, lineWidth: 12 })),
  };
}

/** Rysunki do sprawdzeń ruchu. Kolejność budowania jest częścią ziarna — nie przestawiać. */
function buildDrawings() {
  const random = seeded(20261210);
  const drawings = {};

  // Czworonóg z boku: tułów, głowa z lewej, cztery długie nogi, długi ogon, dwoje oczu-kropek.
  drawings.czworonog = snapshot(1833.3, 1000, [
    handPath((t) => [500 + 260 * Math.cos(TAU * t), 470 + 150 * Math.sin(TAU * t)], 8, random),
    handPath((t) => [235 + 95 * Math.cos(TAU * t), 380 + 90 * Math.sin(TAU * t)], 8, random),
    ...[360, 460, 560, 660].map((x) => handPath((t) => [x + 14 * t, 610 + 260 * t], 7, random)),
    handPath((t) => [755 + 220 * t, 430 - 160 * t + 45 * Math.sin(5 * t)], 7, random),
    [205, 355],
    [258, 350],
  ]);

  // Patyczak od frontu: głowa, tułów, długie ręce i nogi, dwoje oczu.
  drawings.patyczak = snapshot(1000, 1833.3, [
    handPath((t) => [500 + 70 * Math.cos(TAU * t), 180 + 70 * Math.sin(TAU * t)], 8, random),
    handPath((t) => [500, 250 + 400 * t], 8, random),
    handPath((t) => [500 - 260 * t, 350 + 160 * t], 7, random),
    handPath((t) => [500 + 260 * t, 350 + 160 * t], 7, random),
    handPath((t) => [500 - 140 * t, 650 + 380 * t], 7, random),
    handPath((t) => [500 + 140 * t, 650 + 380 * t], 7, random),
    [478, 165],
    [522, 163],
  ]);

  // Wąż: jedna falująca kreska i oko-kropka przy lewym końcu.
  drawings.waz = snapshot(1833.3, 1000, [
    handPath((t) => [80 + 840 * t, 500 + 70 * Math.sin(6.5 * t)], 8, random),
    [95, 470],
  ]);

  // Kleks: ślimakowaty bazgroł wypełniający koło i dwoje oczu — okrągły, gruby stworek.
  drawings.kleks = snapshot(1000, 1400, [
    handPath((t) => [500 + (40 + 160 * t) * Math.cos(11 * t), 520 + (40 + 150 * t) * Math.sin(11 * t)], 8, random),
    [455, 430],
    [545, 428],
  ]);

  // Bazgroł: 60 niezależnych kresek kreskowania — gęsty rysunek bez wyraźnego ciała.
  {
    const strokes = [];
    for (let i = 0; i < 60; i += 1) {
      const x0 = 250 + random() * 480;
      const y0 = 300 + random() * 380;
      const angle = random() * Math.PI;
      const length = 60 + random() * 120;
      strokes.push(handPath((t) => [x0 + Math.cos(angle) * length * t, y0 + Math.sin(angle) * length * t], 7, random));
    }
    drawings.bazgrol = snapshot(1000, 1300, strokes);
  }

  // Drobiazg: kropka i krótka kreska — rysunek rzadki, oś ma długość minimalną.
  drawings.drobiazg = snapshot(1000, 1600, [[500, 500], handPath((t) => [470 + 60 * t, 540 + 8 * t], 6, random)]);

  // Po gumce: 30 drobnych kawałków rozsianych szeroko — resztki startego rysunku.
  {
    const strokes = [];
    for (let i = 0; i < 30; i += 1) {
      let x = 120 + random() * 760;
      let y = 200 + random() * 900;
      const points = [];
      for (let p = 0; p < 2 + Math.floor(random() * 3); p += 1) {
        points.push(round(x), round(y));
        x += (random() - 0.5) * 22;
        y += (random() - 0.5) * 22;
      }
      strokes.push(points);
    }
    drawings.poGumce = snapshot(1000, 1500, strokes);
  }

  // Stres: limity K-1 — 1000 kresek po 20 punktów.
  {
    const strokes = [];
    for (let i = 0; i < 1000; i += 1) {
      const x0 = 60 + random() * 880;
      const y0 = 60 + random() * 880;
      const angle = random() * TAU;
      const points = [];
      for (let p = 0; p < 20; p += 1) {
        points.push(round(x0 + Math.cos(angle) * 6 * p + (random() - 0.5) * 3), round(y0 + Math.sin(angle) * 6 * p + (random() - 0.5) * 3));
      }
      strokes.push(points);
    }
    drawings.stres = snapshot(1000, 1000, strokes);
  }

  return drawings;
}

/** Rysunki tylko do sprawdzeń oczu i głowy (osobne ziarno — nie zmieniają rysunków ruchu). */
function buildEyeDrawings(drawings) {
  const random = seeded(77);
  const extra = {};

  // Czworonóg o zwykłych proporcjach (krótsze nogi i ogon niż w rysunku do testów ruchu): oś wzdłuż
  // tułowia, głowa przy oczach. Długonogi wariant z buildDrawings ma dziś oś pionową — przy nogach
  // dłuższych niż ok. 240 j. tusz przestaje być wydłużony i rysunek liczy się jak stojący (znane
  // ograniczenie wspólnego szkieletu, ryzyko R-2 w planie), więc tam sprawdzamy same oczy.
  extra.czworonogNiski = snapshot(1833.3, 1000, [
    handPath((t) => [500 + 260 * Math.cos(TAU * t), 470 + 150 * Math.sin(TAU * t)], 8, random),
    handPath((t) => [235 + 95 * Math.cos(TAU * t), 380 + 90 * Math.sin(TAU * t)], 8, random),
    ...[360, 460, 560, 660].map((x) => handPath((t) => [x + 14 * t, 610 + 180 * t], 7, random)),
    handPath((t) => [755 + 170 * t, 430 - 120 * t + 45 * Math.sin(5 * t)], 7, random),
    [205, 355],
    [258, 350],
  ]);

  // Ten sam czworonóg z dwiema plamkami pyłu po gumce nad ogonem: głowa ma zostać przy oczach.
  extra.czworonogPyl = {
    ...extra.czworonogNiski,
    strokes: [
      ...extra.czworonogNiski.strokes,
      { id: 100, points: [880, 230], lineWidth: 6 },
      { id: 101, points: [905, 236], lineWidth: 6 },
    ],
  };

  // Robak z wielkimi oczami: kółka za duże na „mały ślad”, w każdym źrenica.
  const ringEye = (cx) => {
    const points = handPath((t) => [cx + 75 * Math.cos(TAU * t), 220 + 75 * Math.sin(TAU * t)], 8, random);
    points.push(points[0], points[1]); // domknięte kółko
    return points;
  };
  extra.wielkooki = snapshot(1000, 1400, [
    handPath((t) => [500 + 12 * Math.sin(7 * t), 330 + 570 * t], 8, random),
    ringEye(400),
    ringEye(600),
    [400, 220],
    [600, 220],
  ]);

  // Cętkowany: tułów i dwadzieścia kropek — żadna para nie jest oczami.
  {
    const strokes = [handPath((t) => [500 + 220 * Math.cos(TAU * t), 650 + 300 * Math.sin(TAU * t)], 8, random)];
    for (let i = 0; i < 20; i += 1) strokes.push([round(360 + random() * 280), round(420 + random() * 440)]);
    extra.cetkowany = snapshot(1000, 1400, strokes);
  }

  return extra;
}

/** Stan łańcucha względem pozy spoczynkowej: wychył (ułamek osi), rozciąg, zgięcie, energia. */
function chainState(rig, axisLength) {
  const { positions: p, velocities: v, restPose: rest, count } = rig.chain;
  let offset = 0;
  let stretch = 0;
  let bend = 0;
  let energy = 0;
  let finite = true;
  for (let i = 0; i < count; i += 1) {
    offset = Math.max(offset, Math.hypot(p[2 * i] - rest[2 * i], p[2 * i + 1] - rest[2 * i + 1]));
    energy += v[2 * i] ** 2 + v[2 * i + 1] ** 2;
    if (!Number.isFinite(p[2 * i] + p[2 * i + 1] + v[2 * i] + v[2 * i + 1])) finite = false;
    if (i === count - 1) continue;
    const dx = p[2 * i + 2] - p[2 * i];
    const dy = p[2 * i + 3] - p[2 * i + 1];
    const restLength = Math.hypot(rest[2 * i + 2] - rest[2 * i], rest[2 * i + 3] - rest[2 * i + 1]);
    stretch = Math.max(stretch, Math.abs(Math.hypot(dx, dy) - restLength) / restLength);
    if (i > 0) {
      const ex = p[2 * i] - p[2 * i - 2];
      const ey = p[2 * i + 1] - p[2 * i - 1];
      bend = Math.max(bend, Math.abs(Math.atan2(ex * dy - ey * dx, ex * dx + ey * dy)));
    }
  }
  return { offset: offset / axisLength, stretch, bend, energy, finite };
}

/** Rozciąg tuszu w bieżącej pozie: odstęp sąsiednich punktów kreski względem odstępu na rysunku. */
function inkStretch(rig, description) {
  let worst = 0;
  let samples = 0;
  let noticeable = 0;
  let finite = true;
  for (let s = 0; s < rig.strokes.length; s += 1) {
    const now = rig.strokes[s].points;
    const drawn = description.strokes[s].points;
    for (let i = 0; i < now.length; i += 1) if (!Number.isFinite(now[i])) finite = false;
    for (let i = 2; i < now.length; i += 2) {
      const base = Math.hypot(drawn[i] - drawn[i - 2], drawn[i + 1] - drawn[i - 1]);
      if (base < 3) continue; // punkty prawie w jednym miejscu: stosunek nic nie mówi
      const ratio = Math.hypot(now[i] - now[i - 2], now[i + 1] - now[i - 1]) / base;
      worst = Math.max(worst, ratio);
      samples += 1;
      if (ratio > LIMITS.inkStretchNoticeable) noticeable += 1;
    }
  }
  return { worst, samples, noticeable, finite };
}

/**
 * Nierówność ruchu: średnia zmiana przesunięcia węzłów między kolejnymi klatkami (ułamek osi).
 * `drawn` wybiera rysowaną pozę (rig.locate) zamiast surowego stanu fizyki.
 */
function unevenness(description, frameMs, frames, drawn) {
  const rig = createRig(description);
  const nodes = rig.chain.count;
  const target = { x: 0, y: 0 };
  const last = new Float64Array(nodes * 2);
  const lastStep = new Float64Array(nodes * 2);
  let sum = 0;
  for (let frame = 0; frame < frames; frame += 1) {
    rig.update(frameMs);
    for (let i = 0; i < nodes; i += 1) {
      let x = rig.chain.positions[2 * i];
      let y = rig.chain.positions[2 * i + 1];
      if (drawn) {
        rig.locate(i / (nodes - 1), 0, target);
        x = target.x;
        y = target.y;
      }
      const stepX = x - last[2 * i];
      const stepY = y - last[2 * i + 1];
      if (frame > 1) sum += Math.hypot(stepX - lastStep[2 * i], stepY - lastStep[2 * i + 1]);
      lastStep[2 * i] = stepX;
      lastStep[2 * i + 1] = stepY;
      last[2 * i] = x;
      last[2 * i + 1] = y;
    }
  }
  return sum / ((frames - 2) * nodes) / description.axis.length;
}

const results = [];
function check(group, name, ok, detail) {
  results.push({ group, name, ok, detail });
}
const percent = (value, digits = 2) => `${(value * 100).toFixed(digits)}%`;

const drawings = buildDrawings();

// --- Oczy i głowa: wybór oczu na całych rysunkach (pusta lista znaczy oczy dorysowane). ---
{
  const eyeDrawings = { ...drawings, ...buildEyeDrawings(drawings) };
  const expected = {
    czworonog: { eyes: [7, 8] },
    czworonogNiski: { eyes: [7, 8], head: 'lewo' },
    czworonogPyl: { eyes: [7, 8], head: 'lewo' },
    patyczak: { eyes: [6, 7], head: 'góra' },
    waz: { eyes: [1], head: 'lewo' },
    kleks: { eyes: [1, 2], head: 'góra' },
    drobiazg: { eyes: [0] },
    bazgrol: { eyes: [] },
    poGumce: { eyes: [] },
    cetkowany: { eyes: [] },
    wielkooki: { eyes: [1, 2], pupils: [[3], [4]], head: 'góra' },
  };
  for (const [name, want] of Object.entries(expected)) {
    const description = parseDrawing(eyeDrawings[name]);
    const eyes = description.eyes.map((eye) => eye.strokeIndex);
    const pupils = description.eyes.map((eye) => eye.pupils);
    const { headX, headY, tailX, tailY } = description.axis;
    const head = Math.abs(headY - tailY) >= Math.abs(headX - tailX) ? (headY < tailY ? 'góra' : 'dół') : headX < tailX ? 'lewo' : 'prawo';
    const ok =
      JSON.stringify(eyes) === JSON.stringify(want.eyes) &&
      (!want.pupils || JSON.stringify(pupils) === JSON.stringify(want.pupils)) &&
      (!want.head || head === want.head);
    const found = eyes.length === 0 ? 'dorysowane' : `kreski ${eyes.join(', ')}`;
    check('oczy i głowa', name, ok, `oczy: ${found}${want.pupils ? `, źrenice: ${JSON.stringify(pupils)}` : ''}, głowa: ${head}`);
  }
}

for (const [name, drawing] of Object.entries(drawings)) {
  const description = parseDrawing(drawing);
  const axisLength = description.axis.length;
  const maxSpeed = CREATURE_CONFIG.physics.maxSpeedAxes * axisLength;

  // --- Ruchy łagodne: minuta spoczynku z falowaniem i oddechem. ---
  {
    const rig = createRig(description);
    const size = rig.chain.count * 2;
    const previous = new Float64Array(size);
    let amplitude = 0;
    let frameStep = 0;
    let finite = true;
    for (let frame = 0; frame < 3600; frame += 1) {
      previous.set(rig.chain.positions);
      rig.update(FRAME_MS);
      const state = chainState(rig, axisLength);
      if (!state.finite) finite = false;
      if (frame > 120) amplitude = Math.max(amplitude, state.offset);
      for (let i = 0; i < size; i += 1) frameStep = Math.max(frameStep, Math.abs(rig.chain.positions[i] - previous[i]) / axisLength);
    }
    check(
      'ruchy łagodne',
      name,
      finite && amplitude > LIMITS.restAmplitudeMin && amplitude < LIMITS.restAmplitudeMax && frameStep < LIMITS.restFrameStep,
      `amplituda ${percent(amplitude)} osi, największy krok klatki ${percent(frameStep, 3)} osi`,
    );
  }

  // --- Brak drgań w spoczynku: rysowana poza równo z czasem, a bez falowania — pełny bezruch. ---
  {
    const stepMs = CREATURE_CONFIG.physics.stepMs;
    const smooth = unevenness(description, 2 * stepMs, 1250, false) * (FRAME_MS / (2 * stepMs)) ** 2;
    const shown = unevenness(description, FRAME_MS, 1200, true);
    check(
      'brak drgań w spoczynku',
      name,
      shown < smooth * LIMITS.poseUnevenness,
      `nierówność ruchu pozy ${(shown * 1e4).toFixed(2)}e-4 osi, wzorzec bez schodków ${(smooth * 1e4).toFixed(2)}e-4`,
    );

    const calm = {
      ...CREATURE_CONFIG,
      idle: { ...CREATURE_CONFIG.idle, swayFraction: 0 },
      breathing: { ...CREATURE_CONFIG.breathing, depth: 0 },
    };
    const rig = createRig(description, calm);
    rig.chain.velocities[0] = maxSpeed * description.axis.normX;
    rig.chain.velocities[1] = maxSpeed * description.axis.normY;
    for (let frame = 0; frame < 1800; frame += 1) rig.update(FRAME_MS);
    const state = chainState(rig, axisLength);
    let speed = 0;
    for (const value of rig.chain.velocities) speed = Math.max(speed, Math.abs(value));
    check(
      'brak drgań w spoczynku (bez falowania)',
      name,
      state.offset < LIMITS.restResidue && speed / axisLength < LIMITS.restResidue,
      `30 s po impulsie: wychył ${(state.offset * 100).toExponential(1)}% osi, prędkość ${(speed / axisLength).toExponential(1)} osi/s`,
    );
  }

  // --- Ruchy gwałtowne: 20 s kopnięć z pełną dozwoloną prędkością co 0,3 s, potem powrót. ---
  {
    const rig = createRig(description);
    const random = seeded(7);
    let stretch = 0;
    let bend = 0;
    let worstInk = 0;
    let inkSamples = 0;
    let inkNoticeable = 0;
    let finite = true;
    for (let frame = 0; frame < 1200; frame += 1) {
      if (frame % 18 === 0) {
        const node = Math.floor(random() * rig.chain.count);
        const angle = random() * TAU;
        rig.chain.velocities[2 * node] = Math.cos(angle) * maxSpeed;
        rig.chain.velocities[2 * node + 1] = Math.sin(angle) * maxSpeed;
      }
      rig.update(FRAME_MS);
      rig.pose();
      const state = chainState(rig, axisLength);
      const ink = inkStretch(rig, description);
      if (!state.finite || !ink.finite) finite = false;
      stretch = Math.max(stretch, state.stretch);
      bend = Math.max(bend, state.bend);
      worstInk = Math.max(worstInk, ink.worst);
      inkSamples += ink.samples;
      inkNoticeable += ink.noticeable;
    }
    let settled = Infinity;
    for (let frame = 0; frame < 360; frame += 1) {
      rig.update(FRAME_MS);
      const state = chainState(rig, axisLength);
      if (state.offset <= LIMITS.settledOffset && state.stretch <= LIMITS.settledStretch) {
        if (settled === Infinity) settled = frame / 60;
      } else {
        settled = Infinity;
      }
    }
    const maxBend = (CREATURE_CONFIG.physics.maxBendDegrees * Math.PI) / 180;
    check(
      'ruchy gwałtowne',
      name,
      finite && stretch <= CREATURE_CONFIG.physics.stretchTolerance + 1e-9 && bend <= maxBend + 1e-6 && settled < LIMITS.settleSeconds,
      `rozciąg segmentów ${percent(stretch)}, zgięcie ${((bend * 180) / Math.PI).toFixed(1)}°, spokój po ${settled === Infinity ? '>6' : settled.toFixed(1)} s`,
    );
    const inkShare = inkNoticeable / Math.max(inkSamples, 1);
    const inkOk = finite && worstInk < LIMITS.inkStretchMax && inkShare < LIMITS.inkStretchShare;
    const inkDetail = `największe rozciągnięcie odcinka tuszu ×${worstInk.toFixed(2)}, ponad ×${LIMITS.inkStretchNoticeable}: ${percent(inkShare)} próbek`;
    if (name === 'czworonog' || name === 'patyczak') check('długie kończyny', name, inkOk, inkDetail);
    if (name === 'drobiazg') check('rysunki rzadkie', name, inkOk, inkDetail);
    if (name === 'bazgrol' || name === 'poGumce' || name === 'stres') check('rysunki gęste i dużo kresek', name, inkOk, inkDetail);
  }

  if (name === 'stres') continue; // dziesięć minut i zgięcia na 20 000 punktów niczego nie dodają

  // --- Brak eksplozji energii: 10 minut z kopnięciem co 5 s; energia mierzona tuż przed kopnięciem. ---
  {
    let restEnergy = 0;
    const quiet = createRig(description);
    for (let frame = 0; frame < 3600; frame += 1) {
      quiet.update(FRAME_MS);
      if (frame > 120) restEnergy = Math.max(restEnergy, chainState(quiet, axisLength).energy);
    }
    const rig = createRig(description);
    const random = seeded(5);
    let beforeKick = 0;
    let finite = true;
    for (let frame = 0; frame < 36000; frame += 1) {
      if (frame % 300 === 0) {
        if (frame > 0) beforeKick = Math.max(beforeKick, chainState(rig, axisLength).energy);
        const node = Math.floor(random() * rig.chain.count);
        rig.chain.velocities[2 * node] += (random() - 0.5) * 2 * maxSpeed;
        rig.chain.velocities[2 * node + 1] += (random() - 0.5) * 2 * maxSpeed;
      }
      rig.update(FRAME_MS);
      if (!chainState(rig, axisLength).finite) finite = false;
    }
    check(
      'brak eksplozji energii',
      name,
      finite && beforeKick <= restEnergy * LIMITS.energyBeforeKick,
      `energia tuż przed kolejnym kopnięciem najwyżej ${(beforeKick / restEnergy).toFixed(2)}× energii spoczynku (120 kopnięć w 10 min)`,
    );
  }

  // --- Kształt zachowany przy skręcaniu: czyste zgięcie pozy o 60° i 120°, punkty daleko od osi. ---
  {
    const rig = createRig(description);
    const { chain } = rig;
    const segmentLength = axisLength / (chain.count - 1);
    const probe = { x: 0, y: 0 };
    const offset = 0.25 * axisLength;
    let jump = 0;
    let reversals = 0;
    for (const totalDegrees of [60, 120]) {
      const turn = ((totalDegrees / 180) * Math.PI) / (chain.count - 2);
      let x = chain.restPose[0];
      let y = chain.restPose[1];
      let angle = Math.atan2(description.axis.dirY, description.axis.dirX);
      for (let i = 1; i < chain.count; i += 1) {
        x += Math.cos(angle) * segmentLength;
        y += Math.sin(angle) * segmentLength;
        chain.positions[2 * i] = x;
        chain.positions[2 * i + 1] = y;
        angle += turn;
      }
      for (let node = 1; node < chain.count - 1; node += 1) {
        const s = node / (chain.count - 1);
        rig.locate(s - 1e-6, offset, probe);
        const beforeX = probe.x;
        const beforeY = probe.y;
        rig.locate(s + 1e-6, offset, probe);
        jump = Math.max(jump, Math.hypot(probe.x - beforeX, probe.y - beforeY) / axisLength);
      }
      if (totalDegrees !== 60) continue;
      // Przy zgięciu 60° tusz po obu stronach osi nie zawraca (przy 120° szerokie ciało ma prawo się fałdować).
      for (const side of [-1, 1]) {
        let previousX = 0;
        let previousY = 0;
        let stepX = 0;
        let stepY = 0;
        for (let i = 0; i <= 400; i += 1) {
          rig.locate(i / 400, side * offset, probe);
          if (i > 1 && (probe.x - previousX) * stepX + (probe.y - previousY) * stepY < 0) reversals += 1;
          stepX = probe.x - previousX;
          stepY = probe.y - previousY;
          previousX = probe.x;
          previousY = probe.y;
        }
      }
    }
    check(
      'kształt zachowany przy skręcaniu',
      name,
      jump < LIMITS.bendJump && reversals === 0,
      `skok pozy przy węźle ${(jump * 100).toExponential(1)}% osi, zawrócenia tuszu przy 60°: ${reversals}`,
    );
  }
}

// --- Wydajność przy limitach K-1. ---
{
  const description = parseDrawing(drawings.stres);
  const rig = createRig(description);
  const start = performance.now();
  for (let frame = 0; frame < 600; frame += 1) {
    rig.update(FRAME_MS);
    rig.pose();
  }
  const perFrame = (performance.now() - start) / 600;
  check(
    'rysunki gęste i dużo kresek',
    'stres: wydajność',
    perFrame < LIMITS.frameBudgetMs,
    `fizyka i poza ${perFrame.toFixed(2)} ms na klatkę przy 20 000 punktów (klatka 60 Hz to 16,7 ms)`,
  );
}

// Wyniki grupami, w kolejności pierwszego wystąpienia grupy (sprawdzenia powstają rysunek po rysunku).
const groups = new Map();
for (const result of results) {
  if (!groups.has(result.group)) groups.set(result.group, []);
  groups.get(result.group).push(result);
}
let failed = 0;
for (const [group, checks] of groups) {
  console.log(`\n${group}`);
  for (const result of checks) {
    if (!result.ok) failed += 1;
    console.log(`  ${result.ok ? 'PASS' : 'FAIL'}  ${result.name.padEnd(18)} ${result.detail}`);
  }
}
console.log(`\nWYNIK: ${failed === 0 ? 'PASS' : 'FAIL'} — ${results.length - failed}/${results.length} sprawdzeń`);
process.exitCode = failed === 0 ? 0 : 1;
