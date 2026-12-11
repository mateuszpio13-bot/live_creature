// Punkt wejścia aplikacji: inicjalizacja, łączenie modułów i cykl życia widoków.
// Nie zawiera fizyki ani szczegółów protokołu (§3.3). Nic nie robi przy imporcie —
// startuje dopiero po wywołaniu startApp() z index.html. Jako punkt wejścia dotyka przeglądarki
// wprost: adresu strony, historii, pamięci karty (sessionStorage) i globalnych błędów (§4.1).

import { APP_CONFIG } from './config/app-config.js';
import { logger } from './utils/logger.js';
import {
  createGuestId,
  createGuestConnection,
  createHostSession,
  guestSearch,
  guestUrl,
  isValidGuestId,
  isValidRoomCode,
  roomCodeFromInput,
  roomCodeFromSearch,
} from './network/network.js';
import { createGuestCreatureSession, createHostCreatureSession } from './network/creature-session.js';
import { keepDrawing } from './drawing/drawing-storage.js';
import { createDrawing } from './drawing/strokes.js';
import { BEHAVIOR_NAMES, createCreature, createCreatureMirror } from './creature/creature.js';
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

// Kanał między kartami tej przeglądarki (BroadcastChannel), na którym żywa karta gościa broni swojego
// identyfikatora przed kopią — zob. claimGuestId.
const GUEST_ID_CHANNEL = 'live-creature.guestId';

// Tryb diagnostyczny (§4.3): `debug` w adresie (np. `?room=K7QM&debug`) włącza w konsoli wpisy `info` —
// przyczyny błędów sieci, ciszę pulsu, utratę serwera. Flaga zostaje w pamięci karty, więc przeżywa przejścia
// między ekranami i odświeżenie; nowa karta zaczyna bez niej.
const DEBUG_KEY = 'live-creature.debug';

// Kod pokoju hosta w pamięci karty: odświeżona strona hosta odzyskuje ten sam pokój, a gość — który zna tylko
// ten kod — wraca do niego sam. „Wstecz” (wyjście z widoku hosta) zamyka pokój i zapomina kod.
const HOST_ROOM_KEY = 'live-creature.hostRoom';

// Zegar strony dla sesji stworka (E7-00): takt póz hosta (setInterval) i klatki pompy punktu gościa
// (requestAnimationFrame). Sesja stworka nie zna przeglądarki — dostaje go stąd, a w testach atrapę.
const PAGE_CLOCK = Object.freeze({
  every(ms, callback) {
    const id = setInterval(callback, ms);
    return () => clearInterval(id);
  },
  nextFrame(callback) {
    const id = requestAnimationFrame(callback);
    return () => cancelAnimationFrame(id);
  },
});

/**
 * Uruchamia aplikację w podanym kontenerze.
 * @param {HTMLElement} root
 */
