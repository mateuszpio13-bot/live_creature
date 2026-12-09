// Jedyny moduł, który zna PeerJS (D-11): ładuje bibliotekę, rejestruje peera na serwerze sygnalizacji,
// zestawia i zamyka połączenia danych. Na zewnątrz wychodzą tylko napisy, zdarzenia i własne kody błędów,
// więc wymiana PeerJS na inną technikę dotyczy wyłącznie tego pliku. Nie dotyka DOM i nic nie robi
// przy imporcie: bibliotekę wczytuje dopiero openPeer() — przy tworzeniu pokoju lub dołączaniu.

import { APP_CONFIG } from '../config/app-config.js';
import { logger } from '../utils/logger.js';

const { signaling, iceServers, peerIdPrefix, signalingTimeoutMs, connectTimeoutMs, maxFrameBytes } = APP_CONFIG.network;

// Wersja przeglądarkowa PeerJS nie jest modułem ES: import() ją wykonuje, a ona zostawia window.peerjs.
const LIBRARY_URL = new URL('../../vendor/peerjs/peerjs.min.js', import.meta.url).href;

// `raw` — PeerJS przenosi napisy bez zmian (format i podział na ramki to sprawa protokołu K-2).
// `reliable` — kanał uporządkowany i niezawodny; bez tej opcji PeerJS tworzy kanał bez zachowania kolejności.
const CONNECTION_OPTIONS = Object.freeze({ serialization: 'raw', reliable: true });

/**
 * Kody błędów połączenia (`error.code`):
 * - `library` — nie udało się wczytać biblioteki;
 * - `unsupported` — przeglądarka bez WebRTC;
 * - `signaling` — brak łączności z serwerem sygnalizacji (albo jej utrata);
 * - `room-code-taken` — identyfikator pokoju jest już zajęty na serwerze;
 * - `room-not-found` — pod tym kodem nie ma pokoju;
 * - `p2p-failed` — urządzenia nie zestawiły połączenia (sieć nie przepuszcza połączenia bezpośredniego,
 *   a przekaźnika nie ma — APP_CONFIG.network.iceServers);
 * - `internal` — błąd, którego użytkownik nie naprawi.
 */
const PEER_ERROR_CODES = Object.freeze({
  'browser-incompatible': 'unsupported',
  'unavailable-id': 'room-code-taken',
  'peer-unavailable': 'room-not-found',
  network: 'signaling',
  'server-error': 'signaling',
  'socket-error': 'signaling',
  'socket-closed': 'signaling',
  'ssl-unavailable': 'signaling',
  disconnected: 'signaling',
  webrtc: 'p2p-failed',
  'negotiation-failed': 'p2p-failed',
  'connection-closed': 'p2p-failed',
});

const codeOf = (peerError) =>
  typeof peerError?.type === 'string' && Object.hasOwn(PEER_ERROR_CODES, peerError.type)
    ? PEER_ERROR_CODES[peerError.type]
    : 'internal';

function connectionError(code, cause) {
  const error = new Error(`Połączenie: ${code}`, { cause });
  error.code = code;
  return error;
}

/**
 * Identyfikator hosta na serwerze sygnalizacji dla kodu pokoju.
 * @param {string} roomCode
 */
export function hostPeerId(roomCode) {
  return `${peerIdPrefix}${roomCode}`;
}

let libraryPromise = null;

/**
 * Wczytuje PeerJS raz na stronę. Nieudane wczytanie nie zostaje zapamiętane — następna próba zacznie od nowa.
 * @returns {Promise<{ Peer: Function }>}
 */
export function loadPeerLibrary() {
  libraryPromise ??= import(LIBRARY_URL)
    .then(() => {
      const Peer = globalThis.peerjs?.Peer;
      if (typeof Peer !== 'function') throw new Error('Biblioteka nie udostępniła klasy Peer.');
      return { Peer };
    })
    .catch((error) => {
      libraryPromise = null;
      throw connectionError('library', error);
    });
  return libraryPromise;
}

// Jeden odbiorca zdarzeń. Zdarzenia sprzed listen() czekają w kolejce: nic nie ginie, nawet gdy
// odbiorca podłączy się chwilę po powstaniu obiektu. Błąd odbiorcy nie przerywa obsługi PeerJS.
function createEventQueue() {
  let listener = null;
  const queued = [];
  const deliver = (event) => {
    try {
      listener(event);
    } catch (error) {
      logger.error('peer', error);
    }
  };
  return {
    emit(event) {
      if (listener) deliver(event);
      else queued.push(event);
    },
    listen(next) {
      listener = next;
      while (listener && queued.length > 0) deliver(queued.shift());
    },
  };
}

