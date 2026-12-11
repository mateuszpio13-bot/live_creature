// Analiza wielokreskowego rysunku (E4-02): z dowolnych kresek robi opis postaci dla szkieletu (D-13).
// Rysunek to dowolny zbiór kresek: gumka tnie je na kawałki (także kropki), cofnięcie starcia zmienia
// kolejność, a gość rysuje, co chce (D-03). Dlatego żadna heurystyka nie zależy od liczby, kolejności
// ani ciągłości kresek — wszystko liczy się z chmury punktów ważonej długością tuszu:
//   1. oś ciała — główny kierunek rozrzutu tuszu (kowariancja); rysunek zbyt okrągły dostaje oś
//      pionową, bo jego kierunek główny jest przypadkowy, a stworki stoją;
//   2. przypisanie kresek — każdy punkt dostaje współrzędne względem osi (s — położenie wzdłuż,
//      d — odległość w poprzek), więc rig odtwarza rysunek co do punktu i deformuje go razem z osią;
//   3. oczy — najpierw wybór oczu spośród małych śladów (chooseEyes: zaufaj roli „eye” z K-1,
//      potem szukaj pary, potem samotnej kropki), dopiero z wybranych oczu głowa: średnia wszystkich
//      drobnych śladów dawała się przeciągnąć resztkom po gumce przy ogonie (audyt E4, E5-07).
//      Stworek pionowy ma głowę u góry (stworki stoją); u poziomego głowę wskazują oczy, a bez
//      nich jest nią lewy koniec.
// Parser jest czystą funkcją bez DOM (D-16); progi są w creature-config.js (§4.5).

import { CREATURE_CONFIG } from './creature-config.js';

/**
 * @typedef {{
 *   bounds: { minX: number, minY: number, maxX: number, maxY: number, diag: number },
 *   axis: { headX: number, headY: number, tailX: number, tailY: number, length: number,
 *     dirX: number, dirY: number, normX: number, normY: number, elongation: number },
 *   spine: number[],
 *   spineMasses: number[],
 *   strokes: Array<{ id: number, lineWidth: number, points: ReadonlyArray<number>, pins: number[] }>,
 *   eyes: Array<{ strokeIndex: number, x: number, y: number, radius: number, marked: boolean, s: number, d: number,
 *     pupils: number[], inner: number, pupilRadius: number }>,
 * }} CreatureDescription
 *   bounds — ramka tuszu z grubością kresek; axis — oś ciała od głowy do ogona (dir — jednostkowy
 *   kierunek głowa→ogon, norm — prostopadły, elongation — wydłużoność rysunku); spine — płaska lista
 *   [x0, y0, …] węzłów osi od głowy; spineMasses — masa każdego węzła z rozkładu tuszu wzdłuż osi
 *   (średnia ≈ 1, widełki z config.spine — E5-03); strokes — kreski w kolejności rysowania (points
 *   z migawki, pins — płaska lista [s0, d0, …]: punkt = głowa + dir·(s·length) + norm·d); eyes — oczy
 *   wybrane z rysunku w kolejności kresek (środek, promień i przypięcie s, d jak w pins; pupils —
 *   numery kresek źrenic leżących w oku, inner — promień jego wnętrza, pupilRadius — promień
 *   największej źrenicy); pusta lista znaczy, że rysunek oczu nie ma i trzeba je dorysować.
 */

/**
 * Zamienia migawkę rysunku (K-1, własność silnika) na opis postaci. Migawka ma co najmniej
 * jedną kreskę — pilnuje tego wejście silnika (creature.js, K-3).
 * @param {{ width: number, height: number, strokes: Array<{ id: number, points: number[], lineWidth: number, role?: string }> }} snapshot
 * @param {typeof CREATURE_CONFIG} [config]
 * @returns {CreatureDescription}
 */
