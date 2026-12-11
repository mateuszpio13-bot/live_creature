// Publiczne API komunikacji host–gość (§3.3, §4.3) — reszta aplikacji zna tylko ten plik. Sesja hosta
// otwiera pokój i przyjmuje jednego gościa (D-01), sesja gościa dołącza do pokoju; obie podają swój stan
// i odebrane wiadomości K-2, a wysyłają wiadomości bez koperty (`guestId` dopisuje sesja). PeerJS zna
// tylko peer-manager.js, format wiadomości — protocol.js.
//
// Stan jest prawdziwy: „połączono” znaczy, że powitanie (hello → welcome) przeszło w obie strony, a puls
// (ping/pong) pilnuje, że połączenie wciąż żyje. Sesja jest jednorazowa: po błędzie, rozłączeniu albo
// zamknięciu nie wraca do życia. Gość łączy się przez createGuestConnection, które po zerwaniu samo tworzy
// kolejne sesje z tym samym `guestId` (host rozpoznaje w nich tego samego gościa). Pokój hosta przeżywa
// utratę serwera sygnalizacji (rejestruje się ponownie) i odświeżenie strony (odzyskuje dawny kod).
//
// Rysunek na żywo: sesja, która dostała model rysunku, sama go synchronizuje — gość wysyła migawkę po
// każdym przyjęciu przez hosta i na jego prośbę, a potem zmiany (transport-queue.js); host nanosi je na
// swój model (drawing-receiver.js). Wiadomości rysunku nie trafiają wtedy do subskrybentów: aplikacja
// czyta rysunek z modelu.

import { APP_CONFIG } from '../config/app-config.js';
import { logger } from '../utils/logger.js';
import { createDrawingReceiver } from './drawing-receiver.js';
import { openPeer as openPeerWithPeerJs } from './peer-manager.js';
import { createGuestId, createMessageDecoder, encodeMessage, isValidGuestId } from './protocol.js';
import { generateRoomCode, isValidRoomCode } from './room-code.js';
import { createTransportQueue } from './transport-queue.js';

// Kod pokoju i identyfikator gościa — reszta aplikacji bierze te funkcje stąd, a nie z modułów wewnętrznych.
export { guestSearch, guestUrl, isValidRoomCode, roomCodeFromInput, roomCodeFromSearch } from './room-code.js';
export { createGuestId, isValidGuestId } from './protocol.js';

const {
  maxRoomCodeAttempts,
  handshakeTimeoutMs,
  closeLingerMs,
  heartbeatIntervalMs,
  heartbeatTimeoutMs,
  reconnectDelaysMs,
  reconnectWindowMs,
  sendHighWaterBytes,
} = APP_CONFIG.network;
// Tyle pulsów z rzędu bez żadnej ramki znaczy zerwanie — cisza trwa wtedy co najmniej heartbeatTimeoutMs.
const SILENT_BEATS_LIMIT = Math.ceil(heartbeatTimeoutMs / heartbeatIntervalMs);

// Brak internetu, zły kod czy zajęty pokój to zwykłe sytuacje użytkownika: widzi je w komunikacie, a konsola
// dostaje je tylko w trybie diagnostycznym. Błąd programu i brak pliku biblioteki trafiają do niej zawsze.
function logFailure(failure) {
  const isAppFault = !failure?.code || failure.code === 'internal' || failure.code === 'library';
  (isAppFault ? logger.error : logger.info)('network', failure);
}

/**
 * @typedef {{ type: 'state', state: string, error: string | null, roomCode: string | null }
 *   | { type: 'message', message: { type: string, guestId: string, [field: string]: unknown } }
 *   | { type: 'welcome', guestId: string }} SessionEvent
 *   `state` — po każdej zmianie stanu; `error` — kod błędu przy stanie `error` (kody z peer-manager.js
 *   i te z opisów sesji poniżej). `message` — wiadomość od drugiej strony poza powitaniem i pożegnaniem.
 *   `welcome` (tylko sesja hosta, E6-06) — host przyjął gościa, także tego samego ponownie (odświeżenie
 *   strony, powrót po zerwaniu), gdy stan zostaje `connected`: gość zaczyna od zera, więc aplikacja wysyła mu
 *   pełny stan, np. stworka.
 */