/**
 * @typedef {{
 *   remoteId: string,
 *   send: (text: string) => boolean,
 *   bufferedAmount: () => number,
 *   close: () => void,
 *   listen: (listener: (event: LinkEvent) => void) => void,
 * }} Link
 *   Otwarte połączenie danych. `send` zwraca false, gdy połączenie jest już zamknięte; `bufferedAmount` —
 *   ile bajtów wysłanych przez `send` jeszcze nie wyszło (podstawa kontroli przepływu, transport-queue.js).
 * @typedef {{ type: 'data', data: unknown } | { type: 'ice', state: string } | { type: 'close' }} LinkEvent
 *   `data` — odebrana ramka (z tej aplikacji zawsze napis); `ice` — stan ICE, np. chwilowe
 *   `disconnected` (PeerJS niczego wtedy nie zamyka); `close` — połączenie zamknięte, nie wróci.
 */

function wrapLink(conn) {
  const events = createEventQueue();
  conn.on('data', (data) => events.emit({ type: 'data', data }));
  conn.on('iceStateChanged', (state) => events.emit({ type: 'ice', state }));
  conn.on('close', () => events.emit({ type: 'close' }));
  // Po otwarciu błąd połączenia to np. wysłanie do zamykanego kanału — o zamknięciu powie samo `close`.
  conn.on('error', (error) => logger.warn('peer', error));
  return {
    remoteId: conn.peer,
    send(text) {
      if (!conn.open) return false;
      conn.send(text);
      return true;
    },
    // Bufor kanału WebRTC plus wiadomości, które PeerJS odłożył u siebie — robi to dopiero, gdy w kanale
    // czeka ponad 8 MiB, więc przy kontroli przepływu aplikacji to tylko zabezpieczenie (liczone jako pełne ramki).
    bufferedAmount: () => (conn.dataChannel?.bufferedAmount ?? 0) + (conn.bufferSize ?? 0) * maxFrameBytes,
    close: () => conn.close(),
    listen: events.listen,
  };
}

// Czeka na otwarcie połączenia danych. Porażka negocjacji (ICE) przychodzi jako błąd połączenia,
// brak pokoju — jako błąd peera (stąd `fail` na zewnątrz). Każda porażka, także przekroczenie czasu,
// zamyka połączenie: PeerJS zostawiłby je zawieszone na zawsze.
function whenOpen(conn) {
  let fail;
  const promise = new Promise((resolve, reject) => {
    const timer = setTimeout(() => fail(connectionError('p2p-failed', 'przekroczony czas otwarcia')), connectTimeoutMs);
    const cleanup = () => {
      clearTimeout(timer);
      conn.off('open', onOpen);
      conn.off('error', onError);
    };
    const onOpen = () => {
      cleanup();
      resolve(wrapLink(conn));
    };
    const onError = (error) => fail(connectionError(codeOf(error), error));
    fail = (error) => {
      cleanup();
      conn.close();
      reject(error);
    };
    conn.on('open', onOpen);
    conn.on('error', onError);
  });
  return { promise, fail };
}

/**
 * @typedef {{
 *   id: string,
 *   listen: (listener: (event: PeerEvent) => void) => void,
 *   connect: (roomCode: string) => Promise<Link>,
 *   reconnect: () => boolean,
 *   destroy: () => void,
 * }} PeerHandle
 *   `reconnect` — po utracie serwera rejestruje peera ponownie pod tym samym identyfikatorem (wynik przychodzi
 *   jako `signaling-restored` albo kolejne `signaling-lost`); false, gdy peer nie jest odłączony od serwera
 *   (np. ponowna rejestracja właśnie trwa) albo jest już zamknięty.
 * @typedef {{ type: 'incoming', link: Link } | { type: 'signaling-lost' } | { type: 'signaling-restored' }
 *   | { type: 'error', error: Error }} PeerEvent
 *   `incoming` — u hosta otwarte połączenie od gościa; `signaling-lost` — utrata serwera sygnalizacji
 *   (otwarte połączenia działają dalej, ale nowe nie powstaną); `signaling-restored` — peer znów jest
 *   zarejestrowany po reconnect(); `error` — błąd z kodem w `error.code`.
 */