export function parseDrawing(snapshot, config = CREATURE_CONFIG) {
  const { strokes } = snapshot;

  // --- Ramki i długości tuszu: wspólna skala dla progów względnych. ---
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  /** ramka samej ścieżki każdej kreski (bez grubości) i jej długość tuszu */
  const strokeStats = [];
  let totalInk = 0;
  for (const { points, lineWidth } of strokes) {
    let sMinX = Infinity;
    let sMinY = Infinity;
    let sMaxX = -Infinity;
    let sMaxY = -Infinity;
    let length = 0;
    for (let i = 0; i < points.length; i += 2) {
      const x = points[i];
      const y = points[i + 1];
      if (x < sMinX) sMinX = x;
      if (y < sMinY) sMinY = y;
      if (x > sMaxX) sMaxX = x;
      if (y > sMaxY) sMaxY = y;
      if (i > 0) length += Math.hypot(x - points[i - 2], y - points[i - 1]);
    }
    strokeStats.push({ minX: sMinX, minY: sMinY, maxX: sMaxX, maxY: sMaxY, length });
    totalInk += length;
    const pad = lineWidth / 2;
    if (sMinX - pad < minX) minX = sMinX - pad;
    if (sMinY - pad < minY) minY = sMinY - pad;
    if (sMaxX + pad > maxX) maxX = sMaxX + pad;
    if (sMaxY + pad > maxY) maxY = sMaxY + pad;
  }
  const bounds = { minX, minY, maxX, maxY, diag: Math.hypot(maxX - minX, maxY - minY) };
  // Przekątna ścieżek bez grubości — do progów względnych (oko kontra ciało), spójna z przekątną kreski.
  let pathDiag = 0;
  {
    let pMinX = Infinity;
    let pMinY = Infinity;
    let pMaxX = -Infinity;
    let pMaxY = -Infinity;
    for (const s of strokeStats) {
      if (s.minX < pMinX) pMinX = s.minX;
      if (s.minY < pMinY) pMinY = s.minY;
      if (s.maxX > pMaxX) pMaxX = s.maxX;
      if (s.maxY > pMaxY) pMaxY = s.maxY;
    }
    pathDiag = Math.hypot(pMaxX - pMinX, pMaxY - pMinY);
  }

  // --- Kandydaci na oczy: mali względem rysunku albo oznaczeni rolą (D-03). Wybór spośród nich
  // (chooseEyes) czeka na oś ciała — potrzebuje położenia wzdłuż i w poprzek niej. ---
  const candidates = [];
  // Obrysy dużych oczu: zamknięte kształty za duże na „mały ślad”, ale nie większe niż część
  // rysunku. Same oczami nie zostają — dopiero gdy każde z wybranych oczu-kropek siedzi we własnym
  // takim kształcie (groupEyes); wspólny kształt wokół obu to głowa.
  const outlines = [];
  for (let i = 0; i < strokes.length; i += 1) {
    const { points, lineWidth, role } = strokes[i];
    const stat = strokeStats[i];
    const strokeDiag = Math.hypot(stat.maxX - stat.minX, stat.maxY - stat.minY);
    const small =
      strokeDiag <= config.eyes.maxSizeFraction * pathDiag &&
      stat.length <= config.eyes.maxInkFraction * totalInk;
    const loop = stat.length >= config.eyes.minLoopRatio * strokeDiag;
    const mark = {
      strokeIndex: i,
      x: (stat.minX + stat.maxX) / 2,
      y: (stat.minY + stat.maxY) / 2,
      radius: strokeDiag / 2 + lineWidth / 2,
      // Połówki ramki śladu: po nich widać, czy inny ślad leży w jego wnętrzu (źrenica w oku).
      halfWidth: (stat.maxX - stat.minX) / 2,
      halfHeight: (stat.maxY - stat.minY) / 2,
      lineWidth,
      // Oko oznaczone rolą (D-03) to pewnik; „po prostu mały” ślad musi przejść heurystykę.
      marked: role === 'eye',
      inkLength: stat.length,
      // Kształt oka: kropka (ślad krótszy niż grubość pióra) albo kółko czy zamazana plamka
      // (dużo tuszu w małej ramce). Krótka prosta kreseczka to raczej kawałek po gumce.
      eyeLike: stat.length <= lineWidth || loop,
    };
    if (role === 'eye' || small) {
      candidates.push(mark);
    } else if (loop && strokeDiag <= config.eyes.maxOutlineFraction * pathDiag) {
      // Zamknięty: początek i koniec kreski blisko siebie (dziecięce kółko rzadko domyka się co do punktu).
      const gap = Math.hypot(points[0] - points[points.length - 2], points[1] - points[points.length - 1]);
      if (gap <= config.eyes.outlineClosure * strokeDiag) outlines.push(mark);
    }
  }

  // --- Środek ciężkości i kowariancja tuszu, ważone długością (gęstość punktów zależy od tempa
  // rysowania, więc same punkty ważyłyby wolno rysowane kreski mocniej). Kropka waży tyle, ile
  // jej średnica — jest plamką tuszu, nie zerem. ---
  let weightSum = 0;
  for (const { points, lineWidth } of strokes) {
    for (let p = 0; p < points.length; p += 2) weightSum += pointWeight(points, p, lineWidth);
  }
  // Migawka z sieci może składać się wyłącznie z wielopunktowych kresek zerowej długości
  // (walidacja K-1 przy wczytaniu nie wyklucza powtórzonych punktów): wagi długością tuszu są
  // wtedy zerowe, więc każdy punkt waży tyle samo — zamiast dzielenia przez zero i stworka z NaN.
  const weightOf = weightSum > 0 ? pointWeight : () => 1;
  if (weightSum <= 0) {
    weightSum = 0;
    for (const { points } of strokes) weightSum += points.length / 2;
  }
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < strokes.length; i += 1) {
    const { points, lineWidth } = strokes[i];
    for (let p = 0; p < points.length; p += 2) {
      const w = weightOf(points, p, lineWidth);
      cx += w * points[p];
      cy += w * points[p + 1];
    }
  }
  cx /= weightSum;
  cy /= weightSum;
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (let i = 0; i < strokes.length; i += 1) {
    const { points, lineWidth } = strokes[i];
    for (let p = 0; p < points.length; p += 2) {
      const w = weightOf(points, p, lineWidth);
      const dx = points[p] - cx;
      const dy = points[p + 1] - cy;
      sxx += w * dx * dx;
      sxy += w * dx * dy;
      syy += w * dy * dy;
    }
  }

  // --- Kierunek osi: wektor własny większej wartości własnej kowariancji 2×2. Wydłużoność to
  // pierwiastek stosunku wartości własnych (stosunek rozrzutów wzdłuż/w poprzek). ---
  const mean = (sxx + syy) / 2;
  const spread = Math.hypot((sxx - syy) / 2, sxy);
  const major = mean + spread;
  const minor = mean - spread;
  // Rysunek-punkt (major ~ 0) jest „okrągły”; idealna linia (minor ~ 0) — nieskończenie wydłużona.
  const elongation = major <= 0 ? 1 : minor <= 0 ? Infinity : Math.sqrt(major / minor);
  let dirX = 0;
  let dirY = 1;
  if (elongation >= config.parser.minElongation) {
    const angle = 0.5 * Math.atan2(2 * sxy, sxx - syy);
    dirX = Math.cos(angle);
    dirY = Math.sin(angle);
  }

  // --- Zasięg tuszu wzdłuż osi wyznacza końce; za krótka oś rośnie symetrycznie do minimum,
  // żeby kropka też miała kręgosłup. ---
  let tMin = Infinity;
  let tMax = -Infinity;
  for (const { points } of strokes) {
    for (let p = 0; p < points.length; p += 2) {
      const t = (points[p] - cx) * dirX + (points[p + 1] - cy) * dirY;
      if (t < tMin) tMin = t;
      if (t > tMax) tMax = t;
    }
  }
  if (tMax - tMin < config.parser.minSpineLength) {
    const mid = (tMin + tMax) / 2;
    tMin = mid - config.parser.minSpineLength / 2;
    tMax = mid + config.parser.minSpineLength / 2;
  }
  const endAX = cx + dirX * tMin;
  const endAY = cy + dirY * tMin;
  const endBX = cx + dirX * tMax;
  const endBY = cy + dirY * tMax;

  const length = tMax - tMin;

  // --- Oczy przed głową (E5-07): położenie każdego kandydata względem jeszcze nieskierowanej osi —
  // t wzdłuż (od środka ciężkości), u w poprzek — i wybór oczu; dopiero one wskazują głowę. ---
  const vertical = Math.abs(dirY) >= Math.abs(dirX);
  // Domyślna głowa: górny koniec osi pionowej (stworki stoją), lewy koniec poziomej.
  const defaultHeadIsA = vertical ? endAY <= endBY : endAX <= endBX;
  for (const candidate of [...candidates, ...outlines]) {
    const relX = candidate.x - cx;
    const relY = candidate.y - cy;
    candidate.t = relX * dirX + relY * dirY;
    candidate.u = -relX * dirY + relY * dirX;
    // Ułamek osi od domyślnej głowy: u stworka pionowego twarz jest w górnej części ciała.
    candidate.fromDefaultHead = (defaultHeadIsA ? candidate.t - tMin : tMax - candidate.t) / length;
    // Przesunięcie w poprzek osi to u·(−dirY, dirX); ujemna składowa pionowa znaczy „nad osią”.
    candidate.above = candidate.u * dirX < 0;
  }
  // Ślad, w którego ramce leżą co najmniej dwa inne małe ślady, to głowa albo okulary, a nie oko:
  // wypada z kandydatów, a jego tusz liczy się jak reszta rysunku (otacza oczy, nie udaje ich).
  const marks = candidates.filter((candidate) => {
    if (candidate.marked) return true;
    let inside = 0;
    for (const other of candidates) if (liesWithin(other, candidate, config.eyes.partSizeRatio)) inside += 1;
    return inside < 2;
  });
  for (const candidate of candidates) if (!marks.includes(candidate)) outlines.push(candidate);
  const chosenEyes = groupEyes(chooseEyes(marks, { vertical, length, totalInk, strokes, bounds }, config), marks, outlines, config);

  // --- Głowa: stworek pionowy ma ją u góry; u poziomego wskazują ją wybrane oczy (koniec bliższy),
  // a bez oczu jest nią lewy koniec. Oczy oznaczone rolą wskazują głowę zawsze — to wybór gościa. ---
  let headIsA = defaultHeadIsA;
  if (chosenEyes.length > 0 && (!vertical || chosenEyes[0].marked)) {
    let tEye = 0;
    for (const eye of chosenEyes) tEye += eye.t;
    tEye /= chosenEyes.length;
    headIsA = tEye - tMin <= tMax - tEye;
  }
  const headX = headIsA ? endAX : endBX;
  const headY = headIsA ? endAY : endBY;
  const tailX = headIsA ? endBX : endAX;
  const tailY = headIsA ? endBY : endAY;
  const axisDirX = (tailX - headX) / length;
  const axisDirY = (tailY - headY) / length;
  const normX = -axisDirY;
  const normY = axisDirX;

  // --- Kręgosłup: węzły równo rozłożone od głowy do ogona (łuki nada mu fizyka, nie parser). ---
  const spine = [];
  const nodes = config.parser.spinePoints;
  for (let i = 0; i < nodes; i += 1) {
    const f = i / (nodes - 1);
    spine.push(headX + (tailX - headX) * f, headY + (tailY - headY) * f);
  }

  // --- Przypięcie: współrzędne każdego punktu względem osi. Zasięg osi obejmuje wszystkie punkty,
  // więc s mieści się w [0, 1]; przycięcie chroni tylko przed błędem zaokrągleń. ---
  const described = pinStrokes(strokes, { headX, headY, dirX: axisDirX, dirY: axisDirY, normX, normY, length });

  // --- Masy węzłów kręgosłupa z rozkładu tuszu wzdłuż osi (E5-03): każdy punkt oddaje swoją wagę
  // (jak przy kowariancji — długość tuszu, kropka: średnicę) dwóm najbliższym węzłom trójkątnym
  // jądrem po s. Normalizacja do średniej 1 i widełki (§4.5): fizyka dostaje bezwładność „gęsto
  // narysowane = ciężkie”, a węzeł bez tuszu w pobliżu nie dostaje masy ~0, która psułaby krok.
  const spineMasses = new Array(nodes).fill(0);
  for (let i = 0; i < strokes.length; i += 1) {
    const { points, lineWidth } = strokes[i];
    const { pins } = described[i];
    for (let p = 0; p < points.length; p += 2) {
      const t = pins[p] * (nodes - 1);
      let j = Math.floor(t);
      if (j > nodes - 2) j = nodes - 2;
      const f = t - j;
      const w = weightOf(points, p, lineWidth);
      spineMasses[j] += w * (1 - f);
      spineMasses[j + 1] += w * f;
    }
  }
  let massSum = 0;
  for (const mass of spineMasses) massSum += mass;
  const { massMin, massMax } = config.spine;
  for (let i = 0; i < nodes; i += 1) {
    spineMasses[i] = Math.min(massMax, Math.max(massMin, (spineMasses[i] * nodes) / massSum));
  }

  // --- Wybrane oczy we współrzędnych skierowanej osi: przypięcie (s, d) jak punkty kresek, żeby
  // oko jechało za szkieletem razem z tuszem. ---
  const eyes = chosenEyes.map(({ strokeIndex, x, y, radius, marked, pupils, inner, pupilRadius }) => {
    const relX = x - headX;
    const relY = y - headY;
    return {
      strokeIndex,
      x,
      y,
      radius,
      marked,
      pupils,
      inner,
      pupilRadius,
      s: Math.min(1, Math.max(0, (relX * axisDirX + relY * axisDirY) / length)),
      d: relX * normX + relY * normY,
    };
  });

  return {
    bounds,
    axis: { headX, headY, tailX, tailY, length, dirX: axisDirX, dirY: axisDirY, normX, normY, elongation },
    spine,
    spineMasses,
    strokes: described,
    eyes,
  };
}

