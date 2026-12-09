// Model rysunku — kontrakt K-1 (§3.4). Rysunek to kreski w logicznym układzie współrzędnych kartki,
// a nie w pikselach ekranu (D-14), więc wygląda tak samo u gościa i u hosta. Model nie zna DOM ani sieci:
// u gościa zasila go wejście wskaźnika, u hosta — sieć; płótno, sieć i stworek dowiadują się
// o zmianach z subscribe(), więc żaden czytelnik nie musi znać pozostałych.

import { APP_CONFIG } from '../config/app-config.js';
import { logger } from '../utils/logger.js';

/** Wersja formatu K-1. Migawka w innej wersji jest odrzucana, zamiast być zgadywana. */
export const DRAWING_VERSION = 1;

const { minAspect, maxAspect, shortSide } = APP_CONFIG.sheet;
const { coordinateDecimals, maxStrokes, maxPoints, maxStrokeId, maxRoleLength, defaultLineWidth, minLineWidth, maxLineWidth } =
  APP_CONFIG.drawing;
const SCALE = 10 ** coordinateDecimals;
// Rola to identyfikator w rodzaju „body” albo „eye”. Wąski wzorzec, bo rola przychodzi z sieci,
// a w przyszłym trybie oznaczania może trafić do interfejsu.
const ROLE_PATTERN = /^[a-z][a-z0-9-]*$/;

const round = (value) => Math.round(value * SCALE) / SCALE;
// Punkt spoza kartki (wskaźnik przechwycony poza nią) przylega do krawędzi: w danych jest to,
// co gość widzi na kartce, a host nie dostaje współrzędnych bez ograniczeń.
const clampToSheet = (value, max) => Math.min(max, Math.max(0, round(value)));
const isPlainObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isValidRole = (role) =>
  typeof role === 'string' && role.length <= maxRoleLength && ROLE_PATTERN.test(role);
const isOnSheet = (value, max) => typeof value === 'number' && value >= 0 && value <= max;

/** Grubość kreski, jaką przyjmuje K-1 (jednostki rysunku, w granicach z konfiguracji). @param {unknown} value */
export const isValidLineWidth = (value) => typeof value === 'number' && value >= minLineWidth && value <= maxLineWidth;

/**
 * @typedef {Readonly<{ id: number, points: number[], lineWidth: number, role: string | undefined }>} Stroke
 *   `points` to płaska lista [x0, y0, x1, y1, …] — tylko do odczytu, zmienia ją wyłącznie model;
 *   `lineWidth` — grubość w jednostkach rysunku.
 * @typedef {{ version: number, width: number, height: number,
 *   strokes: Array<{ id: number, points: number[], lineWidth?: number, role?: string }> }} DrawingSnapshot
 *   `lineWidth` model zapisuje zawsze; w migawce z zewnątrz może go nie być (wtedy `defaultLineWidth`).
 * @typedef {{ type: 'stroke-start', id: number }
 *   | { type: 'stroke-points', id: number, from: number }
 *   | { type: 'stroke-end', id: number }
 *   | { type: 'stroke-remove', id: number }
 *   | { type: 'clear' } | { type: 'sheet' } | { type: 'load' }} DrawingChange
 *   `from` w `stroke-points` to numer pierwszego nowego punktu (pary x, y), nie indeks w tablicy.
 */

/**
 * Wymiary kartki w jednostkach logicznych dla wolnego miejsca o podanych wymiarach (w dowolnych
 * jednostkach, np. pikselach CSS). Proporcje są przycięte do granic z konfiguracji, a krótszy bok
 * ma zawsze `shortSide` jednostek.
 * @param {number} availableWidth
 * @param {number} availableHeight
 * @returns {{ width: number, height: number } | null} null, gdy miejsca nie ma (np. ukryty widok)
 */
export function sheetFrame(availableWidth, availableHeight) {
  const valid = Number.isFinite(availableWidth) && Number.isFinite(availableHeight);
  if (!valid || availableWidth <= 0 || availableHeight <= 0) return null;
  const aspect = Math.min(maxAspect, Math.max(minAspect, availableWidth / availableHeight));
  return aspect >= 1
    ? { width: round(shortSide * aspect), height: shortSide }
    : { width: shortSide, height: round(shortSide / aspect) };
}

// Kartka, jaką może dać sheetFrame(): krótszy bok równy shortSide, dłuższy w granicach proporcji.
function isValidFrame(width, height) {
  if (!Number.isFinite(width) || !Number.isFinite(height)) return false;
  if (width >= height) return height === shortSide && width <= round(shortSide * maxAspect);
  return width === shortSide && height <= round(shortSide / minAspect);
}

