// Punkt wejścia aplikacji: inicjalizacja, łączenie modułów i cykl życia widoków.
// Nie zawiera fizyki ani szczegółów protokołu (§3.3). Nic nie robi przy imporcie —
// startuje dopiero po wywołaniu startApp() z index.html. Jako punkt wejścia dotyka przeglądarki
// wprost: adresu strony, historii, pamięci karty (sessionStorage) i globalnych błędów (§4.1).

import { logger } from './utils/logger.js';
import {
  createGuestId,
  createGuestSession,
  createHostSession,
  guestSearch,
  guestUrl,
  isValidGuestId,
  isValidRoomCode,
  roomCodeFromInput,
  roomCodeFromSearch,
} from './network/network.js';
import { createDrawing } from './drawing/strokes.js';
import { createStartView } from './ui/start-ui.js';
import { createHostView } from './ui/host-ui.js';
import { createGuestView } from './ui/guest-ui.js';
import { connectionNotice } from './ui/status-ui.js';

// Widok hosta ma własny wpis w historii (ten sam adres, inny stan): „Wstecz” wraca z niego
// do ekranu startowego, zamiast wyrzucać ze strony.
const HOST_HISTORY_STATE = 'host';

// Identyfikator gościa w pamięci karty: ta sama karta po odświeżeniu to ten sam gość, więc host podmienia
// jego połączenie, zamiast odmawiać (D-01); nowa karta to nowy gość.
const GUEST_ID_KEY = 'live-creature.guestId';

/**
 * Uruchamia aplikację w podanym kontenerze.
 * @param {HTMLElement} root
 */
export function startApp(root) {
  watchGlobalErrors();
  root.replaceChildren();

  let current = null;
  // Jeden ekran naraz: poprzedni sprząta swoje elementy, nasłuchiwacze i połączenia, zanim powstanie następny.
  const show = (createScreen) => {
    current?.destroy();
    current = createScreen();
  };
  const startPath = () => window.location.pathname;

  const showGuest = (roomCode) =>
    show(() =>
      openGuestScreen(root, roomCode, {
        // Nowy wpis w historii: „Wstecz” wraca do pokoju, z którego gość wyszedł poprawić kod.
        onChangeCode: () => {
          window.history.pushState(null, '', startPath());
          showStart({ code: roomCode });
        },
      }),
    );
  const showHost = () => {
    show(() => openHostScreen(root));
    // Przycisk z fokusem zniknął razem z ekranem startowym — fokus przechodzi na nowy widok,
    // inaczej spadłby na <body>, a czytnik ekranu nie zauważyłby zmiany.
    current.focus();
  };
  const showStart = (options = {}) =>
    show(() =>
      createStartView(root, {
        onCreateRoom: () => {
          window.history.pushState({ view: HOST_HISTORY_STATE }, '');
          showHost();
        },
        // Pole przyjmuje kod albo cały wklejony link; poprawny kod prowadzi pod ten sam adres co link —
        // jedna ścieżka wejścia, a odświeżenie strony zostawia gościa w pokoju.
        readCode: (text) => {
          const code = roomCodeFromInput(text);
          return isValidRoomCode(code) ? code : null;
        },
        onJoin: (code) => window.location.assign(guestSearch(code)),
        ...options,
      }),
    );

  // `?room=KOD` to gość; wpis historii z „Utwórz pokój” — host (własnego adresu nie ma);
  // poza tym ekran startowy. Ta sama decyzja zapada przy starcie, odświeżeniu i „Wstecz”/„Dalej”.
  const route = () => {
    const roomCode = roomCodeFromSearch(window.location.search);
    if (roomCode && isValidRoomCode(roomCode)) {
      showGuest(roomCode);
    } else if (roomCode) {
      // Zły kod z linku: ekran startowy z tym kodem do poprawienia, a adres już bez niego —
      // odświeżenie nie powtórzy błędu.
      window.history.replaceState(null, '', startPath());
      showStart({ code: roomCode, codeInvalid: true });
    } else if (window.history.state?.view === HOST_HISTORY_STATE) {
      showHost();
    } else {
      showStart();
    }
  };
  window.addEventListener('popstate', route);
  route();
}