/**
 * Przypięcie kresek do osi (s, d): s — położenie wzdłuż osi od głowy w ułamkach jej długości (przycięte
 * do [0, 1]), d — odsunięcie w poprzek. Jedno dla parsera i dla lustra u gościa, które przypina tę samą
 * migawkę do osi ze szkieletu hosta (E6-06): obie strony deformują rysunek z tych samych przypięć.
 * @param {ReadonlyArray<{ id: number, points: ReadonlyArray<number>, lineWidth: number }>} strokes
 * @param {{ headX: number, headY: number, dirX: number, dirY: number, normX: number, normY: number, length: number }} axis
 * @returns {Array<{ id: number, lineWidth: number, points: ReadonlyArray<number>, pins: number[] }>}
 */
function pinStrokes(strokes, { headX, headY, dirX, dirY, normX, normY, length }) {
  return strokes.map(({ id, points, lineWidth }) => {
    const pins = new Array(points.length);
    for (let p = 0; p < points.length; p += 2) {
      const relX = points[p] - headX;
      const relY = points[p + 1] - headY;
      const t = relX * dirX + relY * dirY;
      pins[p] = Math.min(1, Math.max(0, t / length));
      pins[p + 1] = relX * normX + relY * normY;
    }
    return { id, lineWidth, points, pins };
  });
}

