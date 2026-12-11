// Sesja stworka (E7-00): reguły, według których host dzieli się stworkiem z gościem — co i kiedy wysłać
// (K-2 `creature`, `pose`, `control`), polecenia gościa ze sterami (D-21), pompa punktu palca gościa oraz stery
// przy zerwaniu i powitaniu. Bez DOM i bez efektów ubocznych przy imporcie (§4.1): stworka i lustro tworzą
// fabryki, a zegar i widok podaje app.js (w testach — atrapy). Silnika moduł nie importuje — dostaje jego
// uchwyty (K-3) — a z sieci zna tylko `state`, `subscribe`, `send` i `sendLatest` sesji hosta i połączenia
// gościa (network.js), więc przekaźnik (E7-01) może zmienić drogę wiadomości pod nimi.

import { APP_CONFIG } from '../config/app-config.js';
import { logger } from '../utils/logger.js';

const { poseIntervalMs } = APP_CONFIG.network;

/**
 * Zegar strony, wstrzykiwany: w przeglądarce `setInterval` i `requestAnimationFrame` (podaje je app.js),
 * w testach zegar ręczny.
 * @typedef {{
 *   every: (ms: number, callback: () => void) => () => void,
 *   nextFrame: (callback: (time: number) => void) => () => void,
 * }} Clock
 *   every — callback co ms, zwraca zatrzymanie; nextFrame — callback raz, w następnej klatce, z jej czasem w ms
 *   (jak requestAnimationFrame), zwraca odwołanie
 */

/**
 * Sieć widziana przez sesję stworka: sesja hosta albo połączenie gościa z network.js.
 * @typedef {Pick<ReturnType<typeof import('./network.js').createHostSession>, 'state' | 'subscribe' | 'send' | 'sendLatest'>} NetworkSession
 */

// Wiadomość, której koder K-2 nie przyjmie, to błąd programu: ślad w dzienniku (§4.1), a strona działa dalej.
// Wynik: czy wiadomość poszła — false także bez połączenia i przy zatkanym łączu (sendLatest).
function trySend(send) {
  try {
    return send() === true;
  } catch (error) {
    logger.error('network', error);
    return false;
  }
}

// Podpięta sieć: subskrypcja jej zdarzeń. Nowa sieć zastępuje poprzednią, a odpięcie starej po podpięciu nowej
// niczego już nie rusza.
function createAttachment(onEvent) {
  /** @type {{ network: NetworkSession, unsubscribe: () => void } | null} */
  let attached = null;
  const release = () => {
    attached?.unsubscribe();
    attached = null;
  };
  return {
    /** @returns {NetworkSession | null} */
    get current() {
      return attached?.network ?? null;
    },
    /** @returns {() => boolean} odpięcie; true, gdy ta sieć była jeszcze podpięta */
    attach(network) {
      release();
      // Własny słuchacz na każde podpięcie: wypisanie się starego nie wypisze nowego z tej samej sieci.
      const entry = { network, unsubscribe: network.subscribe((event) => onEvent(event)) };
      attached = entry;
      return () => {
        if (attached !== entry) return false;
        release();
        return true;
      };
    },
    release,
  };
}

/**
 * Sesja stworka u hosta: stworek z OŻYW, jego stan i pozy dla lustra gościa (E6-06, D-02) oraz stery (E6-07,
 * D-21). Stworek jest jeden: kolejne OŻYW podmienia go w całości, a wybrany tryb przechodzi na nowego. Stery
 * domyślnie ma host; oddane gościowi trwają tyle, co jego połączenie — rozłączenie i każde powitanie (nowy gość,
 * odświeżenie, powrót po zerwaniu) oddają je hostowi, a gość po powitaniu sam zaczyna bez nich (K-2). Przy sterach
 * u gościa do stworka dochodzą tylko jego polecenia: panel i kursor hosta nie sterują. OŻYW zostaje u hosta,
 * a stery przechodzą na nowego stworka.
 * @param {{
 *   createCreature: (snapshot: object) => ReturnType<typeof import('../creature/creature.js').createCreature>,
 *   clock: Pick<Clock, 'every'>,
 *   showBehavior: (name: string) => void,
 *   showControl: (control: { available: boolean, granted: boolean }) => void,
 * }} options
 *   createCreature — silnik w scenie hosta (K-3; rzuca, gdy nie przyjmie rysunku); clock — takt póz;
 *   showBehavior — tryb, w którym stworek naprawdę jest (wciśnięty przycisk panelu); showControl — stery:
 *   available — jest połączony gość, któremu można je oddać, granted — steruje gość
 */