export function startApp(root) {
  watchGlobalErrors();
  enableDebugIfAsked();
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
 * („Wstecz”) zamyka sesję i zapomina kod — a odświeżenie strony go nie kończy: kod czeka w pamięci karty
 * i nowa sesja zaczyna od niego. Ponowna próba po błędzie też zaczyna od zapamiętanego kodu; bez niego
 * tworzy pokój z nowym. Rysunek gościa wypełnia sesja, a widok go pokazuje; nowa sesja dostaje ten sam model,
 * bo gość i tak zaczyna od migawki. Stworka widzi też gość (E6-06, D-02): dostaje jego stan i pozy, a gdy host
 * odda mu stery (E6-07, D-21), steruje nim zamiast panelu i kursora hosta. Reguły stworka przy gościu zna sesja
 * stworka (creature-session.js); ekran łączy ją z widokiem, zegarem strony i bieżącą sesją sieci.
 * @param {HTMLElement} root
 */
function openHostScreen(root) {
  const drawing = createDrawing();
  // Widok powstaje pierwszy: jego przyciski i pole stworka sięgają po sesję stworka dopiero przy zdarzeniu.
  const view = createHostView(root, {
    drawing,
    behaviors: BEHAVIOR_NAMES,
    // OŻYW (K-3): stworek z migawki aktualnego rysunku; pole stworka odsłania się dopiero, gdy stworek
    // powstał — rysunek, którego silnik nie przyjął, zostawia scenę bez zmian.
    onAnimate: () => {
      if (!drawing.isEmpty && creatures.animate(drawing.snapshot())) view.setCreatureVisible(true);
    },
    // Panel, pole stworka i przełącznik sterów: co z nich dochodzi do stworka (przy sterach u gościa — nic),
    // rozstrzyga sesja stworka.
    onBehavior: (name) => creatures.requestBehavior(name),
    onPoke: (clientX, clientY, mode) => creatures.poke(clientX, clientY, mode),
    onPoint: (clientX, clientY) => creatures.point(clientX, clientY),
    onPointGone: () => creatures.pointGone(),
    onControl: (granted) => creatures.grantControl(granted),
  });
  const creatures = createHostCreatureSession({
    createCreature: (snapshot) => createCreature(snapshot, { container: view.creatureMount }),
    clock: PAGE_CLOCK,
    showBehavior: (name) => view.setBehavior(name),
    showControl: (control) => view.setControl(control),
  });
  const storage = tabStorage();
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
    session = createHostSession({ drawing, roomCode: readTabItem(storage, HOST_ROOM_KEY) });
    // Sesja stworka słucha przed widokiem stanu: stery wracają do hosta, zanim widok pokaże rozłączenie.
    const detachCreatures = creatures.attach(session);
    const stopStates = session.subscribe((event) => {
      if (event.type !== 'state') return;
      if (event.roomCode) writeTabItem(storage, HOST_ROOM_KEY, event.roomCode);
      showState(event);
    });
    unsubscribe = () => {
      stopStates();
      detachCreatures();
    };
    session.open();
  }
  open();

  // Powrót sieci albo na kartę: pokój, który stracił serwer, rejestruje się od razu.
  const nudge = () => session.nudge();
  const onVisibility = () => {
    if (document.visibilityState === 'visible') nudge();
  };
  window.addEventListener('online', nudge);
  document.addEventListener('visibilitychange', onVisibility);

  return {
    focus: view.focus,
    destroy() {
      window.removeEventListener('online', nudge);
      document.removeEventListener('visibilitychange', onVisibility);
      // Sesja stworka przed odpięciem sieci: takt póz i stworek (jego pętla animacji, §4.4) kończą się, zanim
      // zniknie widok, a sesja zamknięta przez własny koniec nie rusza już przełącznika sterów.
      creatures.destroy();
      unsubscribe();
      session.close();
      removeTabItem(storage, HOST_ROOM_KEY);
      view.destroy();
    },
  };
}

/**
 * Ekran gościa: widok z kartką i połączenie z pokojem. Rysunek żyje dłużej niż pojedyncza sesja — po zerwaniu
 * połączenie samo tworzy nowe (network.js), a kreski zostają (§1.2) i każda nowa sesja wysyła je hostowi.
 * Stworek hosta pokazuje się w miejscu kartki jako lustro (E6-06, D-02), a ze sterami od hosta (E6-07, D-21)
 * gość nim steruje: tryb, szturchnięcie i palec idą do hosta. Lustro, stery i palec prowadzi sesja stworka
 * (creature-session.js); ekran łączy ją z widokiem, zegarem strony i połączeniem.
 * @param {HTMLElement} root
 * @param {string} roomCode poprawny kod pokoju
 * @param {{ onChangeCode: () => void }} actions
 */