/**
 * Szkielet stworka do wysłania gościowi (E6-06, D-02): to, co w opisie postaci wynika z analizy rysunku,
 * a nie z samych punktów — węzły spoczynkowe osi od głowy do ogona i oczy wybrane z rysunku (pusta lista:
 * oczy dorysowane). Z migawki i szkieletu lustro buduje tego samego stworka (describeWithSkeleton), także
 * gdy jego parser liczyłby inaczej (inna wersja aplikacji). Zwykły obiekt, gotowy do JSON (K-2).
 * @param {CreatureDescription} description
 * @returns {{ spine: number[], eyes: Array<{ strokeIndex: number, s: number, d: number, radius: number,
 *   pupils: number[], inner: number, pupilRadius: number }> }}
 */
export function skeletonOf(description) {
  return {
    spine: [...description.spine],
    eyes: description.eyes.map(({ strokeIndex, s, d, radius, pupils = [], inner = 0, pupilRadius = 0 }) => ({
      strokeIndex,
      s,
      d,
      radius,
      pupils: [...pupils],
      inner,
      pupilRadius,
    })),
  };
}

/**
 * Opis postaci do rysowania z migawki i szkieletu hosta (E6-06, lustro u gościa, D-02): oś z końców
 * kręgosłupa, przypięcia kresek do niej (pinStrokes — jak w parserze) i oczy ze szkieletu — bez analizy
 * rysunku i bez danych fizyki (masy, ramka tuszu), których lustro nie liczy. Szkielet przychodzi z sieci,
 * więc niespójny (zła długość, wartości nieskończone, oko spoza kresek) to TypeError.
 * @param {{ strokes: ReadonlyArray<{ id: number, points: ReadonlyArray<number>, lineWidth: number }> }} snapshot
 *   migawka K-1, z której host zrobił stworka
 * @param {ReturnType<typeof skeletonOf>} skeleton
 * @returns {Pick<CreatureDescription, 'spine' | 'strokes' | 'eyes'> & { axis: Omit<CreatureDescription['axis'], 'elongation'> }}
 */
