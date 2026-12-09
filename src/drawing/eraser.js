// Gumka częściowa (E3-10): wycina z kresek część w zasięgu gumki i zwraca pozostałe kawałki.
// Bez DOM i sieci. Geometria (eraseFromStroke, findErasures) jest czysta; eraseAlong wstawia kawałki
// do modelu (K-1). Drogę gumki podaje wejście, a starcia do cofania grupuje historia (history.js).
//
// Gumka to koło (promień z `eraserRadius`, zależny od wskaźnika) przesuwane po odcinku drogi: od poprzedniego
// położenia wskaźnika do bieżącego (przy stuknięciu oba końce są równe), czyli „kapsuła”. Kreska traci tę
// część osi, która leży w kapsule powiększonej o pół grubości kreski. Wtedy zaokrąglony koniec kawałka
// dotyka dokładnie brzegu gumki: znika tusz pod gumką, a tusz obok zostaje.
//
// Cięcie idzie po łamanej punktów kontrolnych (K-1), a nie po narysowanej krzywej, z dwóch powodów.
// 1. Kawałek zachowuje oryginalne punkty, a każdy łuk krzywej zależy tylko od trzech sąsiednich punktów,
//    więc z dala od cięcia kreska wygląda dokładnie tak samo; zmienia się tylko łuk przy samym cięciu.
// 2. Ponowne cięcie kawałka niczego w nim nie przesuwa — kreska nie „wygładza się” z każdym ruchem gumki.
// Krzywa ścina rogi łamanej o ułamek odstępu punktów; przy zasięgu gumki to niezauważalne.

import { APP_CONFIG } from '../config/app-config.js';

const { coordinateDecimals, eraserRadius } = APP_CONFIG.drawing;

// Koniec po cięciu model zaokrągla (K-1), co może wsunąć go w gumkę o ułamek kroku zaokrąglenia.
// Dlatego kreska liczy się jako dotknięta dopiero wtedy, gdy wchodzi w gumkę głębiej niż jeden krok.
// Inaczej gumka stojąca w miejscu cięłaby w kółko te same końce, a każde cięcie to wiadomości do hosta.
const TOUCH_MARGIN = 10 ** -coordinateDecimals;
// Promień, gdy wywołujący nie poda własnego (gumka palcem).
const DEFAULT_RADIUS = eraserRadius.touch;
// Przerwy między startymi przedziałami węższe niż to (w parametrze łamanej) to błąd zaokrągleń
// liczb zmiennoprzecinkowych na granicy gumki, a nie kawałek kreski.
const GAP_EPSILON = 1e-9;

/**
 * Zawęża przedział parametru t do miejsc, gdzie min ≤ alpha + beta·t ≤ max.
 * @param {[number, number]} range
 * @returns {[number, number] | null}
 */
function clip(range, alpha, beta, min, max) {
  if (beta === 0) return alpha >= min && alpha <= max ? range : null;
  const t1 = (min - alpha) / beta;
  const t2 = (max - alpha) / beta;
  const lo = Math.max(range[0], Math.min(t1, t2));
  const hi = Math.min(range[1], Math.max(t1, t2));
  return lo <= hi ? [lo, hi] : null;
}

/**
 * Część odcinka P + t·d, t ∈ [0, 1], leżąca w kole o środku C i promieniu r.
 * @returns {[number, number] | null}
 */
function circleRange(px, py, dx, dy, cx, cy, r) {
  const fx = px - cx;
  const fy = py - cy;
  const a = dx * dx + dy * dy;
  const c = fx * fx + fy * fy - r * r;
  if (a === 0) return c <= 0 ? [0, 1] : null;
  const b = 2 * (dx * fx + dy * fy);
  const discriminant = b * b - 4 * a * c;
  if (discriminant < 0) return null;
  const root = Math.sqrt(discriminant);
  const lo = Math.max(0, (-b - root) / (2 * a));
  const hi = Math.min(1, (-b + root) / (2 * a));
  return lo <= hi ? [lo, hi] : null;
}

