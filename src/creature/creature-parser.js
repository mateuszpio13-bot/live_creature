// Analiza wielokreskowego rysunku (E4-02): z dowolnych kresek robi opis postaci dla szkieletu (D-13).
// Rysunek to dowolny zbiór kresek: gumka tnie je na kawałki (także kropki), cofnięcie starcia zmienia
// kolejność, a gość rysuje, co chce (D-03). Dlatego żadna heurystyka nie zależy od liczby, kolejności
// ani ciągłości kresek — wszystko liczy się z chmury punktów ważonej długością tuszu:
//   1. oś ciała — główny kierunek rozrzutu tuszu (kowariancja); rysunek zbyt okrągły dostaje oś
//      pionową, bo jego kierunek główny jest przypadkowy, a stworki stoją;
//   2. przypisanie kresek — każdy punkt dostaje współrzędne względem osi (s — położenie wzdłuż,
//      d — odległość w poprzek), więc rig odtwarza rysunek co do punktu i deformuje go razem z osią;
//   3. kandydaci na oczy — kropki i małe kreski względem całego tuszu oraz kreski z rolą „eye” (K-1);
//      głowa osi to koniec bliższy oczom, bez nich góra albo lewy koniec.
// Parser jest czystą funkcją bez DOM (D-16); progi są w creature-config.js (§4.5).

import { CREATURE_CONFIG } from './creature-config.js';

/**
 * @typedef {{
 *   bounds: { minX: number, minY: number, maxX: number, maxY: number, diag: number },
 *   axis: { headX: number, headY: number, tailX: number, tailY: number, length: number,
 *     dirX: number, dirY: number, normX: number, normY: number, elongation: number },
 *   spine: number[],
 *   strokes: Array<{ id: number, lineWidth: number, points: ReadonlyArray<number>, pins: number[] }>,
 *   eyes: Array<{ strokeIndex: number, x: number, y: number, radius: number, marked: boolean }>,
 * }} CreatureDescription
 *   bounds — ramka tuszu z grubością kresek; axis — oś ciała od głowy do ogona (dir — jednostkowy
 *   kierunek głowa→ogon, norm — prostopadły, elongation — wydłużoność rysunku); spine — płaska lista
 *   [x0, y0, …] węzłów osi od głowy; strokes — kreski w kolejności rysowania (points z migawki,
 *   pins — płaska lista [s0, d0, …]: punkt = głowa + dir·(s·length) + norm·d); eyes — kandydaci.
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

  // --- Kandydaci na oczy: mali względem rysunku albo oznaczeni rolą (D-03). ---
  const eyes = [];
  for (let i = 0; i < strokes.length; i += 1) {
    const { lineWidth, role } = strokes[i];
    const stat = strokeStats[i];
    const strokeDiag = Math.hypot(stat.maxX - stat.minX, stat.maxY - stat.minY);
    const small =
      strokeDiag <= config.eyes.maxSizeFraction * pathDiag &&
      stat.length <= config.eyes.maxInkFraction * totalInk;
    if (role === 'eye' || small) {
      eyes.push({
        strokeIndex: i,
        x: (stat.minX + stat.maxX) / 2,
        y: (stat.minY + stat.maxY) / 2,
        radius: strokeDiag / 2 + lineWidth / 2,
        // Oko oznaczone rolą (D-03) to pewnik; „po prostu małą” kreskę mruganie jeszcze osądzi.
        marked: role === 'eye',
      });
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

  // --- Głowa: koniec bliższy oczom; bez oczu — góra (oś bardziej pionowa) albo lewy koniec.
  // Narysowane oczy wygrywają z regułą góry: to one wyznaczają twarz. ---
  let headIsA;
  if (eyes.length > 0) {
    let ex = 0;
    let ey = 0;
    for (const eye of eyes) {
      ex += eye.x;
      ey += eye.y;
    }
    const tEye = (ex / eyes.length - cx) * dirX + (ey / eyes.length - cy) * dirY;
    headIsA = tEye - tMin <= tMax - tEye;
  } else if (Math.abs(dirY) >= Math.abs(dirX)) {
    headIsA = endAY <= endBY;
  } else {
    headIsA = endAX <= endBX;
  }
  const headX = headIsA ? endAX : endBX;
  const headY = headIsA ? endAY : endBY;
  const tailX = headIsA ? endBX : endAX;
  const tailY = headIsA ? endBY : endAY;
  const length = tMax - tMin;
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
  const described = strokes.map(({ id, points, lineWidth }) => {
    const pins = new Array(points.length);
    for (let p = 0; p < points.length; p += 2) {
      const relX = points[p] - headX;
      const relY = points[p + 1] - headY;
      const t = relX * axisDirX + relY * axisDirY;
      pins[p] = Math.min(1, Math.max(0, t / length));
      pins[p + 1] = relX * normX + relY * normY;
    }
    return { id, lineWidth, points, pins };
  });

  return {
    bounds,
    axis: { headX, headY, tailX, tailY, length, dirX: axisDirX, dirY: axisDirY, normX, normY, elongation },
    spine,
    strokes: described,
    eyes,
  };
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