/**
 * Rejestruje peera na serwerze sygnalizacji. Host podaje kod pokoju — z niego powstaje identyfikator,
 * pod którym znajdzie go gość; gość nie podaje kodu i dostaje identyfikator losowy.
 * @param {{ roomCode?: string }} [options]
 * @param {{ loadLibrary?: typeof loadPeerLibrary }} [deps] w testach — atrapa biblioteki
 * @returns {Promise<PeerHandle>} odrzucenie niesie błąd z kodem (`error.code`)
 */
export async function openPeer({ roomCode } = {}, { loadLibrary = loadPeerLibrary } = {}) {
  const { Peer } = await loadLibrary();
  return new Promise((resolve, reject) => {
    const events = createEventQueue();
    let opened = false;
    // Po destroy() PeerJS zgłasza jeszcze rozłączenie i zamknięcie — odbiorca, który sam zamknął peera,
    // nie powinien ich dostać jako awarii.
    let destroyed = false;
    /** u gościa: trwające connect() — błąd peera w tym czasie dotyczy właśnie jego */
    let pending = null;
    let peer;
    try {
      peer = new Peer(roomCode === undefined ? undefined : hostPeerId(roomCode), {
        ...signaling,
        config: { iceServers: structuredClone(iceServers) },
        debug: 0, // własny dziennik zamiast konsoli PeerJS
      });
    } catch (error) {
      reject(connectionError('internal', error));
      return;
    }

    const failOpen = (error) => {
      clearTimeout(timer);
      peer.destroy();
      reject(error);
    };
    const timer = setTimeout(() => failOpen(connectionError('signaling', 'przekroczony czas rejestracji')), signalingTimeoutMs);

    // Gość łączy się z identyfikatorem pokoju. Połączenie z innymi opcjami nie pochodzi z tej aplikacji,
    // więc host je zamyka, zamiast zgadywać jego format.
    const acceptIncoming = (conn) => {
      if (conn.serialization !== CONNECTION_OPTIONS.serialization || !conn.reliable) {
        logger.warn('peer', `Odrzucam połączenie z innymi opcjami (${conn.serialization}).`);
        conn.close();
        return;
      }
      whenOpen(conn).promise.then(
        (link) => events.emit({ type: 'incoming', link }),
        (error) => logger.warn('peer', `Połączenie od gościa nie otworzyło się (${error.code}).`),
      );
    };

    peer.on('open', (id) => {
      // Kolejne `open` to udana ponowna rejestracja po reconnect() — ten sam identyfikator, ten sam uchwyt.
      if (opened) {
        if (!destroyed) events.emit({ type: 'signaling-restored' });
        return;
      }
      clearTimeout(timer);
      opened = true;
      resolve({
        id,
        listen: events.listen,
        connect(code) {
          if (pending) return Promise.reject(connectionError('internal', 'poprzednie łączenie trwa'));
          const conn = peer.connect(hostPeerId(code), CONNECTION_OPTIONS);
          // PeerJS po utracie serwera nie tworzy połączenia (i sam zgłasza błąd `disconnected`).
          if (!conn) return Promise.reject(connectionError('signaling', 'brak serwera sygnalizacji'));
          pending = whenOpen(conn);
          return pending.promise.finally(() => {
            pending = null;
          });
        },
        // Serwer pamięta peera po identyfikatorze i tokenie tej instancji, więc ponowna rejestracja odzyskuje
        // identyfikator także wtedy, gdy serwer nie zauważył jeszcze zerwania. PeerJS rzuca wyjątkiem, gdy peer
        // nie jest odłączony — stąd sprawdzenie przed wywołaniem.
        reconnect() {
          if (destroyed || peer.destroyed || !peer.disconnected) return false;
          try {
            peer.reconnect();
            return true;
          } catch (error) {
            logger.warn('peer', error);
            return false;
          }
        },
        destroy() {
          destroyed = true;
          pending?.fail(connectionError('internal', 'peer zamknięty'));
          peer.destroy();
        },
      });
    });
    peer.on('error', (peerError) => {
      if (destroyed) return;
      const error = connectionError(codeOf(peerError), peerError);
      if (!opened) failOpen(error);
      else if (pending) pending.fail(error);
      else events.emit({ type: 'error', error });
    });
    peer.on('disconnected', () => {
      if (opened && !destroyed) events.emit({ type: 'signaling-lost' });
    });
    peer.on('connection', acceptIncoming);
  });
}