export function describeWithSkeleton(snapshot, skeleton) {
  const { strokes } = snapshot;
  const spine = skeleton?.spine;
  if (!Array.isArray(spine) || spine.length < 4 || spine.length % 2 !== 0 || !spine.every(Number.isFinite)) {
    throw new TypeError('Szkielet stworka: kręgosłup musi mieć co najmniej dwa węzły o skończonych współrzędnych.');
  }
  const headX = spine[0];
  const headY = spine[1];
  const tailX = spine[spine.length - 2];
  const tailY = spine[spine.length - 1];
  const length = Math.hypot(tailX - headX, tailY - headY);
  if (!(length > 0) || !Number.isFinite(length)) throw new TypeError('Szkielet stworka: oś bez długości.');
  const dirX = (tailX - headX) / length;
  const dirY = (tailY - headY) / length;
  const axis = { headX, headY, tailX, tailY, length, dirX, dirY, normX: -dirY, normY: dirX };

  const isStroke = (index) => Number.isInteger(index) && index >= 0 && index < strokes.length;
  const eyes = skeleton.eyes;
  if (!Array.isArray(eyes)) throw new TypeError('Szkielet stworka: oczy muszą być listą.');
  for (const eye of eyes) {
    const valid =
      isStroke(eye?.strokeIndex) &&
      eye.s >= 0 &&
      eye.s <= 1 &&
      Number.isFinite(eye.d) &&
      eye.radius > 0 &&
      Number.isFinite(eye.radius) &&
      Array.isArray(eye.pupils) &&
      eye.pupils.every(isStroke) &&
      eye.inner >= 0 &&
      Number.isFinite(eye.inner) &&
      eye.pupilRadius >= 0 &&
      Number.isFinite(eye.pupilRadius);
    if (!valid) throw new TypeError('Szkielet stworka: oko spoza kresek migawki albo z błędnymi wymiarami.');
  }
  return {
    axis,
    spine: [...spine],
    strokes: pinStrokes(strokes, axis),
    eyes: eyes.map(({ strokeIndex, s, d, radius, pupils, inner, pupilRadius }) => ({
      strokeIndex,
      s,
      d,
      radius,
      pupils: [...pupils],
      inner,
      pupilRadius,
    })),
  };
}