export function createHostCreatureSession({ createCreature, clock, showBehavior, showControl }) {
  let creature = null;
  // Tryb stworka (E6-05): nowy stworek startuje w spoczynku (K-3), więc wybrany tryb przechodzi na każdego
  // kolejnego z OŻYW. Pamiętany jest tryb, w którym stworek naprawdę jest (zdarzenie silnika), a nie kliknięty —
  // po błędzie trybu panel pokazuje spoczynek i kolejne OŻYW startuje w spoczynku.
  let behavior = 'idle';
  // Stan dla gościa (K-2): numer rośnie z każdym OŻYW tej strony — po nowym numerze gość pokazuje stworka
  // zamiast kartki, a pozy innego stworka odrzuca.
  let creatureNumber = 0;
  let creatureDrawing = null; // migawka, z której powstał stworek — lustro gościa rysuje tę samą
  let creatureSkeleton = null;
  let sentPoseTime = null; // czas ostatniej wysłanej pozy: stojący stworek oddaje wciąż tę samą
  let guestSteers = false;
  let destroyed = false;

  const network = createAttachment((event) => onSessionEvent(event));
  const guestPresent = () => network.current?.state === 'connected';
  const showSteering = () => showControl({ available: guestPresent(), granted: guestSteers });
  const adoptBehavior = (name) => {
    behavior = name;
    showBehavior(name);
  };

  // Stan stworka dla gościa (K-2 `creature`): pełny niesie migawkę i szkielet, zmiana trybu — tylko tryb;
  // bez stworka — sam brak życia. Bez gościa sesja niczego nie wysyła.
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
    trySend(() => network.current?.send(message));
  };

  // Poza dla lustra gościa (K-2 `pose`) co poseIntervalMs: tylko przy gościu i tylko nowa — stworek, który
  // nie rysuje klatek (karta hosta w tle), oddaje wciąż tę samą. Przy zatkanym łączu poza przepada
  // (sendLatest), a następny takt wysyła świeższą.
  const sendPose = () => {
    if (!creature || !guestPresent()) return;
    const pose = creature.pose();
    if (pose.time === sentPoseTime) return;
    if (trySend(() => network.current.sendLatest({ type: 'pose', number: creatureNumber, ...pose }))) {
      sentPoseTime = pose.time;
    }
  };

  // Każda zmiana sterów kasuje punkt (wejście 'point'): nowy sternik podaje swój z następnym ruchem, a punkt
  // poprzedniego nie zostaje celem podążania — także punkt gościa, który się rozłączył. Zwraca, czy stery
  // się zmieniły.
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

  function onSessionEvent(event) {
    if (event.type === 'welcome') {
      // Przyjęty gość zaczyna od zera (nowy, po odświeżeniu, po zerwaniu): bez sterów, z pełnym stanem
      // stworka, a z najbliższym taktem poza — także taka, którą wysłano już poprzedniemu połączeniu.
      changeSteering(false);
      showSteering();
      sentPoseTime = null;
      sendCreature(true);
    } else if (event.type === 'message') {
      obeyGuest(event.message);
    } else if (event.type === 'state') {
      if (event.state !== 'connected') changeSteering(false); // gość odszedł — stery wracają do hosta
      showSteering();
    }
  }

  // Inna sieć (podpięcie albo odpięcie) bez połączonego gościa oddaje stery hostowi, jak jego odejście;
  // przełącznik zmienia się tylko wtedy, gdy stery naprawdę wróciły.
  const followNetwork = () => {
    if (!guestPresent() && changeSteering(false)) showSteering();
  };

  const stopPoses = clock.every(poseIntervalMs, sendPose);

  return {
    /**
     * Podpina sesję hosta (network.js) w miejsce poprzedniej — ponowna próba po błędzie pokoju to nowa sesja.
     * @param {NetworkSession} next
     * @returns {() => void} odpięcie: koniec słuchania tej sesji i wysyłania przez nią
     */
    attach(next) {
      if (destroyed) return () => {};
      const detach = network.attach(next);
      followNetwork();
      return () => {
        if (detach()) followNetwork();
      };
    },

    /**
     * OŻYW (K-3): stworek z migawki rysunku — gość może rysować dalej, a kolejne OŻYW podmienia stworka
     * w całości (nowy, potem zniszczenie starego), więc szybkie klikanie jest bezpieczne. Nowy powstaje
     * pierwszy: gdy silnik odrzuci rysunek, zostaje dotychczasowy stworek zamiast pustej sceny, a błąd trafia
     * do dziennika (§4.1).
     * @param {object} snapshot migawka K-1 z co najmniej jedną kreską; silnik przejmuje ją na własność
     * @returns {boolean} czy powstał nowy stworek
     */
    animate(snapshot) {
      if (destroyed) return false;
      let next;
      try {
        next = createCreature(snapshot);
      } catch (error) {
        logger.error('creature', error);
        return false;
      }
      creature?.destroy(); // razem ze słuchaczami — stary stworek nie zmieni już panelu
      creature = next;
      creatureNumber += 1;
      creatureDrawing = snapshot;
      creatureSkeleton = creature.skeleton();
      sentPoseTime = null;
      // Tryb przechodzi na nowego stworka, zanim zapisze się słuchacz: gość dostaje go w pełnym stanie niżej,
      // a nie osobną zmianą trybu przed stanem stworka, którego jeszcze nie zna.
      creature.setBehavior(behavior);
      creature.subscribe((event) => {
        if (event.type !== 'behavior') return;
        adoptBehavior(event.name);
        sendCreature(false);
      });
      // Tryb, który na tym rysunku nie wszedł, nie daje zdarzenia — panel bierze stan z odczytu.
      adoptBehavior(creature.behavior());
      creature.start();
      sendCreature(true);
      return true;
    },

    /**
     * Przycisk zachowania (D-06): prośba do silnika — wciśnięty przycisk przełącza dopiero zdarzenie zmiany
     * (K-3), więc tryb, który nie wszedł, nie zostaje wciśnięty. Przy sterach u gościa — nic.
     * @param {string} name
     */
    requestBehavior(name) {
      if (!guestSteers) creature?.setBehavior(name);
    },

    /**
     * Stuknięcie w pole stworka (E6-00, K-3): punkt ekranu w jednostkach rysunku i szturchnięcie w trybie
     * wybranym w widoku (D-20); stuknięcie obok stworka nie trafia w jego sylwetkę i niczego nie robi — tak samo
     * jak każde stuknięcie hosta przy sterach u gościa.
     * @param {number} clientX
     * @param {number} clientY
     * @param {'spring' | 'push'} mode
     */
    poke(clientX, clientY, mode) {
      if (guestSteers) return;
      const point = creature?.clientToDrawing(clientX, clientY);
      if (point) creature.poke(point.x, point.y, mode);
    },

    /**
     * Kursor i palec nad polem stworka (E6-05, D-06): punkt w jednostkach rysunku to wejście 'point' (K-3)
     * w każdym trybie — podążanie (E6-03) ma go od razu po wybraniu, pozostałe tryby go nie czytają. Punkt,
     * którego scena nie przeliczy (null), kasuje wejście; nowy stworek z OŻYW startuje bez wejść i dostaje
     * punkt z następnym ruchem nad polem. Przy sterach u gościa kursor hosta niczego nie wskazuje ani nie
     * kasuje — punkt należy do gościa.
     * @param {number} clientX
     * @param {number} clientY
     */
    point(clientX, clientY) {
      if (creature && !guestSteers) creature.input('point', creature.clientToDrawing(clientX, clientY));
    },

    /** Wskaźnik zszedł z pola stworka: wejście 'point' znika (przy sterach u gościa — nic). */
    pointGone() {
      if (!guestSteers) creature?.input('point', null);
    },

    /**
     * Przełącznik sterów (E6-07, D-21): oddać można tylko połączonemu gościowi; gość dowiaduje się o zmianie
     * z wiadomości `control` (K-2), a przełącznik pokazuje stan dopiero z showControl.
     * @param {boolean} granted true — oddaj gościowi, false — odbierz
     */
    grantControl(granted) {
      if (destroyed || (granted && !guestPresent())) return;
      if (changeSteering(granted)) trySend(() => network.current?.send({ type: 'control', granted }));
      showSteering();
    },

    /** Koniec ekranu hosta: takt póz, stworek (jego pętla animacji, §4.4) i podpięta sesja. Potem metody są puste. */
    destroy() {
      if (destroyed) return;
      destroyed = true;
      stopPoses();
      network.release();
      creature?.destroy();
      creature = null;
    },
  };
}

