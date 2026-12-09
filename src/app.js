// Punkt wejścia aplikacji: inicjalizacja, łączenie modułów i cykl życia widoków.
// Nie zawiera fizyki ani szczegółów protokołu (§3.3). Nic nie robi przy imporcie —
// startuje dopiero po wywołaniu startApp() z index.html. Jako punkt wejścia dotyka przeglądarki
// wprost: adresu strony, kontenera aplikacji i globalnych błędów (§4.1).

import { logger } from './utils/logger.js';
import { guestSearch, roomCodeFromSearch } from './network/room-code.js';
import { createDrawing } from './drawing/strokes.js';
import { createStartView } from './ui/start-ui.js';
import { createHostView } from './ui/host-ui.js';
import { createGuestView } from './ui/guest-ui.js';
import { createStatusDemo } from './ui/status-ui.js';

// Atrapa stanów połączenia (E1-06): `?demo` w adresie pokazuje przyciski przełączające stany.
// Do usunięcia razem z createStatusDemo, gdy stany będzie podawać sieć (E3-04).
const DEMO_PARAM = 'demo';

// Widok hosta ma własny wpis w historii (ten sam adres, inny stan): „Wstecz” wraca z niego
// do ekranu startowego, zamiast wyrzucać ze strony.
const HOST_HISTORY_STATE = 'host';

/**
 * Uruchamia aplikację w podanym kontenerze.
 * @param {HTMLElement} root
 */
export function startApp(root) {
  watchGlobalErrors();
  root.replaceChildren();

  const statusDemo = new URLSearchParams(window.location.search).has(DEMO_PARAM);
  let current = null;
  let demo = null;
  // Jeden widok naraz: poprzedni sprząta swoje elementy i nasłuchiwacze, zanim powstanie następny.
  const show = (createView, role) => {
    demo?.destroy();
    current?.destroy();
    current = createView();
    demo = statusDemo && role ? createStatusDemo(root, role, (state) => current.setStatus(state)) : null;
  };

  // Rysunek tworzy aplikacja, a widok tylko go dostaje: w etapie 3 ten sam model dostanie tutaj także sieć.
  const showGuest = (roomCode) => {
    const drawing = createDrawing();
    show(() => createGuestView(root, { roomCode, drawing }), 'guest');
  };
  const showHost = () => {
    show(() => createHostView(root), 'host');
    // Przycisk z fokusem zniknął razem z ekranem startowym — fokus przechodzi na nowy widok,
    // inaczej spadłby na <body>, a czytnik ekranu nie zauważyłby zmiany.
    current.focus();
  };
  const showStart = () =>
    show(() =>
      createStartView(root, {
        onCreateRoom: () => {
          window.history.pushState({ view: HOST_HISTORY_STATE }, '');
          showHost();
        },
        // Gość z wpisanym kodem ląduje pod tym samym adresem co z linku: jedna ścieżka wejścia,
        // a odświeżenie strony zostawia go w pokoju.
        onJoin: (code) => window.location.assign(guestSearch(code)),
      }),
    );

  // `?room=KOD` to gość; wpis historii z „Utwórz pokój” — host (własnego adresu nie ma);
  // poza tym ekran startowy. Ta sama decyzja zapada przy starcie, odświeżeniu i „Wstecz”/„Dalej”.
  const route = () => {
    const roomCode = roomCodeFromSearch(window.location.search);
    if (roomCode) showGuest(roomCode);
    else if (window.history.state?.view === HOST_HISTORY_STATE) showHost();
    else showStart();
  };
  window.addEventListener('popstate', route);
  route();
}

// Nieobsłużone błędy z dowolnego modułu trafiają do loggera zamiast ginąć w konsoli bez kontekstu.
function watchGlobalErrors() {
  window.addEventListener('error', (event) => logger.error('window', event.error ?? event.message));
  window.addEventListener('unhandledrejection', (event) => logger.error('promise', event.reason));
}
