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
 * odda mu stery (E6-07, D-21), steruje nim zamiast panelu i kursora hosta.
 * @param {HTMLElement} root
 */
function openHostScreen(root) {
  const drawing = createDrawing();
  let creature = null;
  // Zachowanie stworka (E6-05): nowy stworek startuje w spoczynku (K-3), więc wybrany tryb przechodzi
  // na każdego kolejnego z OŻYW. Pamiętany jest tryb, w którym stworek naprawdę jest (zdarzenie silnika),
  // a nie kliknięty — po błędzie trybu panel pokazuje spoczynek i kolejne OŻYW startuje w spoczynku.
  let behavior = 'idle';
  // Stworek u gościa (E6-06, D-02; K-2): pełny stan — numer, tryb, migawka i szkielet — po OŻYW i przy
  // każdym powitaniu, sama zmiana trybu po zdarzeniu silnika, a kilkanaście razy na sekundę poza
  // z ostatniej klatki. Numer rośnie z każdym OŻYW tej strony: po nowym numerze gość pokazuje stworka
  // zamiast kartki, a pozy innego stworka odrzuca.
  let creatureNumber = 0;
  let creatureDrawing = null; // migawka, z której powstał stworek — lustro gościa rysuje tę samą
  let creatureSkeleton = null;
  let sentPoseTime = null; // czas ostatniej wysłanej pozy: stojący stworek oddaje wciąż tę samą
  // Stery (E6-07, D-21): domyślnie steruje host. Oddane gościowi trwają tyle, co jego połączenie —
  // rozłączenie i każde powitanie (nowy gość, odświeżenie, powrót po zerwaniu) oddają je hostowi, a gość
  // po powitaniu sam zaczyna bez nich (K-2). Przy sterach u gościa do stworka dochodzą tylko jego
  // polecenia: panel i kursor hosta nie sterują. OŻYW zostaje u hosta, a stery przechodzą na nowego stworka.
  let guestSteers = false;
  const showBehavior = (name) => {
    behavior = name;
    view.setBehavior(name);
  };
  const view = createHostView(root, {
    drawing,
    behaviors: BEHAVIOR_NAMES,
    // OŻYW (K-3): silnik dostaje migawkę aktualnego rysunku — gość może rysować dalej, a kolejne
    // kliknięcie podmienia stworka w całości (create, potem destroy starego), więc szybkie klikanie
    // jest bezpieczne. Nowy powstaje pierwszy: gdyby silnik odrzucił rysunek, host zachowuje
    // dotychczasowego stworka zamiast pustej sceny, a błąd trafia do dziennika (§4.1).
    onAnimate: () => {
      if (drawing.isEmpty) return;
      const snapshot = drawing.snapshot();
      let next;
      try {
        next = createCreature(snapshot, { container: view.creatureMount });
      } catch (error) {
        logger.error('creature', error);
        return;
      }
      creature?.destroy(); // razem ze słuchaczami — stary stworek nie zmieni już panelu
      creature = next;
      creatureNumber += 1;
      creatureDrawing = snapshot;
      creatureSkeleton = creature.skeleton();
      sentPoseTime = null;
      // Tryb przechodzi na nowego stworka, zanim zapisze się słuchacz: gość dostaje go w pełnym stanie
      // niżej, a nie osobną zmianą trybu przed stanem stworka, którego jeszcze nie zna.
      creature.setBehavior(behavior);
      creature.subscribe((event) => {
        if (event.type !== 'behavior') return;
        showBehavior(event.name);
        sendCreature(false);
      });
      // Tryb, który na tym rysunku nie wszedł, nie daje zdarzenia — panel bierze stan z odczytu.
      showBehavior(creature.behavior());
      creature.start();
      view.setCreatureVisible(true);
      sendCreature(true);
    },
    // Przycisk zachowania (D-06): prośba do silnika — wciśnięty przycisk przełącza dopiero zdarzenie
    // zmiany (K-3), więc tryb, który nie wszedł, nie zostaje wciśnięty. Przy sterach u gościa — nic.
    onBehavior: (name) => {
      if (!guestSteers) creature?.setBehavior(name);
    },
    // Stuknięcie w pole stworka (E6-00, K-3): punkt ekranu w jednostkach rysunku i szturchnięcie
    // w trybie wybranym w widoku (D-20); stuknięcie obok stworka nie trafia w jego sylwetkę
    // i niczego nie robi — tak samo jak każde stuknięcie hosta przy sterach u gościa.
    onPoke: (clientX, clientY, mode) => {
      if (guestSteers) return;
      const point = creature?.clientToDrawing(clientX, clientY);
      if (point) creature.poke(point.x, point.y, mode);
    },
    // Kursor i palec nad polem stworka (E6-05, D-06): punkt w jednostkach rysunku to wejście 'point'
    // (K-3) w każdym trybie — podążanie (E6-03) ma go od razu po wybraniu, pozostałe tryby go nie
    // czytają. Punkt, którego scena nie przeliczy (null), i zejście wskaźnika kasują wejście; nowy
    // stworek z OŻYW startuje bez wejść i dostaje punkt z następnym ruchem nad polem. Przy sterach
    // u gościa kursor hosta niczego nie wskazuje ani nie kasuje — punkt należy do gościa.
    onPoint: (clientX, clientY) => {
      if (creature && !guestSteers) creature.input('point', creature.clientToDrawing(clientX, clientY));
    },
    onPointGone: () => {
      if (!guestSteers) creature?.input('point', null);
    },
    // Przełącznik sterów (E6-07, D-21): oddać można tylko połączonemu gościowi; gość dowiaduje się
    // o zmianie z wiadomości `control` (K-2), a przełącznik pokazuje stan dopiero z showControl.
    onControl: (granted) => {
      if (granted && !guestPresent()) return;
      if (changeSteering(granted)) sendSafely(() => session.send({ type: 'control', granted }));
      showControl();
    },
  });
  const storage = tabStorage();
  let session = null;
  let unsubscribe = () => {};

  // Wiadomość, której koder nie przyjmie, to błąd programu: ślad w dzienniku (§4.1), a host działa dalej.
  const sendSafely = (send) => {
    try {
      return send();
    } catch (error) {
      logger.error('app', error);
      return false;
    }
  };
  // Stan stworka dla gościa (K-2 `creature`): pełny niesie migawkę i szkielet, zmiana trybu — tylko tryb;
  // bez stworka — sam brak życia. Bez gościa send niczego nie wysyła.
  const sendCreature = (full) => {
    const message = creature
      ? {
          type: 'creature',
          alive: true,
          number: creatureNumber,
          behavior,
          ...(full ? { drawing: creatureDrawing, skeleton: creatureSkeleton } : {}),
        }
      : { type: 'creature', alive: false };
    sendSafely(() => session?.send(message));
  };
  // Poza dla lustra gościa (K-2 `pose`) co poseIntervalMs: tylko przy gościu i tylko nowa — stworek, który
  // nie rysuje klatek (karta hosta w tle), oddaje wciąż tę samą. Przy zatkanym łączu poza przepada
  // (sendLatest), a następna jest świeższa.
  const sendPose = () => {
    if (!creature || session?.state !== 'connected') return;
    const pose = creature.pose();
    if (pose.time === sentPoseTime) return;
    const sent = sendSafely(() => session.sendLatest({ type: 'pose', number: creatureNumber, ...pose }));
    if (sent) sentPoseTime = pose.time;
  };
  const poseTimer = setInterval(sendPose, APP_CONFIG.network.poseIntervalMs);

  // Stery (E6-07): przełącznik czeka na połączonego gościa. Każda zmiana sterów kasuje punkt (wejście
  // 'point'): nowy sternik podaje swój z następnym ruchem, a punkt poprzedniego nie zostaje celem
  // podążania — także punkt gościa, który się rozłączył. Zwraca, czy stery się zmieniły.
  const guestPresent = () => session?.state === 'connected';
  const showControl = () => view.setControl({ available: guestPresent(), granted: guestSteers });
  const changeSteering = (granted) => {
    if (granted === guestSteers) return false;
    guestSteers = granted;
    creature?.input('point', null);
    return true;
  };
  // Polecenia gościa ze sterami (K-2): tryb, szturchnięcie i punkt w jednostkach rysunku — to samo, co panel
  // i pole stworka hosta. Szturchnięcie niesie zasięg trafienia w skali ekranu gościa i chwilę pozy, którą
  // gość widział (K-3 wersja 6). Polecenia bez sterów, także spóźnione po ich odebraniu, przepadają.
  const obeyGuest = (message) => {
    if (!guestSteers || !creature) return;
    if (message.type === 'behavior-request') {
      creature.setBehavior(message.name);
    } else if (message.type === 'poke') {
      creature.poke(message.x, message.y, message.mode, { reach: message.reach, seenAt: message.seenAt });
    } else if (message.type === 'point') {
      creature.input('point', message.x === undefined ? null : { x: message.x, y: message.y });
    }
  };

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
    unsubscribe = session.subscribe((event) => {
      if (event.type === 'welcome') {
        // Przyjęty gość zaczyna od zera (nowy, po odświeżeniu, po zerwaniu): bez sterów, z pełnym stanem
        // stworka, a z najbliższym taktem poza — także taka, którą wysłano już poprzedniemu połączeniu.
        changeSteering(false);
        showControl();
        sentPoseTime = null;
        sendCreature(true);
        return;
      }
      if (event.type === 'message') {
        obeyGuest(event.message);
        return;
      }
      if (event.type !== 'state') return;
      if (event.roomCode) writeTabItem(storage, HOST_ROOM_KEY, event.roomCode);
      if (event.state !== 'connected') changeSteering(false); // gość odszedł — stery wracają do hosta
      showControl();
      showState(event);
    });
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
      clearInterval(poseTimer);
      unsubscribe();
      session.close();
      removeTabItem(storage, HOST_ROOM_KEY);
      creature?.destroy(); // zatrzymuje pętlę animacji, zanim zniknie widok (§4.4)
      view.destroy();
    },
  };
}