// Wielu odbiorców; błąd jednego nie zatrzymuje pozostałych ani obsługi sieci.
function createSubscribers() {
  const listeners = new Set();
  return {
    emit(event) {
      for (const listener of [...listeners]) {
        try {
          listener(event);
        } catch (error) {
          logger.error('network', error);
        }
      }
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

// Wysyła wiadomość ramka po ramce; false, gdy połączenie jest już zamknięte.
function sendOver(link, message) {
  return encodeMessage(message).every((frame) => link.send(frame));
}

// Pożegnanie lub odmowa, a połączenie zamyka się chwilę później — inaczej wiadomość mogłaby nie dojść.
function sendAndClose(link, message) {
  sendOver(link, message);
  setTimeout(() => link.close(), closeLingerMs);
}

/**
 * Puls przyjętego połączenia (§4.3: stan ma być prawdziwy). Co heartbeatIntervalMs wysyła `ping`; na cudzy
 * `ping` sesja odpowiada `pong` od razu po odbiorze, bez zegara — więc odpowiedź przychodzi także z karty
 * w tle, której przeglądarka spowalnia zegary. Każda odebrana ramka znaczy, że druga strona żyje; cisza
 * przez co najmniej heartbeatTimeoutMs — że połączenie jest martwe, choć WebRTC tego nie zgłosił. Wtedy
 * raz wywołuje onSilence. Powtarzany setTimeout zamiast setInterval: jeden rodzaj zegara w całej sesji.
 * @param {{ ping: (seq: number) => void, onSilence: () => void }} handlers
 * @returns {{ heard: () => void, stop: () => void }} heard — po każdej odebranej ramce
 */
function startHeartbeat({ ping, onSilence }) {
  let seq = 0;
  let heard = true; // puls rusza tuż po powitaniu, czyli po odebranej wiadomości
  let silentBeats = 0;
  let timer = null;
  const beat = () => {
    silentBeats = heard ? 0 : silentBeats + 1;
    heard = false;
    if (silentBeats >= SILENT_BEATS_LIMIT) {
      timer = null;
      onSilence();
      return;
    }
    ping(seq);
    seq += 1;
    timer = setTimeout(beat, heartbeatIntervalMs);
  };
  timer = setTimeout(beat, heartbeatIntervalMs);
  return {
    heard() {
      heard = true;
    },
    stop() {
      clearTimeout(timer);
      timer = null;
    },
  };
}

/**
 * Sesja hosta: rejestruje pokój na serwerze i przyjmuje gościa. Kod pokoju losuje (zajęty losuje od nowa),
 * a dostała dawny kod (odświeżenie strony) — najpierw próbuje go odzyskać: gość ma ten kod i sam do niego
 * wraca. Serwer może jeszcze chwilę trzymać rejestrację poprzedniej strony, więc zajęty dawny kod sesja
 * ponawia w odstępach `reconnectDelaysMs`, póki mieszczą się w `reconnectWindowMs`; potem — np. gdy kodu
 * używa zduplikowana karta — losuje nowy. Po utracie serwera sygnalizacji rejestruje się ponownie
 * pod tym samym kodem, w tych samych odstępach i bez limitu czasu: pokój żyje, póki żyje karta.
 * Stany: `idle` → `opening` → `waiting` (pokój otwarty, bez gościa) ⇄ `connecting` (gość się wita)
 * ⇄ `connected`; `reconnecting` — dawny kod jeszcze zajęty albo, bez gościa, pokój bez serwera (nikt nowy nie
 * dołączy; przyjęty gość rysuje dalej, więc wtedy stan zostaje `connected`); końcowe: `error` (kod
 * z peer-manager.js) i `closed`.
 * @param {{ drawing?: ReturnType<typeof import('../drawing/strokes.js').createDrawing>, roomCode?: string | null, openPeer?: typeof openPeerWithPeerJs }} [options]
 *   drawing — model, na który sesja nanosi rysunek gościa (bez niego wiadomości rysunku idą do subskrybentów);
 *   roomCode — dawny kod tego pokoju (np. sprzed odświeżenia strony); openPeer — w testach atrapa sieci
 */
export function createHostSession({ drawing, roomCode: previousCode = null, openPeer = openPeerWithPeerJs } = {}) {
  const subscribers = createSubscribers();
  let state = 'idle';
  let error = null;
  let roomCode = null;
  let peer = null;
  /**
   * @type {{ guestId: string, link: import('./peer-manager.js').Link, heartbeat: ReturnType<typeof startHeartbeat> } | null}
   *   przyjęty gość i puls jego połączenia
   */
  let guest = null;
  /** połączenia, które czekają na powitanie → zegar, po którym połączenie bez powitania jest zamykane */
  const greeting = new Map();
  /** peer odłączony od serwera sygnalizacji — pokój działa, ale nikt nowy go nie znajdzie */
  let signalingLost = false;
  /** kolejne nieudane ponowne rejestracje — wyznaczają odstęp następnej */
  let signalingAttempts = 0;
  /** czekanie na ponowną rejestrację albo na następną próbę dawnego kodu */
  let timer = null;
  let cancelWait = () => {};
  // Jeden odbiornik na pokój: każde przyjęcie gościa zaczyna się od jego migawki, która ustawia stan od nowa.
  const receiver = drawing
    ? createDrawingReceiver(drawing, { requestSnapshot: () => sendToGuest({ type: 'snapshot-request' }) })
    : null;

  const isOver = () => state === 'error' || state === 'closed';

  function setState(next, code = null) {
    if (state === next && error === code) return;
    state = next;
    error = code;
    subscribers.emit({ type: 'state', state, error, roomCode });
  }

  // Stan otwartego pokoju wynika wprost z tego, czy jest gość, czy ktoś się właśnie wita i czy pokój
  // jest osiągalny przez serwer.
  function refreshState() {
    if (isOver() || !peer) return;
    setState(guest ? 'connected' : greeting.size > 0 ? 'connecting' : signalingLost ? 'reconnecting' : 'waiting');
  }

  // Zegar tej sesji (ponowna rejestracja, kolejna próba dawnego kodu) — jeden naraz, odwoływany przy końcu.
  function stopTimer() {
    clearTimeout(timer);
    timer = null;
    cancelWait();
  }

  // Czekanie, które zamknięcie sesji przerywa od razu (open() sprawdza potem, czy sesja jeszcze trwa).
  function wait(ms) {
    return new Promise((resolve) => {
      cancelWait = () => {
        cancelWait = () => {};
        resolve();
      };
      timer = setTimeout(() => {
        timer = null;
        cancelWait();
      }, ms);
    });
  }

  const delayAfter = (attempts) => reconnectDelaysMs[Math.min(attempts, reconnectDelaysMs.length - 1)];

  // Peer odłączony od serwera: ponowna rejestracja po odstępie. Nieudana kończy się kolejnym `signaling-lost`,
  // a ten planuje następną — z coraz dłuższym odstępem.
  function scheduleSignalingRetry() {
    if (timer) return;
    const delay = delayAfter(signalingAttempts);
    signalingAttempts += 1;
    timer = setTimeout(retrySignaling, delay);
  }

  function retrySignaling() {
    stopTimer();
    if (!isOver() && peer && signalingLost) peer.reconnect();
  }

  // Gość przestaje być przyjęty (pożegnanie, zerwanie, zastąpienie, koniec pokoju) — razem z jego pulsem.
  function releaseGuest() {
    guest?.heartbeat.stop();
    guest = null;
  }

  // Koniec pokoju odwołuje też zegary powitań — inaczej kilka sekund później zamykałyby połączenia
  // pokoju, którego już nie ma, i zapisywały o tym ostrzeżenie.
  function stopGreetings() {
    for (const greetingTimer of greeting.values()) clearTimeout(greetingTimer);
    greeting.clear();
  }

  function fail(code) {
    if (isOver()) return;
    setState('error', code);
    stopTimer();
    peer?.destroy();
    peer = null;
    releaseGuest();
    stopGreetings();
  }

  // Cisza od przyjętego gościa znaczy, że zniknął bez pożegnania (zasięg, zamarła karta): pokój wraca
  // do czekania, a ten sam gość może wrócić nowym połączeniem.
  function watchGuest(link, guestId) {
    return startHeartbeat({
      ping: (seq) => sendOver(link, { type: 'ping', guestId, seq }),
      onSilence: () => {
        if (guest?.link !== link) return;
        logger.info('network', `Gość milczy od ${heartbeatTimeoutMs / 1000} s — zamykam połączenie.`);
        releaseGuest();
        link.close();
        refreshState();
      },
    });
  }

  function handlePeerEvent(event) {
    if (event.type === 'incoming') {
      acceptLink(event.link);
    } else if (event.type === 'signaling-lost') {
      // Otwarte połączenie z gościem działa dalej, ale nikt nowy (ani ten sam gość po zerwaniu) nie znajdzie
      // pokoju, dopóki peer nie zarejestruje się ponownie.
      if (!signalingLost) logger.info('network', 'Utracono serwer sygnalizacji — rejestruję pokój ponownie.');
      signalingLost = true;
      refreshState();
      scheduleSignalingRetry();
    } else if (event.type === 'signaling-restored') {
      logger.info('network', 'Pokój znów jest zarejestrowany na serwerze.');
      signalingLost = false;
      signalingAttempts = 0;
      stopTimer();
      refreshState();
    } else if (event.type === 'error') {
      logFailure(event.error);
    }
  }

  function acceptLink(link) {
    if (isOver()) {
      link.close();
      return;
    }
    const decoder = createMessageDecoder({ sender: 'guest' });
    let acceptedId = null;
    // Po odmowie lub zerwaniu powitania dalsze ramki tego połączenia nic już nie znaczą — także ponowne
    // `hello` w chwili, zanim połączenie faktycznie się zamknie.
    let dropped = false;

    const stopGreeting = () => {
      clearTimeout(greeting.get(link));
      greeting.delete(link);
    };
    const drop = (message) => {
      if (message) logger.warn('network', message);
      dropped = true;
      stopGreeting();
      link.close();
      refreshState();
    };
    // Połączenie, które się nie przywita, nie może blokować pokoju.
    greeting.set(link, setTimeout(() => drop('Gość nie przywitał się na czas — zamykam połączenie.'), handshakeTimeoutMs));
    refreshState();

    const refuse = (guestId, reason) => {
      dropped = true;
      stopGreeting();
      sendAndClose(link, { type: 'reject', guestId, reason });
      refreshState();
    };

    function greet(message) {
      stopGreeting();
      if (guest && guest.guestId !== message.guestId) {
        refuse(message.guestId, 'room-busy');
        return;
      }
      // Ten sam gość nowym połączeniem (np. po odświeżeniu strony): stare połączenie jest martwe
      // albo zaraz będzie, więc nowe je zastępuje.
      const previous = guest;
      guest = { guestId: message.guestId, link, heartbeat: watchGuest(link, message.guestId) };
      acceptedId = message.guestId;
      previous?.heartbeat.stop();
      previous?.link.close();
      sendOver(link, { type: 'welcome', guestId: acceptedId });
      refreshState();
      // Po stanie: słuchacz, który od razu wyśle gościowi pełny stan, widzi już pokój z gościem.
      subscribers.emit({ type: 'welcome', guestId: acceptedId });
    }

    function handleMessage(message) {
      if (!acceptedId) {
        if (message.type === 'hello') greet(message);
        else logger.warn('network', `Wiadomość ${message.type} przed powitaniem — pomijam.`);
        return;
      }
      if (guest?.link !== link) return; // połączenie zastąpione nowszym
      if (message.guestId !== acceptedId) {
        logger.warn('network', 'Wiadomość z cudzym identyfikatorem gościa — pomijam.');
      } else if (message.type === 'bye') {
        releaseGuest();
        link.close();
        refreshState();
      } else if (message.type === 'ping') {
        sendOver(link, { type: 'pong', guestId: acceptedId, seq: message.seq });
      } else if (message.type === 'pong') {
        // Odpowiedź na puls — gość żyje, a to już policzyła sama odebrana ramka.
      } else if (message.type !== 'hello' && !receiver?.apply(message)) {
        subscribers.emit({ type: 'message', message });
      }
    }

    function handleDecodeError(result) {
      if (result.error === 'protocol-version' && !acceptedId && result.guestId) {
        // Inna wersja aplikacji u gościa: odmowa (jego dekoder i tak rozpozna inną wersję) i rozłączenie.
        refuse(result.guestId, 'protocol');
      } else if (!acceptedId) {
        drop(`Nieczytelne powitanie (${result.error}) — zamykam połączenie.`);
      } else {
        logger.warn('network', `Odrzucona ramka od gościa (${result.error}).`);
        if (result.detail) logger.info('network', result.detail);
      }
    }

    link.listen((event) => {
      if (isOver()) return;
      if (event.type === 'close') {
        stopGreeting();
        if (guest?.link === link) releaseGuest();
        refreshState();
      } else if (event.type === 'data' && !dropped) {
        if (guest?.link === link) guest.heartbeat.heard();
        const result = decoder.decode(event.data);
        if (result.status === 'message') handleMessage(result.message);
        else if (result.status === 'error') handleDecodeError(result);
      }
    });
  }

  function sendToGuest(message) {
    if (!guest || isOver()) return false;
    return sendOver(guest.link, { ...message, guestId: guest.guestId });
  }

  return {
    get state() {
      return state;
    },
    get error() {
      return error;
    },
    get roomCode() {
      return roomCode;
    },
    /** Identyfikator przyjętego gościa albo null. */
    get guestId() {
      return guest?.guestId ?? null;
    },
    subscribe: subscribers.subscribe,

    /**
     * Otwiera pokój. Wynik podają też zdarzenia stanu.
     * @returns {Promise<string | null>} kod pokoju albo null (błąd lub zamknięcie w trakcie)
     */
    async open() {
      if (state !== 'idle') throw new Error('Sesja hosta otwiera pokój tylko raz.');
      setState('opening');
      const startedAt = Date.now();
      let reclaiming = isValidRoomCode(previousCode);
      let reclaimAttempts = 0;
      let freshAttempts = 0;
      for (;;) {
        const code = reclaiming ? previousCode : generateRoomCode();
        try {
          const handle = await openPeer({ roomCode: code });
          if (isOver()) {
            handle.destroy();
            return null;
          }
          peer = handle;
          roomCode = code;
          peer.listen(handlePeerEvent);
          refreshState();
          return code;
        } catch (openError) {
          if (isOver()) return null;
          if (openError?.code === 'room-code-taken') {
            if (reclaiming) {
              const delay = delayAfter(reclaimAttempts);
              reclaimAttempts += 1;
              if (Date.now() + delay - startedAt <= reconnectWindowMs) {
                setState('reconnecting');
                await wait(delay);
                if (isOver()) return null;
                continue;
              }
              logger.info('network', 'Dawny kod pokoju wciąż zajęty — losuję nowy.');
              reclaiming = false;
              continue;
            }
            freshAttempts += 1;
            if (freshAttempts < maxRoomCodeAttempts) continue;
          }
          logFailure(openError);
          fail(openError?.code ?? 'internal');
          return null;
        }
      }
    },

    /**
     * Wysyła wiadomość do przyjętego gościa; `guestId` dopisuje sesja.
     * @param {{ type: string, [field: string]: unknown }} message
     * @returns {boolean} false, gdy gościa nie ma albo połączenie jest zamknięte
     */
    send: sendToGuest,

    /**
     * Wysyła wiadomość, która za chwilę i tak się zdezaktualizuje (poza stworka, E6-06), tylko gdy łącze
     * nadąża: przy zatkanym kanale (w buforze ponad `sendHighWaterBytes`) wiadomość przepada, zamiast
     * wydłużać kolejkę — następna zastąpi ją świeższą. `guestId` dopisuje sesja.
     * @param {{ type: string, [field: string]: unknown }} message
     * @returns {boolean} false, gdy gościa nie ma, połączenie jest zamknięte albo łącze nie nadąża
     */
    sendLatest(message) {
      if (!guest || isOver() || guest.link.bufferedAmount() > sendHighWaterBytes) return false;
      return sendToGuest(message);
    },

    /**
     * Sygnał, że warto spróbować teraz (powrót sieci, powrót na kartę): pokój bez serwera rejestruje się
     * od razu, zamiast czekać na odstęp. W innych stanach nic nie robi.
     */
    nudge() {
      if (signalingLost) retrySignaling();
    },

    /** Zamyka pokój: gość dostaje pożegnanie, a połączenie znika chwilę później. */
    close() {
      if (isOver()) return;
      const handle = peer;
      if (guest) sendOver(guest.link, { type: 'bye', guestId: guest.guestId });
      setState('closed');
      stopTimer();
      peer = null;
      releaseGuest();
      stopGreetings();
      if (handle) setTimeout(() => handle.destroy(), closeLingerMs);
    },
  };
}

/**
 * Sesja gościa: łączy się z pokojem i wita się z hostem.
 * Stany: `idle` → `connecting` → `connected`; końcowe: `disconnected` (połączenie zerwane po powitaniu),
 * `error` i `closed`. Kody błędów poza tymi z peer-manager.js: `invalid-code` (kod w złym formacie, bez
 * łączenia), `room-busy` (pokój ma już gościa), `protocol` (inna wersja aplikacji u hosta), `handshake`
 * (host nie odpowiedział na powitanie), `room-closed` (host zamknął pokój).
 * @param {{ guestId?: string, drawing?: ReturnType<typeof import('../drawing/strokes.js').createDrawing>, openPeer?: typeof openPeerWithPeerJs }} [options]
 *   drawing — model, który sesja wysyła hostowi (bez niego `snapshot-request` idzie do subskrybentów);
 *   openPeer — w testach atrapa sieci
 */
export function createGuestSession({ guestId = createGuestId(), drawing, openPeer = openPeerWithPeerJs } = {}) {
  if (!isValidGuestId(guestId)) throw new TypeError('Nieprawidłowy identyfikator gościa.');
  const subscribers = createSubscribers();
  let state = 'idle';
  let error = null;
  let roomCode = null;
  let peer = null;
  let link = null;
  let timer = null;
  let settleJoin = () => {};
  /** wysyłka rysunku — tylko w stanie `connected` */
  let transport = null;
  /** puls połączenia — tylko w stanie `connected` */
  let heartbeat = null;

  const isOver = () => state === 'error' || state === 'closed' || state === 'disconnected';

  // Zaległe zmiany przepadają razem z połączeniem: następna sesja zaczyna od migawki. Puls kończy się z nim.
  function stopTransport() {
    transport?.destroy();
    transport = null;
    heartbeat?.stop();
    heartbeat = null;
  }

  function setState(next, code = null) {
    if (state === next && error === code) return;
    state = next;
    error = code;
    subscribers.emit({ type: 'state', state, error, roomCode });
  }

  // Koniec sesji: stan końcowy i zwolnienie połączenia (bez czekania — nic już nie wysyłamy).
  function finish(next, code = null) {
    if (isOver()) return;
    clearTimeout(timer);
    stopTransport();
    setState(next, code);
    peer?.destroy();
    peer = null;
    link = null;
    settleJoin(false);
  }

  function handleMessage(message) {
    if (message.guestId !== guestId) {
      logger.warn('network', 'Wiadomość do innego gościa — pomijam.');
    } else if (state === 'connecting') {
      if (message.type === 'welcome') {
        clearTimeout(timer);
        const opened = link;
        // Migawka jest pierwszą wiadomością po powitaniu (K-2) — host buduje na niej dalsze zmiany.
        if (drawing) {
          transport = createTransportQueue(drawing, {
            send: (change) => sendOver(opened, { ...change, guestId }),
            bufferedAmount: () => opened.bufferedAmount(),
          });
          transport.sendSnapshot();
        }
        // Cisza od hosta: zamknięta pokrywa laptopa, utracony zasięg — rozłączenie, którego WebRTC nie zgłosił.
        heartbeat = startHeartbeat({
          ping: (seq) => sendOver(opened, { type: 'ping', guestId, seq }),
          onSilence: () => {
            logger.info('network', `Host milczy od ${heartbeatTimeoutMs / 1000} s — połączenie zerwane.`);
            finish('disconnected');
          },
        });
        setState('connected');
        settleJoin(true);
      } else if (message.type === 'reject') {
        finish('error', message.reason === 'room-busy' ? 'room-busy' : 'protocol');
      } else {
        logger.warn('network', `Wiadomość ${message.type} przed powitaniem — pomijam.`);
      }
    } else if (message.type === 'bye') {
      finish('error', 'room-closed');
    } else if (message.type === 'snapshot-request' && transport) {
      transport.sendSnapshot();
    } else if (message.type === 'ping') {
      sendOver(link, { type: 'pong', guestId, seq: message.seq });
    } else if (message.type === 'pong') {
      // Odpowiedź na puls — host żyje, a to już policzyła sama odebrana ramka.
    } else if (message.type !== 'welcome') {
      subscribers.emit({ type: 'message', message });
    }
  }

  function handleLinkEvent(decoder, event) {
    if (isOver()) return;
    if (event.type === 'close') {
      // Zamknięcie w trakcie powitania bez odmowy: host nie przyjął połączenia.
      finish(state === 'connected' ? 'disconnected' : 'error', state === 'connected' ? null : 'handshake');
    } else if (event.type === 'data') {
      heartbeat?.heard();
      const result = decoder.decode(event.data);
      if (result.status === 'message') handleMessage(result.message);
      else if (result.status === 'error' && result.error === 'protocol-version') finish('error', 'protocol');
      else if (result.status === 'error') logger.warn('network', `Odrzucona ramka od hosta (${result.error}).`);
    }
  }

  return {
    get state() {
      return state;
    },
    get error() {
      return error;
    },
    get roomCode() {
      return roomCode;
    },
    guestId,
    subscribe: subscribers.subscribe,

    /**
     * Dołącza do pokoju. Wynik podają też zdarzenia stanu.
     * @param {string} code kod pokoju (ujednolicony — roomCodeFromInput / roomCodeFromSearch)
     * @returns {Promise<boolean>} true po przyjęciu przez hosta
     */
    async join(code) {
      if (state !== 'idle') throw new Error('Sesja gościa dołącza tylko raz.');
      roomCode = code;
      if (!isValidRoomCode(code)) {
        setState('error', 'invalid-code');
        return false;
      }
      setState('connecting');
      const joined = new Promise((resolve) => {
        settleJoin = (value) => {
          settleJoin = () => {};
          resolve(value);
        };
      });
      try {
        const handle = await openPeer();
        if (isOver()) {
          handle.destroy();
          return false;
        }
        peer = handle;
        // Utrata serwera po połączeniu nie szkodzi: kanał z hostem działa bez niego, a każda następna próba
        // rejestruje nowego peera. Błąd idzie do dziennika według rodzaju (logFailure).
        peer.listen((event) => {
          if (event.type === 'error') logFailure(event.error);
        });
        const opened = await peer.connect(code);
        if (isOver()) return false;
        link = opened;
      } catch (joinError) {
        if (!isOver()) logFailure(joinError);
        finish('error', joinError?.code ?? 'internal');
        return false;
      }
      const decoder = createMessageDecoder({ sender: 'host' });
      link.listen((event) => handleLinkEvent(decoder, event));
      timer = setTimeout(() => finish('error', 'handshake'), handshakeTimeoutMs);
      sendOver(link, { type: 'hello', guestId });
      return joined;
    },

    /**
     * Wysyła wiadomość do hosta; `guestId` dopisuje sesja.
     * @param {{ type: string, [field: string]: unknown }} message
     * @returns {boolean} false przed powitaniem i po rozłączeniu
     */
    send(message) {
      if (state !== 'connected') return false;
      return sendOver(link, { ...message, guestId });
    },

    /**
     * Wysyła wiadomość, która za chwilę i tak się zdezaktualizuje (punkt palca na lustrze, E6-07), tylko gdy
     * łącze nadąża — jak `sendLatest` sesji hosta: przy zatkanym kanale wiadomość przepada, zamiast wydłużać
     * kolejkę przed kreskami rysunku. `guestId` dopisuje sesja.
     * @param {{ type: string, [field: string]: unknown }} message
     * @returns {boolean} false przed powitaniem, po rozłączeniu i gdy łącze nie nadąża
     */
    sendLatest(message) {
      if (state !== 'connected' || link.bufferedAmount() > sendHighWaterBytes) return false;
      return sendOver(link, { ...message, guestId });
    },

    /** Opuszcza pokój: host dostaje pożegnanie, a połączenie znika chwilę później. */
    close() {
      if (isOver()) return;
      clearTimeout(timer);
      stopTransport();
      const handle = peer;
      if (state === 'connected') sendOver(link, { type: 'bye', guestId });
      setState('closed');
      peer = null;
      link = null;
      settleJoin(false);
      if (handle) setTimeout(() => handle.destroy(), closeLingerMs);
    },
  };
}

// Błędy, po których seria ponownych prób trwa dalej: chwilowy brak sieci lub serwera, sieć bez P2P, pokój
// chwilowo nieobecny (host odświeża stronę) i host, który nie odpowiedział na powitanie. Odmowa, zamknięty
// pokój i błąd programu kończą serię — następna próba skończyłaby się tak samo.
const RECONNECTABLE_ERRORS = new Set(['signaling', 'p2p-failed', 'room-not-found', 'handshake']);

/**
 * Połączenie gościa z pokojem, które przeżywa zerwania (§1.2): kolejne jednorazowe sesje gościa z tym samym
 * `guestId` i tym samym rysunkiem. Po zerwaniu łączy się samo — próby w odstępach `reconnectDelaysMs`, dopóki
 * mieszczą się w `reconnectWindowMs` od zerwania — a każda udana sesja zaczyna od migawki, więc host dostaje
 * też kreski narysowane w przerwie. Pierwsze dołączenie się nie powtarza: jego błąd (np. pomyłkę w kodzie)
 * gość widzi od razu. Stany jak w sesji gościa i `reconnecting` (seria prób po zerwaniu); `disconnected` —
 * koniec połączenia, które już działało: seria bez skutku (kod błędu null albo `room-gone`, gdy ostatnia próba
 * nie zastała pokoju na serwerze — host zamknął kartę albo stracił internet) lub pożegnanie hosta
 * (`room-closed` — tego nikt nie ponawia); `error` — błąd dołączenia albo taki, którego ponawianie nie naprawi.
 * @param {Parameters<typeof createGuestSession>[0]} [options] jak w createGuestSession
 */
export function createGuestConnection({ guestId = createGuestId(), drawing, openPeer = openPeerWithPeerJs } = {}) {
  if (!isValidGuestId(guestId)) throw new TypeError('Nieprawidłowy identyfikator gościa.');
  const subscribers = createSubscribers();
  let state = 'idle';
  let error = null;
  let roomCode = null;
  let session = null;
  let unsubscribe = () => {};
  let connectedOnce = false;
  /** @type {{ startedAt: number, attempts: number, lastError: string | null } | null} seria prób po zerwaniu */
  let run = null;
  /** czekanie na następną próbę serii */
  let timer = null;

  function setState(next, code = null) {
    if (state === next && error === code) return;
    state = next;
    error = code;
    subscribers.emit({ type: 'state', state, error, roomCode });
  }

  // Nowa sesja w miejsce poprzedniej; zdarzenia starej już nie docierają.
  function attempt() {
    clearTimeout(timer);
    timer = null;
    unsubscribe();
    session?.close();
    const current = createGuestSession({ guestId, drawing, openPeer });
    session = current;
    unsubscribe = current.subscribe((event) => {
      if (event.type === 'message') subscribers.emit(event);
      else followSession(event);
    });
    current.join(roomCode);
  }

  function startRun() {
    run = { startedAt: Date.now(), attempts: 0, lastError: null };
    setState('reconnecting');
  }

  // Następna próba serii albo jej koniec, gdy próba zaczęłaby się już po oknie prób.
  function scheduleAttempt() {
    const delay = reconnectDelaysMs[Math.min(run.attempts, reconnectDelaysMs.length - 1)];
    if (Date.now() + delay - run.startedAt > reconnectWindowMs) {
      // Strona nie odróżni zamknięcia karty hosta od odświeżenia, więc o zniknięciu pokoju mówi dopiero to,
      // że po całej serii pokoju na serwerze nie ma.
      const code = run.lastError === 'room-not-found' ? 'room-gone' : null;
      run = null;
      setState('disconnected', code);
      return;
    }
    run.attempts += 1;
    timer = setTimeout(attempt, delay);
  }

  function followSession({ state: next, error: code }) {
    if (next === 'connecting') {
      if (!run) setState('connecting'); // w serii gość dalej widzi „łączę ponownie”
    } else if (next === 'connected') {
      run = null;
      connectedOnce = true;
      setState('connected');
    } else if (next === 'disconnected' || (run && RECONNECTABLE_ERRORS.has(code))) {
      // Zerwanie (zamknięty kanał albo cisza w pulsie) zaczyna serię; nieudana próba serii — planuje następną.
      if (!run) startRun();
      run.lastError = code;
      scheduleAttempt();
    } else if (next === 'error') {
      run = null;
      // Pożegnanie hosta kończy połączenie, które działało — to rozłączenie, a nie nieudane łączenie.
      if (code === 'room-closed') setState('disconnected', code);
      else setState('error', code);
    }
  }

  return {
    get state() {
      return state;
    },
    get error() {
      return error;
    },
    get roomCode() {
      return roomCode;
    },
    guestId,
    subscribe: subscribers.subscribe,

    /**
     * Dołącza do pokoju. Wynik podają zdarzenia stanu.
     * @param {string} code kod pokoju (ujednolicony — roomCodeFromInput / roomCodeFromSearch)
     */
    join(code) {
      if (state !== 'idle') throw new Error('Połączenie gościa dołącza tylko raz.');
      roomCode = code;
      attempt();
    },

    /**
     * Wysyła wiadomość do hosta przez bieżącą sesję (polecenia gościa ze sterami, E6-07); `guestId` dopisuje
     * sesja. W przerwie wiadomość przepada, a nie czeka na ponowne połączenie: po powitaniu gość zaczyna
     * bez sterów (D-21), więc zaległe polecenie byłoby już nie na miejscu.
     * @param {{ type: string, [field: string]: unknown }} message
     * @returns {boolean} false, gdy nie ma połączenia z hostem
     */
    send(message) {
      return session?.send(message) ?? false;
    },

    /**
     * Jak `send`, ale wiadomość przepada też, gdy łącze nie nadąża (sendLatest sesji gościa) — dla tego,
     * co za chwilę zastąpi świeższe (punkt palca).
     * @param {{ type: string, [field: string]: unknown }} message
     * @returns {boolean}
     */
    sendLatest(message) {
      return session?.sendLatest(message) ?? false;
    },

    /** Ręczne „Spróbuj ponownie” lub „Połącz ponownie”: próba od razu, a po wcześniejszym połączeniu — nowa seria. */
    retry() {
      if (state === 'idle' || state === 'closed') return;
      if (connectedOnce) startRun();
      else run = null;
      attempt();
    },

    /**
     * Sygnał, że warto spróbować teraz (powrót sieci, powrót na kartę): skraca czekanie w serii albo zaczyna
     * nową po serii zakończonej bez skutku. Po zamknięciu pokoju i po błędzie, którego ponawianie nie naprawi,
     * nic nie robi.
     */
    nudge() {
      if (timer) {
        attempt();
      } else if (state === 'disconnected' && error !== 'room-closed') {
        startRun();
        attempt();
      }
    },

    /** Opuszcza pokój: trwająca sesja żegna się z hostem, a zaplanowana próba przepada. */
    close() {
      if (state === 'closed') return;
      clearTimeout(timer);
      timer = null;
      run = null;
      unsubscribe();
      unsubscribe = () => {};
      session?.close();
      session = null;
      setState('closed');
    },
  };
}