/**
 * Ekran hosta: widok i sesja sieci, która tworzy pokój. Pokój żyje tyle, co ekran — wyjście z widoku
 * („Wstecz”) zamyka sesję, a ponowna próba po błędzie tworzy nowy pokój z nowym kodem. Rysunek gościa
 * wypełnia sesja, a widok go pokazuje; nowa sesja dostaje ten sam model, bo gość i tak zaczyna od migawki.
 * @param {HTMLElement} root
 */
function openHostScreen(root) {
  const drawing = createDrawing();
  const view = createHostView(root, { drawing });
  let session = null;
  let unsubscribe = () => {};

  const handlers = {
    retry: () => open(),
    reload: () => window.location.reload(),
  };
  const showState = ({ state, error, roomCode }) => {
    if (state === 'closed') return; // własne zamknięcie — ekran właśnie znika albo zaraz powstaje nowa sesja
    // Otwieranie pokoju to dla hosta wciąż „przygotowuję pokój”.
    view.setStatus(state === 'opening' ? 'idle' : state);
    // Po błędzie pokoju nie ma (błąd zdarza się tylko przy otwieraniu), więc znika cała część z kodem,
    // QR i linkiem — zostaje stan i komunikat z wyjściem.
    const failed = state === 'error';
    view.setRoom(failed || !roomCode ? null : { code: roomCode, link: guestUrl(roomCode, window.location.href) });
    view.setRoomVisible(!failed);
    if (failed) view.showNotice(connectionNotice('host', error, handlers));
    else view.hideNotice();
  };

  function open() {
    unsubscribe();
    session?.close();
    session = createHostSession({ drawing });
    unsubscribe = session.subscribe((event) => {
      if (event.type === 'state') showState(event);
    });
    session.open();
  }
  open();

  return {
    focus: view.focus,
    destroy() {
      unsubscribe();
      session.close();
      view.destroy();
    },
  };
}

/**
 * Ekran gościa: widok z kartką i sesja sieci. Rysunek żyje dłużej niż sesja — ponowna próba połączenia
 * tworzy nową sesję (sesje są jednorazowe, network.js), a kreski zostają (§1.2); sesja wysyła je hostowi.
 * @param {HTMLElement} root
 * @param {string} roomCode poprawny kod pokoju
 * @param {{ onChangeCode: () => void }} actions
 */
function openGuestScreen(root, roomCode, { onChangeCode }) {
  const drawing = createDrawing();
  const view = createGuestView(root, { roomCode, drawing });
  const guestId = rememberedGuestId();
  let session = null;
  let unsubscribe = () => {};

  const handlers = {
    retry: () => connect(),
    reconnect: () => connect(),
    'change-code': () => onChangeCode(),
    reload: () => window.location.reload(),
  };
  const showState = ({ state, error }) => {
    if (state === 'closed') return; // własne zamknięcie — ekran właśnie znika albo zaraz powstaje nowa sesja
    view.setStatus(state);
    if (state === 'error' || state === 'disconnected') {
      view.showNotice(connectionNotice('guest', error ?? state, handlers));
    } else {
      view.hideNotice();
    }
  };

  function connect() {
    unsubscribe();
    session?.close();
    session = createGuestSession({ guestId, drawing });
    unsubscribe = session.subscribe((event) => {
      if (event.type === 'state') showState(event);
    });
    session.join(roomCode);
  }
  connect();

  return {
    destroy() {
      unsubscribe();
      session.close();
      view.destroy();
    },
  };
}

// Bez dostępu do sessionStorage (np. zablokowanego przez przeglądarkę) gość dostaje nowy identyfikator
// przy każdym wejściu: wszystko działa, tylko odświeżenie wygląda dla hosta jak nowy gość.
function rememberedGuestId() {
  try {
    const saved = window.sessionStorage.getItem(GUEST_ID_KEY);
    if (isValidGuestId(saved)) return saved;
    const id = createGuestId();
    window.sessionStorage.setItem(GUEST_ID_KEY, id);
    return id;
  } catch {
    return createGuestId();
  }
}

// Nieobsłużone błędy z dowolnego modułu trafiają do loggera zamiast ginąć w konsoli bez kontekstu.
function watchGlobalErrors() {
  window.addEventListener('error', (event) => logger.error('window', event.error ?? event.message));
  window.addEventListener('unhandledrejection', (event) => logger.error('promise', event.reason));
}