/**
 * Sprawdza migawkę rysunku (np. odebraną z sieci) bez jej zmieniania.
 * @param {unknown} value
 * @returns {string | null} opis pierwszego problemu albo null, gdy migawka jest poprawna
 */
export function validateSnapshot(value) {
  if (!isPlainObject(value)) return 'rysunek nie jest obiektem';
  if (value.version !== DRAWING_VERSION) return 'nieobsługiwana wersja formatu';
  if (!isValidFrame(value.width, value.height)) return 'nieprawidłowe wymiary kartki';
  const { strokes } = value;
  if (!Array.isArray(strokes)) return 'brak listy kresek';
  if (strokes.length > maxStrokes) return 'za dużo kresek';
  const ids = new Set();
  let total = 0;
  for (const stroke of strokes) {
    if (!isPlainObject(stroke)) return 'kreska nie jest obiektem';
    if (!Number.isInteger(stroke.id) || stroke.id < 1 || stroke.id > maxStrokeId) {
      return 'nieprawidłowy identyfikator kreski';
    }
    if (ids.has(stroke.id)) return 'powtórzony identyfikator kreski';
    ids.add(stroke.id);
    if (stroke.role !== undefined && !isValidRole(stroke.role)) return 'nieprawidłowa rola kreski';
    if (stroke.lineWidth !== undefined && !isValidLineWidth(stroke.lineWidth)) return 'nieprawidłowa grubość kreski';
    const { points } = stroke;
    if (!Array.isArray(points) || points.length === 0 || points.length % 2 !== 0) {
      return 'nieprawidłowa lista punktów';
    }
    // Limit sprawdzany przed przejściem po punktach: ogromna tablica jest odrzucana od razu.
    total += points.length / 2;
    if (total > maxPoints) return 'za dużo punktów';
    for (let i = 0; i < points.length; i += 2) {
      if (!isOnSheet(points[i], value.width) || !isOnSheet(points[i + 1], value.height)) {
        return 'punkt poza kartką';
      }
    }
  }
  return null;
}

/**
 * Tworzy pusty rysunek. Kartka jest kwadratowa, dopóki widok nie dopasuje jej do ekranu (setSheet).
 */