/**
 * Wybiera oczy spośród kandydatów (E5-07). Kolejność zaufania: rola „eye” z rysunku (D-03) →
 * para małych śladów → samotna kropka. Pusta lista znaczy, że rysunek oczu nie ma.
 * @param {Array<{ strokeIndex: number, x: number, y: number, radius: number, marked: boolean,
 *   inkLength: number, eyeLike: boolean, t: number, u: number, fromDefaultHead: number, above: boolean }>} candidates
 *   kandydaci w kolejności kresek, z położeniem względem osi (t wzdłuż, u w poprzek)
 * @param {{ vertical: boolean, length: number, totalInk: number,
 *   strokes: Array<{ points: number[] }>, bounds: { minX: number, minY: number, maxX: number, maxY: number } }} drawing
 * @param {typeof CREATURE_CONFIG} config
 * @returns {typeof candidates} wybrane oczy w kolejności kresek
 */
function chooseEyes(candidates, { vertical, length, totalInk, strokes, bounds }, config) {
  const marked = candidates.filter((candidate) => candidate.marked);
  if (marked.length > 0) return marked;
  if (candidates.length === 0) return candidates;
  const rules = config.eyes;

  // Zalew: gdy drobnych śladów jest dużo (cętki, piegi, deszcz — kropki nie niosą tuszu, więc liczymy
  // sztuki) albo gdy kreseczki niosą dużą część tuszu (rysunek z kawałków: bazgroł, resztki po
  // gumce), „mały” przestaje znaczyć „oko” i zawsze któraś para wyglądałaby na oczy — nie zgadujemy.
  // Udział tuszu liczy tylko ślady bez kształtu oka: dwa duże kółka-oczy na chudym stworku niosą
  // sporo tuszu, a są właśnie tym, czego szukamy.
  if (candidates.length > rules.maxCandidates) return [];
  let pieceInk = 0;
  for (const candidate of candidates) if (!candidate.eyeLike) pieceInk += candidate.inkLength;
  if (totalInk > 0 && pieceInk > rules.maxCandidateInkShare * totalInk) return [];

  // Stworek pionowy ma twarz w górnej części ciała: ślady niżej to nie oczy.
  const pool = vertical ? candidates.filter((candidate) => candidate.fromDefaultHead <= rules.region) : candidates;
  if (pool.length === 0) return pool;
  measureEnclosure(pool, candidates, strokes, bounds, rules.enclosureCells, rules.enclosureRays);

  let best = null;
  let bestScore = Infinity;
  const nearAxis = rules.maxSameSideOffset * length;
  for (let i = 0; i < pool.length; i += 1) {
    for (let j = i + 1; j < pool.length; j += 1) {
      const a = pool[i];
      const b = pool[j];
      // Para oczu leży na tej samej wysokości ciała i jest podobnej wielkości.
      const skew = Math.abs(a.t - b.t) / length;
      if (skew > rules.maxPairSkew) continue;
      const ratio = Math.max(a.radius, b.radius) / Math.max(Math.min(a.radius, b.radius), 1e-9);
      if (ratio > rules.maxPairSizeRatio) continue;
      const sameSide = a.u * b.u > 0 && (Math.abs(a.u) > nearAxis || Math.abs(b.u) > nearAxis);
      let unevenness;
      if (sameSide) {
        // Po jednej stronie osi leżą oczy stworka widzianego z boku. Żeby nie pomylić ich z dwiema
        // plamkami pyłu po gumce, oba ślady muszą mieć kształt oka i albo leżeć nad poziomą osią
        // (tam zwierzę z boku ma oczy), albo siedzieć wewnątrz narysowanego kształtu.
        if (!a.eyeLike || !b.eyeLike) continue;
        const sideView = !vertical && a.above && b.above;
        const inside = a.enclosure >= rules.enclosedFraction && b.enclosure >= rules.enclosedFraction;
        if (!sideView && !inside) continue;
        unevenness = Math.abs(a.u - b.u) / length;
      } else {
        // Twarz od frontu albo z góry: oczy po przeciwnych stronach osi (albo oba tuż przy niej) —
        // tym lepiej, im symetryczniej.
        unevenness = Math.abs(a.u + b.u) / length;
      }
      // Im równiej, bliżej siebie i głębiej w rysunku, tym lepsza para: oczy siedzą razem w głowie,
      // a plamki pyłu leżą gdziekolwiek i zwykle obok tuszu.
      const spacing = Math.hypot(a.x - b.x, a.y - b.y) / length;
      const { pairScore } = rules;
      const score =
        skew * pairScore.skew + unevenness + spacing * pairScore.spacing - (a.enclosure + b.enclosure) * pairScore.enclosure;
      if (score < bestScore) {
        bestScore = score;
        best = [a, b];
      }
    }
  }
  if (best) return best;
  // Jedyny mały ślad całego rysunku w kształcie oka: celowe pojedyncze oko (ryba z boku, cyklop).
  // Samotnej kropki po gumce geometria od niego nie odróżni — przyjmujemy, że to oko.
  // Ślady, które go otaczają (mała głowa narysowana wokół oka), nie liczą się jako drugi kandydat.
  const { partSizeRatio } = rules;
  const loose = candidates.filter((candidate) => !candidates.some((other) => liesWithin(other, candidate, partSizeRatio)));
  if (
    loose.length === 1 &&
    strokes.length > 1 &&
    loose[0].eyeLike &&
    pool.includes(loose[0]) &&
    candidates.every((candidate) => candidate === loose[0] || liesWithin(loose[0], candidate, partSizeRatio))
  ) {
    return loose;
  }
  return [];
}