function openGuestScreen(root, roomCode, { onChangeCode }) {
  const storage = tabStorage();
  const drawing = createDrawing();
  // Rysunek tej karty sprzed odświeżenia (D-05) — zanim powstanie widok i połączenie, które wyśle go hostowi.
  const kept = keepDrawing(drawing, { roomCode, storage });

  // Widok powstaje pierwszy: lustro i stery sięgają po sesję stworka dopiero przy zdarzeniu.
  const view = createGuestView(root, {
    roomCode,
    drawing,
    behaviors: BEHAVIOR_NAMES,
    // Lustro pokazane albo schowane („Rysuj dalej”) i polecenia ze sterami: co z nich idzie do hosta (bez sterów
    // — nic), rozstrzyga sesja stworka.
    onCreatureShown: (shown) => creatures.setMirrorShown(shown),
    onBehavior: (name) => creatures.requestBehavior(name),
    onPoke: (clientX, clientY, mode) => creatures.poke(clientX, clientY, mode),
    onPoint: (clientX, clientY) => creatures.point(clientX, clientY),
    onPointGone: () => creatures.pointGone(),
  });
  const creatures = createGuestCreatureSession({
    createMirror: (snapshot, skeleton) => createCreatureMirror(snapshot, { container: view.creatureMount, skeleton }),
    clock: PAGE_CLOCK,
    showCreature: () => view.showCreature(),
    showSheet: () => view.showSheet(),
    showBehavior: (name) => view.setCreatureBehavior(name),
    showControl: (granted) => view.setControl(granted),
  });

  /** @type {ReturnType<typeof createGuestConnection> | null} powstaje, gdy identyfikator jest sprawdzony */
  let connection = null;
  let unsubscribe = () => {};

  const handlers = {
    retry: () => connection?.retry(),
    reconnect: () => connection?.retry(),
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

  // Połączenie powstaje po sprawdzeniu identyfikatora z innymi kartami — zwykle kilka milisekund,
  // a do tego czasu wskaźnik mówi „Przygotowuję połączenie”.
  const releaseGuestId = claimGuestId(storage, (guestId) => {
    connection = createGuestConnection({ guestId, drawing });
    // Widok stanu słucha przed sesją stworka: gość widzi rozłączenie, zanim zgasną stery i stanie lustro.
    const stopStates = connection.subscribe((event) => {
      if (event.type === 'state') showState(event);
    });
    const detachCreatures = creatures.attach(connection);
    unsubscribe = () => {
      stopStates();
      detachCreatures();
    };
    connection.join(roomCode);
  });

  // Powrót sieci albo powrót na kartę (telefon odblokowany, gość wrócił z innej aplikacji): próba od razu,
  // bez czekania na kolejny odstęp — w tle przeglądarka i tak spowalnia zegary. Ukrycie karty i odświeżenie
  // zapisują rysunek od razu: ukrytą kartę Android może wyrzucić z pamięci bez kolejnego zdarzenia.
  const nudge = () => connection?.nudge();
  const saveNow = () => kept.save();
  const onVisibility = () => (document.visibilityState === 'visible' ? nudge() : saveNow());
  window.addEventListener('online', nudge);
  window.addEventListener('pagehide', saveNow);
  document.addEventListener('visibilitychange', onVisibility);

  return {
    destroy() {
      window.removeEventListener('online', nudge);
      window.removeEventListener('pagehide', saveNow);
      document.removeEventListener('visibilitychange', onVisibility);
      releaseGuestId();
      // Sesja stworka przed odpięciem połączenia: czekająca klatka pompy i lustro (jego pętla, §4.4) kończą się,
      // zanim zniknie widok, a sesja zamknięta przez własny koniec nie rusza już widoku.
      creatures.destroy();
      unsubscribe();
      connection?.close();
      kept.destroy();
      view.destroy();
    },
  };
}

// Pamięć karty (sessionStorage) albo null, gdy przeglądarka jej nie daje (np. zablokowane dane witryn) —
// wtedy wszystko działa, tylko odświeżenie zaczyna rysunek od nowa.
function tabStorage() {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

// Odczyt, zapis i usunięcie wpisu pamięci karty; bez pamięci (albo przy jej błędzie, np. pełnej) — nic,
// a aplikacja działa dalej, tylko bez przywracania po odświeżeniu.
function readTabItem(storage, key) {
  try {
    return storage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function writeTabItem(storage, key, value) {
  try {
    storage?.setItem(key, value);
  } catch (error) {
    logger.warn('app', error);
  }
}

function removeTabItem(storage, key) {
  try {
    storage?.removeItem(key);
  } catch (error) {
    logger.warn('app', error);
  }
}

// Bez dostępu do sessionStorage (np. zablokowanego przez przeglądarkę) gość dostaje nowy identyfikator
// przy każdym wejściu: wszystko działa, tylko odświeżenie wygląda dla hosta jak nowy gość.
function rememberedGuestId(storage) {
  const saved = readTabItem(storage, GUEST_ID_KEY);
  return isValidGuestId(saved) ? saved : newGuestId(storage);
}

function newGuestId(storage) {
  const id = createGuestId();
  writeTabItem(storage, GUEST_ID_KEY, id);
  return id;
}

/**
 * Identyfikator gościa tej karty, sprawdzony z innymi kartami tej przeglądarki. „Duplikuj kartę” kopiuje
 * pamięć karty, więc kopia zaczęłaby z tym samym `guestId`, a host oddawałby pokój na zmianę jednej i drugiej
 * karcie (każda po zerwaniu sama łączy się ponownie) — bez końca. Dlatego karta najpierw pyta, czy ktoś go
 * używa: żywa karta odpowiada, a pytająca bierze nowy identyfikator i dostaje „Pokój jest zajęty” (§1.2).
 * Po odświeżeniu albo wyrzuceniu karty z pamięci stara strona już nie żyje i nie odpowie — identyfikator
 * zostaje (D-01). Karta odpowiada na pytania o swój identyfikator od początku sprawdzania aż do zwolnienia,
 * więc dwie kopie startujące naraz obie biorą nowe.
 * @param {Storage | null} storage pamięć karty
 * @param {(guestId: string) => void} onReady wywołane raz, z identyfikatorem do połączenia
 * @returns {() => void} zwolnienie: koniec odpowiadania i odwołanie `onReady`, jeśli jeszcze czeka
 */
function claimGuestId(storage, onReady) {
  let guestId = rememberedGuestId(storage);
  if (typeof BroadcastChannel !== 'function') {
    onReady(guestId);
    return () => {};
  }
  const channel = new BroadcastChannel(GUEST_ID_CHANNEL);
  let timer = null;
  const ready = () => {
    clearTimeout(timer);
    timer = null;
    onReady(guestId);
  };
  channel.onmessage = ({ data }) => {
    if (data?.guestId !== guestId) return;
    if (data.type === 'check') {
      channel.postMessage({ type: 'taken', guestId });
    } else if (data.type === 'taken' && timer !== null) {
      guestId = newGuestId(storage);
      ready();
    }
  };
  channel.postMessage({ type: 'check', guestId });
  timer = setTimeout(ready, APP_CONFIG.network.guestIdCheckMs);
  return () => {
    clearTimeout(timer);
    timer = null;
    channel.close();
  };
}

function enableDebugIfAsked() {
  const storage = tabStorage();
  const asked = new URLSearchParams(window.location.search).has('debug');
  if (asked) writeTabItem(storage, DEBUG_KEY, '1');
  if (asked || readTabItem(storage, DEBUG_KEY) === '1') logger.setDebug(true);
}

// Nieobsłużone błędy z dowolnego modułu trafiają do loggera zamiast ginąć w konsoli bez kontekstu.
function watchGlobalErrors() {
  window.addEventListener('error', (event) => logger.error('window', event.error ?? event.message));
  window.addEventListener('unhandledrejection', (event) => logger.error('promise', event.reason));
}