/**
 * Sesja stworka u gościa: lustro stworka hosta w miejscu kartki (E6-06, D-02) i stery od hosta (E6-07, D-21).
 * Lustro powstaje z pełnego stanu `creature` (migawka i szkielet hosta), a pozy dostaje z wiadomości `pose`
 * (K-2). Jego pętla działa tylko, gdy lustro widać i jest połączenie — po zerwaniu zamiera na ostatniej klatce,
 * a po powitaniu host przysyła stan od nowa. Stery żyją tyle, co połączenie: każde zerwanie kończy je od razu,
 * a nowe połączenie zaczyna bez nich (host po powitaniu też steruje sam) — bez wiadomości, która mogłaby nie
 * dojść. Bez sterów polecenia gościa nigdzie nie idą.
 * @param {{
 *   createMirror: (drawing: object, skeleton: object) => ReturnType<typeof import('../creature/creature.js').createCreatureMirror>,
 *   clock: Pick<Clock, 'nextFrame'>,
 *   showCreature: () => void,
 *   showSheet: () => void,
 *   showBehavior: (name: string) => void,
 *   showControl: (granted: boolean) => void,
 * }} options
 *   createMirror — lustro na migawce i szkielecie hosta (K-3; rzuca, gdy szkielet nie pasuje do migawki);
 *   clock — klatki pompy punktu; showCreature — lustro zamiast kartki (widok może je odłożyć do końca kreski);
 *   showSheet — kartka; showBehavior — tryb stworka hosta; showControl — stery od hosta. Widok zgłasza
 *   pokazanie i schowanie lustra przez setMirrorShown — także w środku showCreature i showSheet.
 */