/**
 * Czy ślad inner leży w ramce wyraźnie większego śladu outer (źrenica w oku, oko w głowie).
 * @param {{ x: number, y: number, radius: number }} inner
 * @param {{ x: number, y: number, radius: number, halfWidth: number, halfHeight: number }} outer
 * @param {number} sizeRatio ile razy outer musi być większy
 */
function liesWithin(inner, outer, sizeRatio) {
  return (
    inner !== outer &&
    Math.abs(inner.x - outer.x) <= outer.halfWidth &&
    Math.abs(inner.y - outer.y) <= outer.halfHeight &&
    outer.radius >= inner.radius * sizeRatio
  );
}

/**
 * Składa oczy z części (ustalenie audytu E5): oko rysowane jako kółko ze źrenicą to dwa ślady,
 * a wybór oczu widzi tylko jeden z nich. Każde oko dostaje więc swoje źrenice — mniejsze ślady
 * leżące w jego ramce — żeby mrugały razem z nim, a przy patrzeniu ruszała się tylko źrenica.
 * Gdy wybrana została sama źrenica (kropka), okiem zostaje kółko, które ją otacza.
 * @param {Array<object>} chosen oczy z chooseEyes
 * @param {Array<object>} candidates mali kandydaci (z ramkami i promieniami)
 * @param {Array<object>} outlines kształty, które mogą być obrysem oka, choć same nie są małym śladem
 *   (duże zamknięte kółka, ślady otaczające inne)
 * @param {typeof CREATURE_CONFIG} config
 * @returns {Array<object>} oczy w kolejności kresek, każde z polami pupils (numery kresek źrenic),
 *   inner (promień wnętrza oka, w którym mieści się źrenica) i pupilRadius (promień największej źrenicy)
 */
function groupEyes(chosen, candidates, outlines, config) {
  if (chosen.length === 0) return chosen;
  const { partSizeRatio, maxPairSizeRatio } = config.eyes;
  const within = (inner, outer) => liesWithin(inner, outer, partSizeRatio);

  // Wybrana źrenica → jej oko: najmniejszy kształt, który ją otacza. Tylko dla pary i tylko gdy każde
  // wybrane oko ma własne, podobnej wielkości otoczenie — wspólny kształt wokół obu to głowa albo
  // okulary, a kształt wokół pojedynczego oka to równie dobrze głowa ryby.
  let eyes = chosen;
  if (!chosen[0].marked && chosen.length > 1) {
    const outers = chosen.map((mark) => {
      let outer = null;
      for (const shape of candidates) {
        if (!shape.marked && within(mark, shape) && (outer === null || shape.radius < outer.radius)) outer = shape;
      }
      for (const shape of outlines) {
        if (within(mark, shape) && (outer === null || shape.radius < outer.radius)) outer = shape;
      }
      return outer;
    });
    const distinct = new Set(outers).size === outers.length && outers.every((outer) => outer !== null);
    if (distinct) {
      let smallest = Infinity;
      let largest = 0;
      for (const outer of outers) {
        smallest = Math.min(smallest, outer.radius);
        largest = Math.max(largest, outer.radius);
      }
      if (largest <= smallest * maxPairSizeRatio) eyes = outers;
    }
  }

  eyes = [...eyes].sort((a, b) => a.strokeIndex - b.strokeIndex);
  for (const eye of eyes) {
    eye.pupils = [];
    eye.pupilRadius = 0;
    for (const candidate of candidates) {
      if (eyes.includes(candidate) || !within(candidate, eye)) continue;
      eye.pupils.push(candidate.strokeIndex);
      eye.pupilRadius = Math.max(eye.pupilRadius, candidate.radius);
    }
    // Wnętrze oka: od środka do wewnętrznej krawędzi jego kreski, wzdłuż krótszego boku ramki.
    eye.inner = Math.max(0, Math.min(eye.halfWidth, eye.halfHeight) - eye.lineWidth / 2);
  }
  return eyes;
}

