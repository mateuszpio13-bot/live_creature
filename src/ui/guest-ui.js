// Widok gościa: pasek statusu z przełącznikiem pełnego ekranu, kartka do rysowania, pióro i przyciski
// poprawiania — razem na ekranie telefonu.
// Pusta kartka przyjmuje proporcje wolnego miejsca w bieżącej orientacji; pierwsza kreska je zamraża
// aż do wyczyszczenia (D-14) — potem obrót telefonu tylko zmniejsza kartkę, nie zmienia jej kształtu.
// Po OŻYW u hosta (E6-06, D-02) w miejscu kartki staje lustro stworka hosta, a pasek narzędzi ma tylko
// „Rysuj dalej”, który wraca do kartki. Lustrem zarządza app.js — widok daje mu kontener i mówi, kiedy
// lustro widać. Gdy host odda stery (E6-07, D-21), przy lustrze pojawiają się przyciski zachowań
// i szturchnięcia, a widok zgłasza stuknięcia i palec na lustrze — co z nich idzie do hosta, decyduje app.js.

import { APP_CONFIG } from '../config/app-config.js';
import { createCanvas, drawStrokes } from '../drawing/canvas.js';
import { createHistory } from '../drawing/history.js';
import { attachPointerInput } from '../drawing/input.js';
import { sheetFrame } from '../drawing/strokes.js';
import { logger } from '../utils/logger.js';
import { createConfirmDialog } from './confirm-dialog.js';
import { behaviorLabel, createModeButton, POKE_MODES, pressMode } from './mode-buttons.js';
import { createNotice, createStatusIndicator } from './status-ui.js';

// Nazwy rozmiarów pióra z APP_CONFIG.drawing.penLineWidths — dla czytnika ekranu i w podpowiedzi myszy.
const PEN_LABELS = Object.freeze({ thin: 'Cienkie pióro', medium: 'Średnie pióro', thick: 'Grube pióro' });
const ERASER_LABEL = 'Gumka';
// Przełącznik ma stałą nazwę, a stan podaje aria-pressed — ikona pokazuje, co zrobi kliknięcie.
const FULLSCREEN_LABEL = 'Pełny ekran';

/**
 * @param {HTMLElement} container
 * @param {{
 *   roomCode: string,
 *   drawing: ReturnType<typeof import('../drawing/strokes.js').createDrawing>,
 *   behaviors?: ReadonlyArray<string>,
 *   onCreatureShown?: (shown: boolean) => void,
 *   onBehavior?: (name: string) => void,
 *   onPoke?: (clientX: number, clientY: number, mode: 'push' | 'spring') => void,
 *   onPoint?: (clientX: number, clientY: number) => void,
 *   onPointGone?: () => void,
 * }} options
 *   drawing — model rysunku (K-1), który tworzy app.js; behaviors — nazwy zachowań stworka w kolejności
 *   przycisków sterów (z silnika, K-3); onCreatureShown — lustro stworka pojawiło się albo zniknęło (app.js
 *   uruchamia wtedy albo zatrzymuje jego pętlę); onBehavior — kliknięcie przycisku zachowania w sterach;
 *   onPoke — stuknięcie w lustro (piksele CSS okna i tryb szturchnięcia wybrany w sterach); onPoint — punkt
 *   wskazany palcem lub kursorem nad lustrem; onPointGone — wskazanego punktu już nie ma. Stuknięcia i punkt
 *   widok zgłasza zawsze — app.js wysyła je hostowi tylko przy sterach
 * @returns {{
 *   setStatus: (state: string) => void,
 *   showNotice: ReturnType<typeof createNotice>['show'],
 *   hideNotice: () => void,
 *   creatureMount: HTMLElement,
 *   showCreature: () => void,
 *   showSheet: () => void,
 *   setCreatureBehavior: (name: string) => void,
 *   setControl: (granted: boolean) => void,
 *   destroy: () => void,
 * }} komunikat o połączeniu stoi nad kartką i nie blokuje rysowania — rysunek czeka na połączenie;
 *   w trakcie kreski zmiana komunikatu czeka na jej koniec. creatureMount — kontener sceny lustra (K-3);
 *   showCreature — lustro zamiast kartki, w trakcie kreski albo starcia dopiero po jego końcu; showSheet —
 *   kartka od razu (odwołuje czekające lustro); setCreatureBehavior — tryb stworka hosta (atrybut
 *   data-behavior pola lustra i wciśnięty przycisk sterów); setControl — stery od hosta (E6-07): przyciski
 *   sterów widać przy sterach i przy stworku
 */