/**
 * Część odcinka P → Q leżąca w kapsule: punkty bliżej niż r od odcinka A → B.
 * Kapsuła to suma dwóch kół na końcach i prostokąta wzdłuż A → B. Jest wypukła, więc odcinek przecina ją
 * w jednym przedziale, a ten jest sumą przedziałów z trzech części.
 * @returns {[number, number] | null} przedział parametru t ∈ [0, 1] odcinka P → Q
 */
export function capsuleRange(px, py, qx, qy, ax, ay, bx, by, r) {
  const dx = qx - px;
  const dy = qy - py;
  const parts = [circleRange(px, py, dx, dy, ax, ay, r), circleRange(px, py, dx, dy, bx, by, r)];
  const length = Math.hypot(bx - ax, by - ay);
  if (length > 0) {
    // Współrzędne punktu odcinka w układzie gumki: wzdłuż drogi (0 … length) i w poprzek (−r … r).
    const ux = (bx - ax) / length;
    const uy = (by - ay) / length;
    const along = clip([0, 1], (px - ax) * ux + (py - ay) * uy, dx * ux + dy * uy, 0, length);
    parts.push(along && clip(along, (px - ax) * -uy + (py - ay) * ux, dx * -uy + dy * ux, -r, r));
  }
  let lo = Infinity;
  let hi = -Infinity;
  for (const part of parts) {
    if (!part) continue;
    lo = Math.min(lo, part[0]);
    hi = Math.max(hi, part[1]);
  }
  return lo <= hi ? [lo, hi] : null;
}

/** Punkt łamanej o parametrze s (numer punktu + ułamek odcinka); w punktach łamanej — dokładnie ten punkt. */
function pointAt(points, s) {
  if (Number.isInteger(s)) return [points[2 * s], points[2 * s + 1]];
  const i = Math.floor(s);
  const t = s - i;
  return [
    points[2 * i] + (points[2 * i + 2] - points[2 * i]) * t,
    points[2 * i + 1] + (points[2 * i + 3] - points[2 * i + 1]) * t,
  ];
}

/** Kawałek łamanej od parametru from do to: końce na odcinkach, a pomiędzy — oryginalne punkty. */
function slice(points, from, to) {
  const piece = pointAt(points, from);
  for (let k = Math.floor(from) + 1; k < to; k += 1) piece.push(points[2 * k], points[2 * k + 1]);
  piece.push(...pointAt(points, to));
  return piece;
}

/**
 * Ściera z kreski część w zasięgu gumki przesuniętej po odcinku drogi.
 * @param {ReadonlyArray<number>} points punkty kreski (K-1): płaska lista [x0, y0, x1, y1, …]
 * @param {readonly [number, number, number, number]} path odcinek drogi gumki [ax, ay, bx, by]
 * @param {number} reach zasięg na osi kreski: promień gumki + pół grubości kreski
 * @returns {number[][] | null} null — kreska nietknięta; inaczej pozostałe kawałki w kolejności kreski
 *   (płaskie listy punktów, każdy z co najmniej dwoma punktami); pusta lista — kreska starta w całości
 */
