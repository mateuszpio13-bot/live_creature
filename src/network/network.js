// Publiczne API komunikacji host–gość (§3.3, §4.3) — reszta aplikacji zna tylko ten plik. Sesja hosta
// otwiera pokój i przyjmuje jednego gościa (D-01), sesja gościa dołącza do pokoju; obie podają swój stan
// i odebrane wiadomości K-2, a wysyłają wiadomości bez koperty (`guestId` dopisuje sesja). PeerJS zna
// tylko peer-manager.js, format wiadomości — protocol.js.
//
// Stan jest prawdziwy: „połączono” znaczy, że powitanie (hello → welcome) przeszło w obie strony.
// Sesja jest jednorazowa: po błędzie, rozłączeniu albo zamknięciu nie wraca do życia — aplikacja tworzy
// nową (gość z tym samym `guestId`, żeby host rozpoznał go jako tego samego gościa).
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

const { maxRoomCodeAttempts, handshakeTimeoutMs, closeLingerMs } = APP_CONFIG.network;

// Brak internetu, zły kod czy zajęty pokój to zwykłe sytuacje użytkownika: widzi je w komunikacie, a konsola
// dostaje je tylko w trybie diagnostycznym. Błąd programu i brak pliku biblioteki trafiają do niej zawsze.
function logFailure(failure) {
  const isAppFault = !failure?.code || failure.code === 'internal' || failure.code === 'library';
  (isAppFault ? logger.error : logger.info)('network', failure);
}

/**
 * @typedef {{ type: 'state', state: string, error: string | null, roomCode: string | null }
 *   | { type: 'message', message: { type: string, guestId: string, [field: string]: unknown } }} SessionEvent
 *   `state` — po każdej zmianie stanu; `error` — kod błędu przy stanie `error` (kody z peer-manager.js
 *   i te z opisów sesji poniżej). `message` — wiadomość od drugiej strony poza powitaniem i pożegnaniem.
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
 * Sesja hosta: losuje kod pokoju, rejestruje go na serwerze (zajęty kod losuje od nowa) i przyjmuje gościa.
 * Stany: `idle` → `opening` → `waiting` (pokój otwarty, bez gościa) ⇄ `connecting` (gość się wita)
 * ⇄ `connected`; końcowe: `error` (kod z peer-manager.js) i `closed`.
 * @param {{ drawing?: ReturnType<typeof import('../drawing/strokes.js').createDrawing>, openPeer?: typeof openPeerWithPeerJs }} [options]
 *   drawing — model, na który sesja nanosi rysunek gościa (bez niego wiadomości rysunku idą do subskrybentów);
 *   openPeer — w testach atrapa sieci
 */
export function createHostSession({ drawing, openPeer = openPeerWithPeerJs } = {}) {
  const subscribers = createSubscribers();
  let state = 'idle';
  let error = null;
  let roomCode = null;
  let peer = null;
  /** @type {{ guestId: string, link: import('./peer-manager.js').Link } | null} przyjęty gość */
  let guest = null;
  /** połączenia, które czekają na powitanie */
  const greeting = new Set();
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

  // Stan otwartego pokoju wynika wprost z tego, czy jest gość i czy ktoś się właśnie wita.
  function refreshState() {
    if (isOver() || !peer) return;
    setState(guest ? 'connected' : greeting.size > 0 ? 'connecting' : 'waiting');
  }

  function fail(code) {
    if (isOver()) return;
    setState('error', code);
    peer?.destroy();
    peer = null;
    guest = null;
    greeting.clear();
  }

  function handlePeerEvent(event) {
    if (event.type === 'incoming') acceptLink(event.link);
    // Otwarte połączenie z gościem działa dalej, ale nowy gość nie dołączy — odzyskiwanie serwera to E3-07.
    else if (event.type === 'signaling-lost') logger.warn('network', 'Utracono serwer sygnalizacji.');
    else if (event.type === 'error') logger.error('network', event.error);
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
    greeting.add(link);
    refreshState();

    const stopGreeting = () => {
      clearTimeout(timer);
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
    const timer = setTimeout(() => drop('Gość nie przywitał się na czas — zamykam połączenie.'), handshakeTimeoutMs);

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
      const previous = guest?.link;
      guest = { guestId: message.guestId, link };
      acceptedId = message.guestId;
      previous?.close();
      sendOver(link, { type: 'welcome', guestId: acceptedId });
      refreshState();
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
        guest = null;
        link.close();
        refreshState();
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
        if (guest?.link === link) guest = null;
        refreshState();
      } else if (event.type === 'data' && !dropped) {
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
      for (let attempt = 1; attempt <= maxRoomCodeAttempts; attempt += 1) {
        const code = generateRoomCode();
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
          if (openError?.code === 'room-code-taken' && attempt < maxRoomCodeAttempts) continue;
          logFailure(openError);
          fail(openError?.code ?? 'internal');
          return null;
        }
      }
      return null;
    },

    /**
     * Wysyła wiadomość do przyjętego gościa; `guestId` dopisuje sesja.
     * @param {{ type: string, [field: string]: unknown }} message
     * @returns {boolean} false, gdy gościa nie ma albo połączenie jest zamknięte
     */
    send: sendToGuest,

    /** Zamyka pokój: gość dostaje pożegnanie, a połączenie znika chwilę później. */
    close() {
      if (isOver()) return;
      const handle = peer;
      if (guest) sendOver(guest.link, { type: 'bye', guestId: guest.guestId });
      setState('closed');
      peer = null;
      guest = null;
      greeting.clear();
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

  const isOver = () => state === 'error' || state === 'closed' || state === 'disconnected';

  // Zaległe zmiany przepadają razem z połączeniem: następna sesja zaczyna od migawki.
  function stopTransport() {
    transport?.destroy();
    transport = null;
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
        // Migawka jest pierwszą wiadomością po powitaniu (K-2) — host buduje na niej dalsze zmiany.
        if (drawing) {
          const opened = link;
          transport = createTransportQueue(drawing, {
            send: (change) => sendOver(opened, { ...change, guestId }),
            bufferedAmount: () => opened.bufferedAmount(),
          });
          transport.sendSnapshot();
        }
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
        peer.listen((event) => {
          if (event.type === 'error') logger.error('network', event.error);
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
