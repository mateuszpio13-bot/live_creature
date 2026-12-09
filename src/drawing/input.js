// Wejście na kartce: palec, mysz i pióro jedną ścieżką Pointer Events (§4.2). Przelicza położenie z pikseli
// ekranu na układ logiczny rysunku (K-1) i zapisuje kreski w modelu; samo nic nie rysuje — płótno
// odświeża się z modelu. Rysuje jeden wskaźnik naraz: drugi palec nie zaczyna drugiej, równoległej kreski.
// Z wybraną gumką (E3-10) ten sam ruch zamiast kreski podaje drogę gumki odcinkami (od poprzedniego punktu
// do bieżącego) — przechwycenie, próbkowanie i przerwania działają tak samo jak przy piórze.

import { APP_CONFIG } from '../config/app-config.js';
import { farEnough } from './smoothing.js';

// Kreskę zaczyna tylko główny przycisk: lewy przycisk myszy, dotyk palca albo czubek pióra.
// Prawy przycisk i gumka pióra (button 5) nie rysują.
const MAIN_BUTTON = 0;

// Style niezbędne do rysowania, ustawiane na samym elemencie (jak w canvas.js), żeby wejście działało
// niezależnie od arkuszy CSS — i tylko na kartce, bo reszta strony zachowuje zwykłe gesty (§4.2):
// touch-action: none — przeglądarka nie zabiera palca na przewijanie, powiększanie ani odświeżanie
//   przeciągnięciem w dół; bez tego Chrome po kilku pikselach ruchu anuluje wskaźnik i kreska się urywa;
// user-select: none — długie przytrzymanie palca albo przeciągnięcie myszą nie zaznacza tekstu.
const SURFACE_STYLE = Object.freeze({ touchAction: 'none', userSelect: 'none' });

/**
 * @typedef {{
 *   active: () => boolean,
 *   along: (path: [number, number, number, number], pointerType: string) => void,
 *   end: () => void,
 * }} EraserHandlers
 *   active — czy wybrana jest gumka (czytane przy dotknięciu); along — ruch gumki po odcinku [ax, ay, bx, by]
 *   w jednostkach rysunku (przy dotknięciu oba końce równe), z rodzajem wskaźnika (mouse, touch, pen) —
 *   od niego zależy rozmiar gumki; end — puszczenie albo przerwanie
 */

/**
 * Podpina rysowanie do elementu kartki (płótna wypełniającego kartkę).
 * @param {HTMLElement} element
 * @param {ReturnType<typeof import('./strokes.js').createDrawing>} drawing
 * @param {{ minSpacingPx?: number, lineWidth?: () => number, eraser?: EraserHandlers }} [options]
 *   minSpacingPx — najmniejszy odstęp punktów w pikselach ekranu (smoothing.js); lineWidth — grubość pióra
 *   w jednostkach rysunku, czytana na początku każdej kreski (bez niej kreska ma grubość domyślną modelu);
 *   eraser — gumka (np. historia z history.js); bez niej wejście tylko rysuje
 * @returns {{ destroy: () => void }}
 */