/**
 * Ekran gościa: widok z kartką i połączenie z pokojem. Rysunek żyje dłużej niż pojedyncza sesja — po zerwaniu
 * połączenie samo tworzy nowe (network.js), a kreski zostają (§1.2) i każda nowa sesja wysyła je hostowi.
 * Stworek hosta pokazuje się w miejscu kartki jako lustro (E6-06, D-02), a ze sterami od hosta (E6-07, D-21)
 * gość nim steruje: tryb, szturchnięcie i palec idą do hosta.
 * @param {HTMLElement} root
 * @param {string} roomCode poprawny kod pokoju
 * @param {{ onChangeCode: () => void }} actions
 */
function openGuestScreen(root, roomCode, { onChangeCode }) {
  const storage = tabStorage();
  const drawing = createDrawing();
  // Rysunek tej karty sprzed odświeżenia (D-05) — zanim powstanie widok i połączenie, które wyśle go hostowi.
  const kept = keepDrawing(drawing, { roomCode, storage });

  // Lustro stworka hosta (E6-06, D-02): powstaje z pełnego stanu `creature` (migawka i szkielet hosta),
  // a pozy dostaje z wiadomości `pose` (K-2). Jego pętla działa tylko, gdy lustro widać i jest połączenie —
  // po zerwaniu zamiera na ostatniej klatce, a po powitaniu host przysyła stan od nowa.
  let mirror = null;
  let mirrorNumber = 0; // numer stworka w lustrze (K-2); 0 — lustra nie ma
  let mirrorShown = false;
  let connected = false;
  const runMirror = () => {
    if (mirrorShown && connected) mirror?.start();
    else mirror?.stop();
  };
  const dropMirror = () => {
    mirror?.destroy();
    mirror = null;
    mirrorNumber = 0;
  };

  // Stery od hosta (E6-07, D-21; K-2 `control`). Żyją tyle, co połączenie: każde zerwanie kończy je od razu,
  // a nowe połączenie zaczyna bez nich (host po powitaniu też steruje sam) — bez wiadomości, która mogłaby
  // nie dojść. Bez sterów polecenia gościa nigdzie nie idą.
  let steering = false;
  // Wiadomość, której koder nie przyjmie, to błąd programu: ślad w dzienniku (§4.1), a gość działa dalej.
  const sendSafely = (send) => {
    try {
      return send() === true;
    } catch (error) {
      logger.error('app', error);
      return false;
    }
  };
  // Palec gościa ze sterami (K-2 `point`, jednostki rysunku z lustra): najwyżej jeden punkt co poseIntervalMs,
  // tyle, ile póz lustra — chód stworka gęstszego nie potrzebuje, a przez przekaźnik (E7-01) liczy się każda
  // wiadomość. Wysyłkę sprawdza pętla klatek, a punkt przelicza lustro w chwili wysyłki, przez kadr, który gość
  // właśnie widzi. Punkt idzie przez sendLatest — przy zatkanym łączu czeka, a nowszy go zastępuje. Zniknięcie
  // palca idzie zwykłym send, bo nie może przepaść — stworek szedłby za palcem, którego już nie ma. Host kasuje
  // punkt gościa sam, gdy odbiera stery albo gość się rozłącza.
  let pointX = 0;
  let pointY = 0;
  let pointWaiting = false; // jest punkt do wysłania
  let pointFrame = 0;
  let pointSentAt = -Infinity; // czas klatki ostatniej wysyłki (requestAnimationFrame)
  let pointHeld = false; // host ma od gościa punkt, którego jeszcze nie skasował
  const sendPoint = (frameTime) => {
    pointFrame = 0;
    if (!pointWaiting) return;
    if (frameTime - pointSentAt < APP_CONFIG.network.poseIntervalMs) {
      pointFrame = requestAnimationFrame(sendPoint);
      return;
    }
    const point = mirror?.clientToDrawing(pointX, pointY);
    if (!point) {
      pointWaiting = false;
      return;
    }
    if (sendSafely(() => connection?.sendLatest({ type: 'point', x: point.x, y: point.y }))) {
      pointWaiting = false;
      pointHeld = true;
      pointSentAt = frameTime;
    } else if (connected) {
      pointFrame = requestAnimationFrame(sendPoint);
    } else {
      pointWaiting = false;
    }
  };
  const cancelPoint = () => {
    cancelAnimationFrame(pointFrame);
    pointFrame = 0;
    pointWaiting = false;
  };
  // Koniec wskazywania. Punkt, który jeszcze czeka (stuknięcie, odstęp między punktami, zatkane łącze), idzie
  // najpierw zwykłym send: podążanie czyta stuknięcie jako „chodź tu” i dochodzi do ostatniego punktu —
  // jak po stuknięciu hosta, dla którego punkt ustawia już samo wciśnięcie.
  const dropPoint = () => {
    if (pointWaiting && steering) {
      const point = mirror?.clientToDrawing(pointX, pointY);
      if (point && sendSafely(() => connection?.send({ type: 'point', x: point.x, y: point.y }))) pointHeld = true;
    }
    cancelPoint();
    if (pointHeld && steering) sendSafely(() => connection?.send({ type: 'point' }));
    pointHeld = false;
  };
  const setSteering = (granted) => {
    if (granted === steering) return;
    steering = granted;
    // Odebrane stery kasują punkt po stronie hosta; tu przepada tylko to, co czekało na wysyłkę.
    cancelPoint();
    pointHeld = false;
    view.setControl(granted);
    // Oddane stery gość ma zobaczyć (E6-07): przy kartce po „Rysuj dalej” wraca do lustra stworka — jak po
    // OŻYW, dopiero po skończonej kresce. Inaczej nikt by nie sterował: host oddał stery, a gość ich nie widzi.
    if (granted && mirror) view.showCreature();
  };

  const view = createGuestView(root, {
    roomCode,
    drawing,
    behaviors: BEHAVIOR_NAMES,
    onCreatureShown: (shown) => {
      mirrorShown = shown;
      runMirror();
      if (!shown) dropPoint(); // „Rysuj dalej”: lustra nie widać, więc palec nic już nie wskazuje
    },
    // Polecenia ze sterami (K-2): prośba o tryb — wciśnięty przycisk przełącza dopiero stan stworka od hosta;
    // szturchnięcie z punktem, zasięgiem i chwilą pozy z lustra (pokeTarget, K-3 wersja 6) — trafienie liczy
    // host; palec — punkt dla podążania.
    onBehavior: (name) => {
      if (steering) sendSafely(() => connection?.send({ type: 'behavior-request', name }));
    },
    onPoke: (clientX, clientY, mode) => {
      if (!steering) return;
      const target = mirror?.pokeTarget(clientX, clientY);
      if (target) {
        const { x, y, reach, seenAt } = target;
        sendSafely(() => connection?.send({ type: 'poke', x, y, mode, reach, seenAt }));
      }
    },
    onPoint: (clientX, clientY) => {
      if (!steering) return;
      pointX = clientX;
      pointY = clientY;
      pointWaiting = true;
      if (pointFrame === 0) pointFrame = requestAnimationFrame(sendPoint);
    },
    onPointGone: dropPoint,
  });

  // Stan stworka hosta (K-2 `creature`). Pełny buduje nowe lustro (najpierw nowe, potem zniszczenie starego,
  // jak OŻYW u hosta): nowy numer — kolejne OŻYW — pokazuje stworka zamiast kartki, a ten sam (ponowne
  // powitanie) tylko odbudowuje lustro i zostawia gościa przy tym, co oglądał. Bez stworka u hosta — kartka.
  const showHostCreature = (message) => {
    if (!message.alive) {
      dropMirror();
      view.showSheet();
      return;
    }
    if (message.drawing) {
      let next;
      try {
        next = createCreatureMirror(message.drawing, { container: view.creatureMount, skeleton: message.skeleton });
      } catch (error) {
        // Szkielet, który nie pasuje do migawki, to błąd programu po stronie hosta: zostaje kartka.
        logger.error('creature', error);
        dropMirror();
        view.showSheet();
        return;
      }
      const isNew = message.number !== mirrorNumber;
      mirror?.destroy();
      mirror = next;
      mirrorNumber = message.number;
      if (isNew) view.showCreature();
      runMirror();
    }
    if (message.number === mirrorNumber && message.behavior) view.setCreatureBehavior(message.behavior);
  };
  // Wiadomości hosta poza rysunkiem: stan stworka i pozy dla lustra — poza innego stworka przepada — oraz stery.
  const onHostMessage = (message) => {
    if (message.type === 'creature') showHostCreature(message);
    else if (message.type === 'pose' && message.number === mirrorNumber) mirror?.push(message);
    else if (message.type === 'control') setSteering(message.granted);
  };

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
    unsubscribe = connection.subscribe((event) => {
      if (event.type === 'state') {
        showState(event);
        connected = event.state === 'connected';
        if (!connected) setSteering(false); // zerwanie kończy stery, a następne powitanie zaczyna bez nich
        runMirror();
      } else if (event.type === 'message') {
        onHostMessage(event.message);
      }
    });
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
      unsubscribe();
      cancelPoint();
      connection?.close();
      kept.destroy();
      dropMirror(); // zatrzymuje pętlę lustra, zanim zniknie widok (§4.4)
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