export function eraseFromStroke(points, path, reach) {
  const [ax, ay, bx, by] = path;
  const count = points.length / 2;
  // Szybkie odrzucenie: kreski daleko od gumki to prawie wszystkie kreski przy każdym ruchu.
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < points.length; i += 2) {
    minX = Math.min(minX, points[i]);
    maxX = Math.max(maxX, points[i]);
    minY = Math.min(minY, points[i + 1]);
    maxY = Math.max(maxY, points[i + 1]);
  }
  if (minX > Math.max(ax, bx) + reach || maxX < Math.min(ax, bx) - reach) return null;
  if (minY > Math.max(ay, by) + reach || maxY < Math.min(ay, by) - reach) return null;

  const rangeOf = (i, r) =>
    count === 1
      ? capsuleRange(points[0], points[1], points[0], points[1], ax, ay, bx, by, r)
      : capsuleRange(points[2 * i], points[2 * i + 1], points[2 * i + 2], points[2 * i + 3], ax, ay, bx, by, r);
  const segments = Math.max(1, count - 1);
  let touched = false;
  for (let i = 0; i < segments && !touched; i += 1) touched = rangeOf(i, reach - TOUCH_MARGIN) !== null;
  if (!touched) return null;
  if (count === 1) return [];

  // Starte przedziały w parametrze całej łamanej (numer odcinka + t), sklejone przez punkty łamanej.
  const erased = [];
  for (let i = 0; i < segments; i += 1) {
    const range = rangeOf(i, reach);
    if (!range) continue;
    const start = i + range[0];
    const end = i + range[1];
    const last = erased.at(-1);
    if (last && start <= last[1] + GAP_EPSILON) last[1] = Math.max(last[1], end);
    else erased.push([start, end]);
  }

  const pieces = [];
  let from = 0;
  for (const [start, end] of erased) {
    if (start > from + GAP_EPSILON) pieces.push(slice(points, from, start));
    from = Math.max(from, end);
  }
  if (count - 1 > from + GAP_EPSILON) pieces.push(slice(points, from, count - 1));
  return pieces;
}

/**
 * Kreski dotknięte gumką przesuniętą po odcinku drogi, z kawałkami, które z nich zostają.
 * @param {ReadonlyArray<{ id: number, points: ReadonlyArray<number>, lineWidth: number }>} strokes kreski K-1
 * @param {readonly [number, number, number, number]} path odcinek drogi gumki [ax, ay, bx, by]
 * @param {number} [radius] promień gumki w jednostkach rysunku
 * @returns {Array<{ id: number, pieces: number[][] }>} w kolejności kresek; pieces jak w eraseFromStroke
 */
export function findErasures(strokes, path, radius = DEFAULT_RADIUS) {
  const found = [];
  for (const stroke of strokes) {
    const pieces = eraseFromStroke(stroke.points, path, radius + stroke.lineWidth / 2);
    if (pieces) found.push({ id: stroke.id, pieces });
  }
  return found;
}

/**
 * @typedef {{ id: number, points: number[], lineWidth: number, role?: string }} StrokeCopy
 *   kopia kreski sprzed starcia — z niej cofnięcie odtwarza kreskę
 */

/**
 * Ściera rysunek gumką przesuniętą po odcinku drogi: każdą dotkniętą kreskę zamienia na jej kawałki
 * (z tą samą grubością i rolą). Gdy kawałki nie mieszczą się w limitach rysunku, kreska znika w całości:
 * gumka ma ścierać zawsze, a limit to 1000 kresek — osiągalny dopiero przy bardzo pociętym rysunku.
 * @param {ReturnType<typeof import('./strokes.js').createDrawing>} drawing
 * @param {readonly [number, number, number, number]} path odcinek drogi gumki [ax, ay, bx, by]
 * @param {number} [radius] promień gumki w jednostkach rysunku
 * @returns {{ removed: StrokeCopy[], added: number[] }} kopie usuniętych kresek i identyfikatory kawałków
 */
export function eraseAlong(drawing, path, radius = DEFAULT_RADIUS) {
  const removed = [];
  const added = [];
  for (const { id, pieces } of findErasures(drawing.strokes, path, radius)) {
    const { points, lineWidth, role } = drawing.getStroke(id);
    const copy = role === undefined ? { id, points: points.slice(), lineWidth } : { id, points: points.slice(), lineWidth, role };
    const ids =
      drawing.replaceStrokes([id], pieces.map((piece) => ({ points: piece, lineWidth, role }))) ??
      drawing.replaceStrokes([id], []);
    removed.push(copy);
    added.push(...ids);
  }
  return { removed, added };
}