export function attachPointerInput(
  element,
  drawing,
  { minSpacingPx = APP_CONFIG.drawing.minPointSpacingPx, lineWidth, eraser } = {},
) {
  let pointerId = null; // wskaźnik, który teraz rysuje albo ściera
  let pointerType = ''; // jego rodzaj: mouse, touch albo pen
  let strokeId = null; // pióro: rysowana kreska
  let eraserAt = null; // gumka: ostatnie położenie [x, y] w jednostkach rysunku; null — gumka nie ściera
  // Ostatni zapisany punkt w pikselach ekranu — od niego liczy się odstęp przy próbkowaniu.
  let lastX = 0;
  let lastY = 0;

  // Położenie kartki odczytywane przy każdym zdarzeniu: po obrocie ekranu kartka ma inne miejsce
  // i rozmiar, a rysowanie nie zmienia układu strony, więc odczyt nie wymusza przeliczania stylów.
  const toDrawing = (event, rect) => [
    ((event.clientX - rect.left) / rect.width) * drawing.width,
    ((event.clientY - rect.top) / rect.height) * drawing.height,
  ];

  // Następny punkt ruchu: do kreski albo jako dalszy odcinek drogi gumki.
  // @returns {boolean} false, gdy model odrzucił punkt kreski
  function addPoint(event, rect) {
    const [x, y] = toDrawing(event, rect);
    if (eraserAt === null) return drawing.addPoint(strokeId, x, y);
    eraser.along([eraserAt[0], eraserAt[1], x, y], pointerType);
    eraserAt = [x, y];
    return true;
  }

  // Punkt w trakcie ruchu trafia do kreski tylko w odpowiedniej odległości od poprzedniego.
  // Odniesienie przesuwa się dopiero po zapisie: punkt odrzucony przez model (np. powtórzony
  // na krawędzi kartki) nie zabiera miejsca następnym.
  function addSampledPoint(event, rect) {
    if (!farEnough(lastX, lastY, event.clientX, event.clientY, minSpacingPx)) return;
    if (!addPoint(event, rect)) return;
    lastX = event.clientX;
    lastY = event.clientY;
  }

  function finish() {
    pointerId = null;
    if (eraserAt !== null) {
      eraserAt = null;
      eraser.end();
      return;
    }
    const id = strokeId;
    strokeId = null;
    drawing.endStroke(id);
  }

  function onDown(event) {
    if (event.button !== MAIN_BUTTON) return;
    if (pointerId !== null) {
      // Przeglądarka zgubiła puszczenie, gdy znowu „w dół” idzie ten sam wskaźnik (mysz ma stały numer)
      // albo nowy główny wskaźnik tego samego rodzaju — główny palec jest tylko wtedy, gdy żaden inny
      // nie dotyka ekranu, a każde dotknięcie ma nowy numer. Wtedy kończymy starą kreskę: inaczej
      // każde następne dotknięcie byłoby odrzucane jak drugi palec i rysowanie stanęłoby do przeładowania.
      const lost = event.pointerId === pointerId || (event.isPrimary && event.pointerType === pointerType);
      if (!lost) return;
      finish();
    }
    // Zerowy rozmiar kartki daje współrzędne NaN, a model odrzuca je (null) — kreska wtedy nie powstaje.
    // Grubość pióra i wybór gumki czytane tylko tutaj: zmiana w trakcie ruchu dotyczy następnego.
    const [x, y] = toDrawing(event, element.getBoundingClientRect());
    if (eraser?.active()) {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      eraserAt = [x, y];
      eraser.along([x, y, x, y], event.pointerType);
    } else {
      const id = drawing.beginStroke(x, y, lineWidth ? { lineWidth: lineWidth() } : {});
      if (id === null) return;
      strokeId = id;
    }
    pointerId = event.pointerId;
    pointerType = event.pointerType;
    lastX = event.clientX;
    lastY = event.clientY;
    // Przechwycenie: ruch poza kartką nadal trafia tutaj, więc kreska nie urywa się na krawędzi,
    // a jej koniec przylega do brzegu (model). Wskaźnik mógł już zniknąć — wtedy rzuca wyjątek,
    // a kreskę skończy puszczenie albo następne „w dół” (wyżej).
    try {
      element.setPointerCapture(event.pointerId);
    } catch {
      /* bez przechwycenia kreska i tak działa w obrębie kartki */
    }
  }

  function onMove(event) {
    if (event.pointerId !== pointerId) return;
    const rect = element.getBoundingClientRect();
    // Przeglądarka łączy szybkie ruchy w jedno zdarzenie na klatkę; punkty pośrednie z getCoalescedEvents
    // trzymają kształt szybkiej kreski. Zdarzenia syntetyczne zwracają pustą listę — wtedy samo zdarzenie.
    const coalesced = event.getCoalescedEvents?.() ?? [];
    if (coalesced.length === 0) addSampledPoint(event, rect);
    for (let i = 0; i < coalesced.length; i += 1) addSampledPoint(coalesced[i], rect);
  }

  // Punkt puszczenia zapisujemy zawsze, nawet tuż przy poprzednim: kreska (i starcie) kończy się dokładnie pod palcem.
  function onUp(event) {
    if (event.pointerId !== pointerId) return;
    addPoint(event, element.getBoundingClientRect());
    finish();
  }

  // Anulowanie (przeglądarka przejęła wskaźnik, np. gest systemu albo odrzucenie dłoni) i utrata
  // przechwycenia w trakcie kreski: narysowana (albo starta) część zostaje, bo gość ją widział. Położenie w zdarzeniu
  // anulowania bywa zerowe, więc go nie dopisujemy. Po zwykłym puszczeniu kreska jest już skończona.
  function onInterrupt(event) {
    if (event.pointerId === pointerId) finish();
  }

  // Menu kontekstowe: na telefonie otwiera je przytrzymanie palca w miejscu (pauza w trakcie kreski),
  // a otwarte menu anuluje wskaźnik. Na kartce menu niczego nie daje, więc jest wyłączone.
  const onContextMenu = (event) => event.preventDefault();

  // Sam touch-action: none nie wystarcza: rozpoznawanie gestów w Chrome i tak bierze szybką kreskę
  // za przewijanie z rozpędem, a następne stuknięcie (np. w „Cofnij”) za zatrzymanie rozpędu —
  // bez kliknięcia. Odrzucony touchstart wyłącza gesty przeglądarki dla całego dotyku na kartce;
  // zdarzenia wskaźnika, z których powstaje kreska, przychodzą dalej. Wymaga nasłuchu niepasywnego.
  const onTouchStart = (event) => event.preventDefault();

  const previousStyle = {};
  for (const [name, value] of Object.entries(SURFACE_STYLE)) {
    previousStyle[name] = element.style[name];
    element.style[name] = value;
  }
  element.addEventListener('pointerdown', onDown);
  element.addEventListener('pointermove', onMove);
  element.addEventListener('pointerup', onUp);
  element.addEventListener('pointercancel', onInterrupt);
  element.addEventListener('lostpointercapture', onInterrupt);
  element.addEventListener('contextmenu', onContextMenu);
  element.addEventListener('touchstart', onTouchStart, { passive: false });

  return {
    destroy() {
      Object.assign(element.style, previousStyle);
      element.removeEventListener('pointerdown', onDown);
      element.removeEventListener('pointermove', onMove);
      element.removeEventListener('pointerup', onUp);
      element.removeEventListener('pointercancel', onInterrupt);
      element.removeEventListener('lostpointercapture', onInterrupt);
      element.removeEventListener('contextmenu', onContextMenu);
      element.removeEventListener('touchstart', onTouchStart);
      if (pointerId === null) return;
      try {
        element.releasePointerCapture(pointerId);
      } catch {
        /* przechwycenie już wygasło */
      }
      finish();
    },
  };
}