export function createGuestCreatureSession({ createMirror, clock, showCreature, showSheet, showBehavior, showControl }) {
  let mirror = null;
  let mirrorNumber = 0; // numer stworka w lustrze (K-2); 0 — lustra nie ma
  let mirrorShown = false;
  let connected = false;
  let steering = false;
  let destroyed = false;

  const network = createAttachment((event) => onConnectionEvent(event));

  const runMirror = () => {
    if (mirrorShown && connected) mirror?.start();
    else mirror?.stop();
  };
  const dropMirror = () => {
    mirror?.destroy();
    mirror = null;
    mirrorNumber = 0;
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
  let cancelFrame = null; // odwołanie czekającej klatki pompy
  let pointSentAt = -Infinity; // czas klatki ostatniej wysyłki
  let pointHeld = false; // host ma od gościa punkt, którego jeszcze nie skasował
  const sendPoint = (frameTime) => {
    cancelFrame = null;
    if (!pointWaiting) return;
    if (frameTime - pointSentAt < poseIntervalMs) {
      cancelFrame = clock.nextFrame(sendPoint);
      return;
    }
    const point = mirror?.clientToDrawing(pointX, pointY);
    if (!point) {
      pointWaiting = false;
      return;
    }
    if (trySend(() => network.current?.sendLatest({ type: 'point', x: point.x, y: point.y }))) {
      pointWaiting = false;
      pointHeld = true;
      pointSentAt = frameTime;
    } else if (connected) {
      cancelFrame = clock.nextFrame(sendPoint);
    } else {
      pointWaiting = false;
    }
  };
  const cancelPoint = () => {
    cancelFrame?.();
    cancelFrame = null;
    pointWaiting = false;
  };
  // Koniec wskazywania. Punkt, który jeszcze czeka (stuknięcie, odstęp między punktami, zatkane łącze), idzie
  // najpierw zwykłym send: podążanie czyta stuknięcie jako „chodź tu” i dochodzi do ostatniego punktu — jak po
  // stuknięciu hosta, dla którego punkt ustawia już samo wciśnięcie.
  const dropPoint = () => {
    if (pointWaiting && steering) {
      const point = mirror?.clientToDrawing(pointX, pointY);
      if (point && trySend(() => network.current?.send({ type: 'point', x: point.x, y: point.y }))) pointHeld = true;
    }
    cancelPoint();
    if (pointHeld && steering) trySend(() => network.current?.send({ type: 'point' }));
    pointHeld = false;
  };
  const setSteering = (granted) => {
    if (granted === steering) return;
    steering = granted;
    // Odebrane stery kasują punkt po stronie hosta; tu przepada tylko to, co czekało na wysyłkę.
    cancelPoint();
    pointHeld = false;
    showControl(granted);
    // Oddane stery gość ma zobaczyć (E6-07): przy kartce po „Rysuj dalej” wraca do lustra stworka — jak po
    // OŻYW, dopiero po skończonej kresce. Inaczej nikt by nie sterował: host oddał stery, a gość ich nie widzi.
    if (granted && mirror) showCreature();
  };

  // Stan stworka hosta (K-2 `creature`). Pełny buduje nowe lustro (najpierw nowe, potem zniszczenie starego,
  // jak OŻYW u hosta): nowy numer — kolejne OŻYW — pokazuje stworka zamiast kartki, a ten sam (ponowne
  // powitanie) tylko odbudowuje lustro i zostawia gościa przy tym, co oglądał. Bez stworka u hosta — kartka.
  const showHostCreature = (message) => {
    if (!message.alive) {
      dropMirror();
      showSheet();
      return;
    }
    if (message.drawing) {
      let next;
      try {
        next = createMirror(message.drawing, message.skeleton);
      } catch (error) {
        // Szkielet, który nie pasuje do migawki, to błąd programu po stronie hosta: zostaje kartka.
        logger.error('creature', error);
        dropMirror();
        showSheet();
        return;
      }
      const isNew = message.number !== mirrorNumber;
      mirror?.destroy();
      mirror = next;
      mirrorNumber = message.number;
      if (isNew) showCreature();
      runMirror();
    }
    if (message.number === mirrorNumber && message.behavior) showBehavior(message.behavior);
  };

  // Wiadomości hosta poza rysunkiem: stan stworka i pozy dla lustra — poza innego stworka przepada — oraz stery.
  const onHostMessage = (message) => {
    if (message.type === 'creature') showHostCreature(message);
    else if (message.type === 'pose' && message.number === mirrorNumber) mirror?.push(message);
    else if (message.type === 'control') setSteering(message.granted);
  };

  // Stan połączenia — z jego zdarzeń, a także przy podpięciu i odpięciu sieci (bez sieci: brak połączenia).
  const followState = (state) => {
    connected = state === 'connected';
    if (!connected) setSteering(false); // zerwanie kończy stery, a następne powitanie zaczyna bez nich
    runMirror();
  };

  function onConnectionEvent(event) {
    if (event.type === 'state') followState(event.state);
    else if (event.type === 'message') onHostMessage(event.message);
  }

  return {
    /**
     * Podpina połączenie gościa (network.js) w miejsce poprzedniego.
     * @param {NetworkSession} next
     * @returns {() => void} odpięcie: koniec słuchania tego połączenia i wysyłania przez nie
     */
    attach(next) {
      if (destroyed) return () => {};
      const detach = network.attach(next);
      followState(next.state);
      return () => {
        if (detach()) followState(null);
      };
    },

    /**
     * Widok pokazał albo schował lustro (także „Rysuj dalej”): pętla lustra działa tylko, gdy je widać,
     * a schowane lustro kończy wskazywanie palcem — palec nic już nie wskazuje.
     * @param {boolean} shown
     */
    setMirrorShown(shown) {
      if (destroyed) return;
      mirrorShown = shown;
      runMirror();
      if (!shown) dropPoint();
    },

    /**
     * Przycisk zachowania w sterach (K-2 `behavior-request`): prośba do hosta — wciśnięty przycisk przełącza
     * dopiero stan stworka od hosta.
     * @param {string} name
     */
    requestBehavior(name) {
      if (destroyed || !steering) return;
      trySend(() => network.current?.send({ type: 'behavior-request', name }));
    },

    /**
     * Stuknięcie w lustro (K-2 `poke`): punkt, zasięg i chwila pozy z lustra (pokeTarget, K-3 wersja 6) —
     * trafienie liczy host.
     * @param {number} clientX
     * @param {number} clientY
     * @param {'spring' | 'push'} mode
     */
    poke(clientX, clientY, mode) {
      if (destroyed || !steering) return;
      const target = mirror?.pokeTarget(clientX, clientY);
      if (target) {
        const { x, y, reach, seenAt } = target;
        trySend(() => network.current?.send({ type: 'poke', x, y, mode, reach, seenAt }));
      }
    },

    /**
     * Palec lub kursor nad lustrem: punkt dla podążania — wyśle go pompa punktu w najbliższej klatce, w której
     * minął odstęp.
     * @param {number} clientX
     * @param {number} clientY
     */
    point(clientX, clientY) {
      if (destroyed || !steering) return;
      pointX = clientX;
      pointY = clientY;
      pointWaiting = true;
      if (cancelFrame === null) cancelFrame = clock.nextFrame(sendPoint);
    },

    /** Wskazanego punktu już nie ma (palec lub kursor zszedł z lustra). */
    pointGone() {
      if (!destroyed) dropPoint();
    },

    /** Koniec ekranu gościa: połączenie, czekająca klatka i lustro (jego pętla, §4.4). Potem metody są puste. */
    destroy() {
      if (destroyed) return;
      destroyed = true;
      network.release();
      cancelPoint();
      dropMirror();
    },
  };
}