export function createDrawing() {
  let frame = Object.freeze(sheetFrame(1, 1));
  /** @type {Stroke[]} kreski w kolejności rysowania */
  let strokes = [];
  /** @type {Map<number, Stroke>} */
  const byId = new Map();
  let pointCount = 0;
  // Identyfikatory nie wracają po wyczyszczeniu: spóźniona wiadomość o starej kresce nie trafi w nową.
  let nextId = 1;

  /** @type {Set<(change: DrawingChange) => void>} */
  const listeners = new Set();
  // Zdarzenia idą przez kolejkę: słuchacz, który zmienia model w trakcie powiadamiania (np. dopasowuje
  // kartkę po wyczyszczeniu), nie sprawi, że pozostali zobaczą zdarzenia w innej kolejności niż zmiany.
  const pending = [];
  let dispatching = false;

  function emit(change) {
    pending.push(change);
    if (dispatching) return;
    dispatching = true;
    try {
      for (let i = 0; i < pending.length; i += 1) {
        for (const listener of listeners) {
          // Błąd jednego czytelnika (np. sieci) nie może zatrzymać rysowania ani powiadomień pozostałych.
          try {
            listener(pending[i]);
          } catch (error) {
            logger.error('drawing', error);
          }
        }
      }
    } finally {
      pending.length = 0;
      dispatching = false;
    }
  }

  /**
   * Zaczyna kreskę od pierwszego punktu. Kreska z jednym punktem jest poprawna (np. oko-kropka).
   * @param {number} x
   * @param {number} y
   * @param {{ lineWidth?: number, role?: string }} [options] lineWidth — grubość w jednostkach rysunku
   *   (domyślnie `defaultLineWidth`), przycięta do granic z konfiguracji, jak punkt do kartki; role — rola
   *   kreski (D-03), bez niej rolę zgaduje parser stworka
   * @returns {number | null} identyfikator kreski albo null, gdy punkt lub grubość jest nieprawidłowa
   *   (np. NaN z kartki o zerowym rozmiarze), rysunek pełny albo identyfikatory się wyczerpały
   *   (tylko po wczytaniu migawki z identyfikatorem na granicy)
   */
  function beginStroke(x, y, options = {}) {
    // Obiekt, a nie np. sama rola jako trzeci argument (dawne API) — taki błąd ma być widoczny, a nie cichy.
    if (!isPlainObject(options)) throw new TypeError('Opcje kreski muszą być obiektem.');
    const { lineWidth = defaultLineWidth, role } = options;
    if (role !== undefined && !isValidRole(role)) throw new TypeError('Nieprawidłowa rola kreski.');
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(lineWidth)) return null;
    if (strokes.length >= maxStrokes || pointCount >= maxPoints || nextId > maxStrokeId) return null;
    const stroke = Object.freeze({
      id: nextId,
      points: [clampToSheet(x, frame.width), clampToSheet(y, frame.height)],
      lineWidth: Math.min(maxLineWidth, Math.max(minLineWidth, round(lineWidth))),
      role,
    });
    nextId += 1;
    strokes.push(stroke);
    byId.set(stroke.id, stroke);
    pointCount += 1;
    emit({ type: 'stroke-start', id: stroke.id });
    return stroke.id;
  }

  /**
   * Dopisuje punkt do kreski.
   * @returns {boolean} false, gdy kreski nie ma, punkt jest nieprawidłowy lub powtórzony albo rysunek jest pełny
   */
  function addPoint(id, x, y) {
    const stroke = byId.get(id);
    if (!stroke || !Number.isFinite(x) || !Number.isFinite(y) || pointCount >= maxPoints) return false;
    const px = clampToSheet(x, frame.width);
    const py = clampToSheet(y, frame.height);
    const { points } = stroke;
    const length = points.length;
    // Ten sam punkt po zaokrągleniu niczego nie zmienia w rysunku, a kosztowałby pamięć i łącze.
    if (points[length - 2] === px && points[length - 1] === py) return false;
    points.push(px, py);
    pointCount += 1;
    emit({ type: 'stroke-points', id, from: length / 2 });
    return true;
  }

  /**
   * Ogłasza koniec kreski (podniesienie palca). Model nie blokuje potem kreski — to tylko sygnał
   * dla czytelników, np. żeby sieć wysłała resztę punktów od razu, a nie po czasie paczki.
   * @returns {boolean} false, gdy kreski nie ma
   */
  function endStroke(id) {
    if (!byId.has(id)) return false;
    emit({ type: 'stroke-end', id });
    return true;
  }

  /**
   * Usuwa jedną kreskę (u gościa: cofnięcie ostatniej). Po identyfikatorze, a nie „ostatnią”, żeby host
   * usunął dokładnie tę kreskę, którą cofnął gość. Identyfikator nie wraca do użycia.
   * @returns {boolean} false, gdy kreski nie ma
   */
  function removeStroke(id) {
    const stroke = byId.get(id);
    if (!stroke) return false;
    // Szukanie od końca: cofa się zwykle ostatnią kreskę.
    strokes.splice(strokes.lastIndexOf(stroke), 1);
    byId.delete(id);
    pointCount -= stroke.points.length / 2;
    emit({ type: 'stroke-remove', id });
    return true;
  }

  /**
   * Zastępuje kreski nowymi, w całości albo wcale: gumka (E3-10) zamienia kreskę na jej kawałki,
   * a cofnięcie starcia — kawałki z powrotem na kreskę. Zmiana idzie zwykłymi zdarzeniami: `stroke-remove`
   * dla każdej usuwanej kreski, potem dla każdej nowej `stroke-start`, `stroke-points` po jednym punkcie
   * i `stroke-end` — jak przy rysowaniu, więc płótno i sieć (K-2) nie potrzebują niczego nowego. Nowe kreski
   * dostają nowe identyfikatory i trafiają na koniec rysunku (przy jednym kolorze kolejności nie widać).
   * @param {ReadonlyArray<number>} removeIds kreski do usunięcia
   * @param {ReadonlyArray<{ points: ReadonlyArray<number>, lineWidth?: number, role?: string }>} additions nowe
   *   kreski: punkty jak w K-1 (co najmniej jeden; model zaokrągla je, przycina do kartki i pomija powtórzone),
   *   grubość i rola jak w beginStroke
   * @returns {number[] | null} identyfikatory nowych kresek w kolejności `additions` albo null, gdy nic się
   *   nie zmieniło: brak którejś kreski do usunięcia, nieprawidłowy punkt lub grubość albo przekroczony limit
   */
  function replaceStrokes(removeIds, additions) {
    if (!Array.isArray(removeIds) || !Array.isArray(additions)) throw new TypeError('Kreski do zamiany muszą być listami.');
    for (const addition of additions) {
      if (!isPlainObject(addition)) throw new TypeError('Nowa kreska musi być obiektem.');
      const { points, role } = addition;
      if (!Array.isArray(points) || points.length === 0 || points.length % 2 !== 0) {
        throw new TypeError('Nieprawidłowa lista punktów nowej kreski.');
      }
      if (role !== undefined && !isValidRole(role)) throw new TypeError('Nieprawidłowa rola kreski.');
    }
    const removed = new Set(removeIds);
    if (removed.size !== removeIds.length || removeIds.some((id) => !byId.has(id))) return null;
    // Limity sprawdzone z góry dla stanu po zamianie, więc żaden krok niżej nie odmówi w połowie.
    let points = pointCount;
    for (const id of removed) points -= byId.get(id).points.length / 2;
    for (const { points: added, lineWidth = defaultLineWidth } of additions) {
      if (!added.every(Number.isFinite) || !Number.isFinite(lineWidth)) return null;
      points += added.length / 2;
    }
    const strokeCount = strokes.length - removed.size + additions.length;
    if (strokeCount > maxStrokes || points > maxPoints || nextId + additions.length - 1 > maxStrokeId) return null;
    for (const id of removed) removeStroke(id);
    return additions.map(({ points: added, lineWidth, role }) => {
      const id = beginStroke(added[0], added[1], { lineWidth, role });
      for (let i = 2; i < added.length; i += 2) addPoint(id, added[i], added[i + 1]);
      endStroke(id);
      return id;
    });
  }

  /** Usuwa wszystkie kreski; kartka zostaje. @returns {boolean} false, gdy nie było czego czyścić */
  function clear() {
    if (strokes.length === 0) return false;
    strokes = [];
    byId.clear();
    pointCount = 0;
    emit({ type: 'clear' });
    return true;
  }

  /**
   * Zmienia wymiary kartki — tylko pustej, bo pierwsza kreska zamraża proporcje (D-14).
   * @param {{ width: number, height: number }} next wymiary z sheetFrame()
   * @returns {boolean} true, gdy kartka się zmieniła
   */
  function setSheet(next) {
    if (!isValidFrame(next?.width, next?.height)) throw new TypeError('Nieprawidłowe wymiary kartki.');
    if (strokes.length > 0) return false;
    if (next.width === frame.width && next.height === frame.height) return false;
    frame = Object.freeze({ width: next.width, height: next.height });
    emit({ type: 'sheet' });
    return true;
  }

  /** Niezależna kopia rysunku w formacie K-1, gotowa do JSON. @returns {DrawingSnapshot} */
  function snapshot() {
    return {
      version: DRAWING_VERSION,
      width: frame.width,
      height: frame.height,
      strokes: strokes.map(({ id, points, lineWidth, role }) =>
        role === undefined ? { id, points: points.slice(), lineWidth } : { id, points: points.slice(), lineWidth, role },
      ),
    };
  }

  /**
   * Zastępuje cały rysunek migawką (u hosta: pełny rysunek po połączeniu). Model trzyma własne kopie
   * danych. Nieprawidłowa migawka rzuca TypeError i niczego nie zmienia.
   * @param {unknown} value
   */
  function load(value) {
    const problem = validateSnapshot(value);
    if (problem) throw new TypeError(`Nieprawidłowy rysunek: ${problem}.`);
    frame = Object.freeze({ width: value.width, height: value.height });
    strokes = value.strokes.map(({ id, points, lineWidth = defaultLineWidth, role }) =>
      Object.freeze({ id, points: points.slice(), lineWidth, role }),
    );
    byId.clear();
    pointCount = 0;
    for (const stroke of strokes) {
      byId.set(stroke.id, stroke);
      pointCount += stroke.points.length / 2;
      nextId = Math.max(nextId, stroke.id + 1);
    }
    emit({ type: 'load' });
  }

  return {
    get width() {
      return frame.width;
    },
    get height() {
      return frame.height;
    },
    /** Kreski w kolejności rysowania — tylko do odczytu. Nie zapamiętuj tablicy: wyczyszczenie i wczytanie ją podmieniają. */
    get strokes() {
      return strokes;
    },
    get isEmpty() {
      return strokes.length === 0;
    },
    /** @returns {Stroke | undefined} */
    getStroke: (id) => byId.get(id),
    beginStroke,
    addPoint,
    endStroke,
    removeStroke,
    replaceStrokes,
    clear,
    setSheet,
    snapshot,
    load,
    /**
     * Zmiany przychodzą synchronicznie, w kolejności, w jakiej zaszły.
     * @param {(change: DrawingChange) => void} listener
     * @returns {() => void} wypisanie się
     */
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