/**
 * Mierzy, jak bardzo każdy ślad jest otoczony tuszem reszty rysunku (enclosure 0…1): promienie
 * od środka śladu po zgrubnej siatce zajętości. Oko siedzi w głowie albo tułowiu, pył po gumce
 * zwykle obok. Siatka zamiast przecinania odcinków: koszt nie rośnie z kwadratem liczby kresek.
 * Ślad leżący na samej kresce ciała liczy się jako otoczony (promień startuje w zajętej komórce):
 * start promienia dalej od śladu psułby pomiar w małych głowach, a kropki na obrysie to i tak
 * częściej oczy niż pył.
 * @param {Array<{ x: number, y: number, enclosure?: number }>} pool ślady do zmierzenia (wynik w enclosure)
 * @param {Array<{ strokeIndex: number }>} candidates wszyscy kandydaci — ich tusz nie zasłania
 * @param {Array<{ points: number[] }>} strokes
 * @param {{ minX: number, minY: number, maxX: number, maxY: number }} bounds ramka tuszu
 * @param {number} cells liczba komórek siatki na dłuższy bok ramki
 * @param {number} rays liczba promieni, równo rozłożonych wokół śladu
 */
function measureEnclosure(pool, candidates, strokes, bounds, cells, rays) {
  const size = Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY, 1e-9);
  const cell = size / cells;
  const grid = new Uint8Array(cells * cells);
  const indexOf = (x, y) => {
    const column = Math.min(cells - 1, Math.max(0, Math.floor((x - bounds.minX) / cell)));
    const row = Math.min(cells - 1, Math.max(0, Math.floor((y - bounds.minY) / cell)));
    return row * cells + column;
  };
  const small = new Set(candidates.map((candidate) => candidate.strokeIndex));
  for (let i = 0; i < strokes.length; i += 1) {
    if (small.has(i)) continue; // także każda kropka: kropka zawsze jest kandydatem
    const { points } = strokes[i];
    for (let p = 0; p + 3 < points.length; p += 2) {
      const dx = points[p + 2] - points[p];
      const dy = points[p + 3] - points[p + 1];
      // Próbki co pół komórki: żaden odcinek nie przeskoczy komórki bez zaznaczenia.
      const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / (cell / 2)));
      for (let k = 0; k <= steps; k += 1) grid[indexOf(points[p] + (dx * k) / steps, points[p + 1] + (dy * k) / steps)] = 1;
    }
  }
  const reach = size * Math.SQRT2;
  for (const mark of pool) {
    let blocked = 0;
    for (let ray = 0; ray < rays; ray += 1) {
      const rayX = Math.cos((ray * 2 * Math.PI) / rays);
      const rayY = Math.sin((ray * 2 * Math.PI) / rays);
      for (let distance = 0; distance <= reach; distance += cell / 2) {
        const x = mark.x + rayX * distance;
        const y = mark.y + rayY * distance;
        if (x < bounds.minX || x > bounds.maxX || y < bounds.minY || y > bounds.maxY) break;
        if (grid[indexOf(x, y)]) {
          blocked += 1;
          break;
        }
      }
    }
    mark.enclosure = blocked / rays;
  }
}

/**
 * Waga punktu kreski: połowa długości sąsiednich odcinków (przybliżenie gęstości tuszu),
 * a dla kropki — jej średnica.
 * @param {ReadonlyArray<number>} points
 * @param {number} index położenie x punktu w płaskiej liście
 * @param {number} lineWidth
 */
function pointWeight(points, index, lineWidth) {
  if (points.length === 2) return lineWidth;
  let w = 0;
  if (index > 0) w += Math.hypot(points[index] - points[index - 2], points[index + 1] - points[index - 1]) / 2;
  if (index < points.length - 2) {
    w += Math.hypot(points[index + 2] - points[index], points[index + 3] - points[index + 1]) / 2;
  }
  return w;
}