export function createGuestView(
  container,
  { roomCode, drawing, behaviors = [], onCreatureShown, onBehavior, onPoke, onPoint, onPointGone },
) {
  const view = document.createElement('section');
  view.className = 'guest';
  view.setAttribute('aria-label', 'Widok gościa');
  view.innerHTML = `
    <header class="guest__bar">
      <p class="guest__room">Pokój <strong class="guest__code"></strong></p>
      <button type="button" class="button button--small guest__fullscreen" aria-pressed="false"
        aria-label="${FULLSCREEN_LABEL}" title="${FULLSCREEN_LABEL}" hidden>
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"
          stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path class="fullscreen-enter" d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" />
          <path class="fullscreen-exit" d="M9 4v5H4M15 4v5h5M20 15h-5v5M4 15h5v5" />
        </svg>
      </button>
      <div class="guest__status"></div>
    </header>
    <div class="guest__stage">
      <div class="guest__sheet">
        <p class="guest__hint">Narysuj tu stworka</p>
      </div>
      <div class="guest__creature" hidden></div>
    </div>
    <div class="guest__steer" role="group" aria-label="Stery stworka" hidden>
      <div class="guest__steer-group" role="group" aria-labelledby="guest-behavior-label">
        <span id="guest-behavior-label" class="guest__steer-label">Zachowanie</span>
        <div class="guest__steer-buttons guest__behavior"></div>
      </div>
      <div class="guest__steer-group" role="group" aria-labelledby="guest-poke-label">
        <span id="guest-poke-label" class="guest__steer-label">Szturchnięcie</span>
        <div class="guest__steer-buttons guest__poke"></div>
      </div>
    </div>
    <p class="visually-hidden guest__steer-news" role="status"></p>
    <div class="guest__tools" role="toolbar" aria-label="Rysunek">
      <div class="pens" role="group" aria-label="Pióro i gumka"></div>
      <button type="button" class="button guest__undo" disabled>Cofnij</button>
      <button type="button" class="button guest__clear" disabled>Wyczyść</button>
      <button type="button" class="button button--primary guest__draw" hidden>Rysuj dalej</button>
    </div>`;
  // Kod pochodzi z adresu, więc trafia na stronę wyłącznie jako tekst.
  view.querySelector('.guest__code').textContent = roomCode;
  const status = createStatusIndicator('guest');
  view.querySelector('.guest__status').append(status.element);
  const notice = createNotice();
  notice.element.classList.add('guest__notice');
  view.querySelector('.guest__bar').after(notice.element);
  container.append(view);

  // Pełny ekran (E3-11, decyzja użytkownika): chowa pasek adresu i paski systemu, więc kartka ma więcej
  // miejsca — głównie na telefonie (pusta kartka sama się do niego dopasuje, D-14). Cała strona, a nie sam
  // widok, żeby okno potwierdzenia też było widać. Stan przycisku idzie za przeglądarką, bo pełny ekran
  // kończy też gest „wstecz” i klawisz Esc. Gdzie strona nie dostanie pełnego ekranu (Safari na iPhonie,
  // ramka bez zgody), przycisku nie ma.
  const fullscreenButton = view.querySelector('.guest__fullscreen');
  fullscreenButton.hidden = !document.fullscreenEnabled;
  const showFullscreen = () =>
    fullscreenButton.setAttribute('aria-pressed', String(Boolean(document.fullscreenElement)));
  // Odmowa przeglądarki zostawia zwykły widok — rysowaniu to nie szkodzi, wystarczy ślad w logu.
  const fullscreenFailed = (error) => logger.warn('fullscreen', error);
  fullscreenButton.addEventListener('click', () => {
    const change = document.fullscreenElement
      ? document.exitFullscreen()
      : document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    change.catch(fullscreenFailed);
  });
  document.addEventListener('fullscreenchange', showFullscreen);
  showFullscreen();

  // Kolor tuszu z motywu (--ink w base.css), żeby kreski i podpowiedź miały jedno źródło koloru.
  const strokeStyle = {
    color: getComputedStyle(view).getPropertyValue('--ink').trim(),
  };
  const sheet = createCanvas(view.querySelector('.guest__sheet'), {
    label: 'Kartka do rysowania',
    draw: (ctx, size) => drawStrokes(ctx, drawing, size, strokeStyle),
  });
  // Historia dla „Cofnij” — przed słuchaczem rysunku niżej, bo ten czyta canUndo (history.js).
  const history = createHistory(drawing);

  // Pióro: trzy grubości w jednostkach rysunku (E3-09), i gumka (E3-10) — jeden przełącznik, wybrane jest
  // zawsze dokładnie jedno. Wejście czyta wybór na początku kreski, więc zmiana dotyczy następnej kreski.
  // Wzór na przycisku pokazuje kolejność grubości, a nie dokładną grubość — ta zależy od wielkości kartki.
  const { penLineWidths, defaultPen, eraserRadius } = APP_CONFIG.drawing;
  let penWidth = penLineWidths[defaultPen];
  let eraserChosen = false;
  const toolButton = (name, label, icon, choose) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'pen';
    button.dataset.pen = name;
    button.title = label;
    button.setAttribute('aria-label', label);
    button.setAttribute('aria-pressed', String(name === defaultPen));
    button.append(icon);
    button.addEventListener('click', () => {
      choose();
      for (const other of toolButtons) other.setAttribute('aria-pressed', String(other === button));
    });
    return button;
  };
  const toolButtons = Object.entries(penLineWidths).map(([name, width]) => {
    const sample = document.createElement('span');
    sample.className = 'pen__sample';
    sample.style.setProperty('--pen-width', String(width));
    return toolButton(name, PEN_LABELS[name], sample, () => {
      penWidth = width;
      eraserChosen = false;
      hideRing();
    });
  });
  const eraserIcon = document.createElement('span');
  eraserIcon.className = 'pen__eraser';
  toolButtons.push(toolButton('eraser', ERASER_LABEL, eraserIcon, () => (eraserChosen = true)));
  view.querySelector('.pens').append(...toolButtons);

  // Rozmiar gumki zależy od wskaźnika (decyzja użytkownika po teście E3-10): palcem większa, myszą i rysikiem
  // dwa razy mniejsza. Nieznany rodzaj wskaźnika — jak palec.
  const eraserRadiusFor = (pointerType) =>
    Object.hasOwn(eraserRadius, pointerType) ? eraserRadius[pointerType] : eraserRadius.touch;

  // Zasięg gumki: koło nad kartką pod wskaźnikiem — tusz w środku znika. Myszą widać je już przy najechaniu,
  // palcem w trakcie ścierania. Rozmiar w jednostkach rysunku, więc na ekranie zależy od wielkości kartki.
  const ring = document.createElement('div');
  ring.className = 'eraser-ring';
  ring.hidden = true;
  view.querySelector('.guest__sheet').append(ring);
  let ringSize = 0;
  const showRing = (event) => {
    if (!eraserChosen) return;
    const rect = sheet.canvas.getBoundingClientRect();
    const size = (2 * eraserRadiusFor(event.pointerType) * rect.width) / drawing.width;
    if (size !== ringSize) {
      ringSize = size;
      ring.style.width = `${size}px`;
      ring.style.height = `${size}px`;
    }
    ring.style.transform = `translate(${event.clientX - rect.left - size / 2}px, ${event.clientY - rect.top - size / 2}px)`;
    if (ring.hidden) ring.hidden = false;
  };
  function hideRing() {
    if (!ring.hidden) ring.hidden = true;
  }
  const ringEvents = [
    ['pointerdown', showRing],
    ['pointermove', showRing],
    ['pointerleave', hideRing],
    ['pointercancel', hideRing],
  ];
  for (const [type, listener] of ringEvents) sheet.canvas.addEventListener(type, listener);

  // Ścieranie idzie przez historię (jedno starcie — jedna czynność dla „Cofnij”). W jego trakcie komunikat
  // czeka jak w trakcie kreski (niżej): kartka nie może się przesunąć pod palcem.
  let erasingNow = false;
  const input = attachPointerInput(sheet.canvas, drawing, {
    lineWidth: () => penWidth,
    eraser: {
      active: () => eraserChosen,
      along: (path, pointerType) => {
        erasingNow = true;
        history.eraseAlong(path, eraserRadiusFor(pointerType));
      },
      end: () => {
        erasingNow = false;
        history.endErase();
        afterGesture();
      },
    },
  });
  const hint = view.querySelector('.guest__hint');

  // Kształt kartki na ekranie zawsze wynika z modelu: CSS wpisuje ją w wolne miejsce z tymi proporcjami.
  const showSheetShape = () =>
    view.style.setProperty('--sheet-aspect', String(drawing.width / drawing.height));

  // Wolne miejsce na kartkę (obszar treści sceny) — zapamiętane, bo po wyczyszczeniu rysunku
  // kartka dopasowuje się od nowa, a obserwator nie zgłosi rozmiaru, który się nie zmienił.
  const stage = view.querySelector('.guest__stage');
  let stageWidth = 0;
  let stageHeight = 0;
  // Kartka pusta, ale z czynnością do cofnięcia (gumka starła wszystko) czeka: cofnięcie przywróci
  // kreski, a te pasują tylko do obecnej kartki.
  const fitSheet = () => {
    const frame = drawing.isEmpty && !history.canUndo ? sheetFrame(stageWidth, stageHeight) : null;
    if (frame) drawing.setSheet(frame);
  };
  // Scena ma rozmiar z siatki widoku, a nie z kartki, więc dopasowanie kartki nie zmienia sceny (bez pętli).
  const stageObserver = new ResizeObserver(([entry]) => {
    stageWidth = entry.contentRect.width;
    stageHeight = entry.contentRect.height;
    fitSheet();
  });
  stageObserver.observe(stage);

  // Poprawianie pomyłek: „Cofnij” cofa ostatnią czynność — kreskę albo starcie gumką (kolejne naciśnięcia —
  // kolejne czynności), „Wyczyść” usuwa wszystko, ale dopiero po potwierdzeniu, bo tego nie da się cofnąć.
  const undoButton = view.querySelector('.guest__undo');
  const clearButton = view.querySelector('.guest__clear');
  const confirmClear = createConfirmDialog(view, {
    title: 'Wyczyścić cały rysunek?',
    message: 'Wszystkie kreski znikną i nie da się ich przywrócić.',
    confirmLabel: 'Wyczyść',
  });
  undoButton.addEventListener('click', () => history.undo());
  clearButton.addEventListener('click', async () => {
    if (await confirmClear.ask()) drawing.clear();
  });

  // Stworek hosta w miejscu kartki (E6-06): kartka i lustro dzielą scenę, widać jedno z nich. Pióro, gumka,
  // Cofnij i Wyczyść mają sens tylko przy kartce, „Rysuj dalej” — tylko przy stworku. Lustro, które przyszło
  // w trakcie kreski albo starcia, czeka na jego koniec (afterGesture niżej): kartka nie może zniknąć spod
  // palca w pół kreski.
  const sheetBox = view.querySelector('.guest__sheet');
  const creatureMount = view.querySelector('.guest__creature');
  const drawButton = view.querySelector('.guest__draw');
  const drawingTools = [view.querySelector('.pens'), undoButton, clearButton];
  let creatureShown = false;
  let creatureWaiting = false;
  // Fokus na schowanym przycisku spadłby na <body>, a czytnik ekranu zgubiłby miejsce — przechodzi
  // na główny przycisk widoku: „Rysuj dalej” przy stworku albo wybrane pióro przy kartce.
  const keepFocus = (focused) => {
    if (!view.contains(focused) || !focused.closest('[hidden]')) return;
    const pen = toolButtons.find((button) => button.getAttribute('aria-pressed') === 'true');
    (creatureShown ? drawButton : pen).focus();
  };
  const setCreatureShown = (shown) => {
    creatureWaiting = false;
    if (shown === creatureShown) return;
    creatureShown = shown;
    const focused = document.activeElement;
    sheetBox.hidden = shown;
    creatureMount.hidden = !shown;
    drawButton.hidden = !shown;
    for (const tool of drawingTools) tool.hidden = shown;
    showSteer();
    keepFocus(focused);
    onCreatureShown?.(shown);
  };
  const showSheetAgain = () => setCreatureShown(false);
  drawButton.addEventListener('click', showSheetAgain);

  // Stery od hosta (E6-07, D-21): przyciski zachowań i szturchnięcia przy lustrze, widoczne tylko przy sterach
  // i przy stworku — przed oddaniem sterów gość ich nie widzi (niespodzianka). W pionie stoją między lustrem
  // a „Rysuj dalej”, w poziomie obok lustra (klasa guest--steer przestawia siatkę, guest.css). Wciśnięte
  // zachowanie to tryb stworka hosta (setCreatureBehavior), więc kliknięcie tylko prosi app.js o zmianę;
  // tryb szturchnięcia należy do gościa jak pióro i idzie z każdym stuknięciem.
  const steerPanel = view.querySelector('.guest__steer');
  const steerNews = view.querySelector('.guest__steer-news');
  const behaviorButtons = behaviors.map((name) =>
    createModeButton({ className: 'guest__behavior-mode', key: 'behavior', value: name, label: behaviorLabel(name) }),
  );
  view.querySelector('.guest__behavior').append(...behaviorButtons);
  const onBehaviorClick = (event) => onBehavior?.(event.currentTarget.dataset.behavior);
  for (const button of behaviorButtons) button.addEventListener('click', onBehaviorClick);
  let pokeMode = POKE_MODES[0].mode;
  const pokeButtons = POKE_MODES.map(({ mode, label }) =>
    createModeButton({ className: 'guest__poke-mode', key: 'mode', value: mode, label, pressed: mode === pokeMode }),
  );
  view.querySelector('.guest__poke').append(...pokeButtons);
  const onPokeMode = (event) => {
    pokeMode = event.currentTarget.dataset.mode;
    pressMode(pokeButtons, 'mode', pokeMode);
  };
  for (const button of pokeButtons) button.addEventListener('click', onPokeMode);
  let steerGranted = false;
  function showSteer() {
    const visible = steerGranted && creatureShown;
    steerPanel.hidden = !visible;
    view.classList.toggle('guest--steer', visible);
  }

  // Stuknięcie i palec na lustrze (E6-07): widok podaje tylko miejsce na ekranie i tryb szturchnięcia —
  // punkt rysunku liczy lustro, a trafienie silnik hosta. Jak u hosta (host-ui.js): wciśnięcie głównym
  // przyciskiem szturcha, główny wskaźnik wskazuje punkt (podążanie), a zejście z pola, oderwanie palca
  // (po pointerup dotyku przychodzi pointerleave) i przerwany dotyk go kasują.
  const onMirrorPoke = (event) => {
    if (event.button === 0) onPoke?.(event.clientX, event.clientY, pokeMode);
  };
  const onMirrorPoint = (event) => {
    if (event.isPrimary) onPoint?.(event.clientX, event.clientY);
  };
  const onMirrorPointGone = (event) => {
    if (event.isPrimary) onPointGone?.();
  };
  const mirrorEvents = [
    ['pointerdown', onMirrorPoke],
    ['pointerdown', onMirrorPoint],
    ['pointermove', onMirrorPoint],
    ['pointerleave', onMirrorPointGone],
    ['pointercancel', onMirrorPointGone],
  ];
  for (const [type, listener] of mirrorEvents) creatureMount.addEventListener(type, listener);
  // Jak na kartce (drawing/input.js): przytrzymany palec nie otwiera menu kontekstowego, które anulowałoby
  // wskaźnik (punkt „chodź tu” by przepadł), a odrzucony touchstart wyłącza gesty przeglądarki na lustrze —
  // sam touch-action: none nie wystarcza: Chrome bierze szybkie przeciągnięcie za przewijanie z rozpędem,
  // a następne stuknięcie (np. w przycisk sterów) za zatrzymanie rozpędu, bez kliknięcia. Zdarzenia
  // wskaźnika przychodzą dalej. Odrzucenie wymaga nasłuchu niepasywnego.
  const preventDefault = (event) => event.preventDefault();
  creatureMount.addEventListener('contextmenu', preventDefault);
  creatureMount.addEventListener('touchstart', preventDefault, { passive: false });

  // Pusta kartka: podpowiedź widoczna, „Wyczyść” wyłączone; „Cofnij” — gdy nie ma czego cofnąć (po starciu
  // wszystkiego kartka jest pusta, a „Cofnij” działa). Atrybuty zmieniane tylko przy zmianie stanu —
  // inaczej każde zdarzenie wskaźnika przeliczałoby style strony.
  let shownEmpty = null;
  let shownUndo = null;
  const showButtons = () => {
    const empty = drawing.isEmpty;
    if (empty !== shownEmpty) {
      shownEmpty = empty;
      hint.hidden = !empty;
      clearButton.disabled = empty;
    }
    const { canUndo } = history;
    if (canUndo !== shownUndo) {
      shownUndo = canUndo;
      undoButton.disabled = !canUndo;
    }
  };

  // Komunikat ma własny rząd nad kartką, więc jego pojawienie się i zniknięcie przesuwa kartkę. W trakcie
  // kreski kartka przesunęłaby się pod palcem i kreska by „skoczyła” — dlatego zmiana czeka na jej koniec
  // (albo na koniec starcia). Czeka tylko najnowsza: liczy się ostatni stan połączenia, a nie droga do niego.
  let strokeInProgress = null;
  let waitingNotice; // undefined — nic nie czeka; null — ukryć; obiekt — pokazać
  const busy = () => strokeInProgress !== null || erasingNow;
  const applyNotice = (content) => (content ? notice.show(content) : notice.hide());
  const setNotice = (content) => {
    if (busy()) waitingNotice = content;
    else applyNotice(content);
  };
  function flushNotice() {
    if (busy() || waitingNotice === undefined) return;
    applyNotice(waitingNotice);
    waitingNotice = undefined;
  }
  // Koniec kreski albo starcia: wchodzi to, co na niego czekało — komunikat i lustro stworka.
  function afterGesture() {
    flushNotice();
    if (creatureWaiting && !busy()) setCreatureShown(true);
  }
  const strokeFinished = (change) =>
    change.type === 'clear' ||
    change.type === 'load' ||
    ((change.type === 'stroke-end' || change.type === 'stroke-remove') && change.id === strokeInProgress);

  const unsubscribe = drawing.subscribe((change) => {
    if (change.type === 'stroke-start') {
      strokeInProgress = change.id;
    } else if (strokeInProgress !== null && strokeFinished(change)) {
      // Wyczyszczona albo usunięta kreska nie dostanie już „stroke-end”, więc to też jej koniec.
      // Kawałki po gumce też są kreskami (start i koniec od razu) — w trakcie starcia komunikat dalej czeka.
      strokeInProgress = null;
      afterGesture();
    }
    if (change.type === 'sheet' || change.type === 'load') showSheetShape();
    if (change.type === 'clear' || change.type === 'load') fitSheet();
    showButtons();
    sheet.requestRedraw();
  });
  // Po cofnięciu ostatniej kreski kartka jest znowu pusta, więc znowu dopasowuje się do ekranu (D-14).
  // Historia powiadamia po zakończonym cofnięciu — w jego trakcie kartka bywa pusta tylko na chwilę.
  const unsubscribeHistory = history.subscribe(() => {
    fitSheet();
    showButtons();
  });
  showSheetShape();
  showButtons();

  return {
    setStatus: status.set,
    showNotice: (content) => setNotice(content),
    hideNotice: () => setNotice(null),
    creatureMount,
    showCreature() {
      if (busy()) creatureWaiting = true;
      else setCreatureShown(true);
    },
    showSheet: () => setCreatureShown(false),
    setCreatureBehavior(name) {
      creatureMount.dataset.behavior = name;
      pressMode(behaviorButtons, 'behavior', name);
    },
    // Zmiana sterów ma też zapowiedź dla czytnika ekranu: przyciski pojawiają się nagle (niespodzianka)
    // i równie nagle znikają.
    setControl(granted) {
      if (granted === steerGranted) return;
      steerGranted = granted;
      const focused = document.activeElement;
      showSteer();
      keepFocus(focused);
      steerNews.textContent = granted
        ? 'Host oddał ci stery: wybierz zachowanie albo stuknij stworka.'
        : 'Stery wróciły do hosta.';
    },
    destroy() {
      drawButton.removeEventListener('click', showSheetAgain);
      for (const button of behaviorButtons) button.removeEventListener('click', onBehaviorClick);
      for (const button of pokeButtons) button.removeEventListener('click', onPokeMode);
      for (const [type, listener] of mirrorEvents) creatureMount.removeEventListener(type, listener);
      creatureMount.removeEventListener('contextmenu', preventDefault);
      creatureMount.removeEventListener('touchstart', preventDefault);
      document.removeEventListener('fullscreenchange', showFullscreen);
      // Pełny ekran należy do widoku gościa — następny ekran zaczyna w zwykłym oknie.
      if (document.fullscreenElement) document.exitFullscreen().catch(fullscreenFailed);
      for (const [type, listener] of ringEvents) sheet.canvas.removeEventListener(type, listener);
      unsubscribe();
      unsubscribeHistory();
      confirmClear.destroy();
      input.destroy();
      history.destroy();
      stageObserver.disconnect();
      sheet.destroy();
      view.remove();
    },
  };
}
