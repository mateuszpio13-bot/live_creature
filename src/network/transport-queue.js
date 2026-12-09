// Wysyłka rysunku gościa do hosta (§4.3): zmiany modelu (K-1) zamienia na wiadomości K-2, łączy punkty
// w paczki i pilnuje, żeby łącze nie dostawało więcej, niż zdąży wysłać.
//
// - Pierwsza zmiana po przerwie wychodzi od razu, potem najwyżej jedna wysyłka na `pointBatchMs`:
//   kolejne punkty kreski łączą się w jedną wiadomość. Koniec kreski wysyła resztę od razu.
// - Kolejka trzyma tylko numery punktów — same punkty czyta z modelu w chwili wysyłki.
// - Cofnięcie kreski, której host jeszcze nie zna, nie wysyła niczego; znanej — usuwa jej zaległe punkty.
// - Czyszczenie, nowa kartka i wczytanie wysyłają migawkę zamiast zmian (K-2). Migawka powstaje w chwili
//   wysyłki, więc zawiera wszystko, co zdarzyło się do tej pory — zmiany w oczekiwaniu na nią są pomijane.
// - Kontrola przepływu: gdy w kanale czeka ponad `sendHighWaterBytes`, wysyłka czeka, a zmiany łączą się
//   w kolejce. Przepełnienie (ponad `maxPendingChanges` zaległych zmian) zamienia kolejkę w jedną migawkę.

import { APP_CONFIG } from '../config/app-config.js';
import { logger } from '../utils/logger.js';

const { pointBatchMs, sendHighWaterBytes, maxPendingChanges } = APP_CONFIG.network;

/**
 * @typedef {{ kind: 'start' | 'end' | 'remove', id: number } | { kind: 'points', id: number, from: number, count: number }} Change
 *   zaległa zmiana: `id` — kreska gościa; `from`, `count` — numer pierwszego punktu paczki i ich liczba
 */

/**
 * Zaczyna śledzić rysunek gościa. Pierwszą wiadomością powinna być migawka (sendSnapshot) — host buduje
 * na niej wszystkie dalsze zmiany.
 * @param {ReturnType<typeof import('../drawing/strokes.js').createDrawing>} drawing model rysunku gościa
 * @param {{ send: (message: { type: string, [field: string]: unknown }) => boolean, bufferedAmount: () => number }} channel
 *   send — wysłanie wiadomości K-2 bez koperty (false: połączenie zamknięte); bufferedAmount — bajty czekające w kanale
 * @param {{ batchMs?: number, highWaterBytes?: number, maxPending?: number }} [options] w testach — inne progi
 * @returns {{ sendSnapshot: () => void, destroy: () => void }}
 */
export function createTransportQueue(drawing, { send, bufferedAmount }, options = {}) {
  const batchMs = options.batchMs ?? pointBatchMs;
  const highWaterBytes = options.highWaterBytes ?? sendHighWaterBytes;
  const maxPending = options.maxPending ?? maxPendingChanges;

  /** @type {Change[]} */
  let pending = [];
  let snapshotPending = false;
  /** kreski, o których host wie (z wysłanego początku albo z migawki) */
  let knownToHost = new Set();
  let lastSendAt = -Infinity;
  let timer = null;
  let stopped = false;

  // Zmiana tylko dla kreski, którą host zna albo pozna z zaległego początku.
  function queue(change) {
    pending.push(change);
    if (pending.length > maxPending) {
      logger.info('transport', `Ponad ${maxPending} zaległych zmian — zamiast nich pójdzie migawka.`);
      requestSnapshot();
    }
  }

  function addPoint(id, from) {
    const last = pending[pending.length - 1];
    if (last?.kind === 'points' && last.id === id && last.from + last.count === from) last.count += 1;
    else queue({ kind: 'points', id, from, count: 1 });
  }

  function removeStroke(id) {
    pending = pending.filter((change) => change.id !== id);
    if (knownToHost.delete(id)) queue({ kind: 'remove', id });
  }

  function requestSnapshot() {
    pending = [];
    snapshotPending = true;
  }

  function onChange(change) {
    if (stopped) return;
    if (change.type === 'clear' || change.type === 'sheet' || change.type === 'load') {
      requestSnapshot();
    } else if (snapshotPending) {
      return; // migawka powstanie przy wysyłce i będzie zawierać tę zmianę
    } else if (change.type === 'stroke-start') {
      queue({ kind: 'start', id: change.id });
    } else if (change.type === 'stroke-points') {
      addPoint(change.id, change.from);
    } else if (change.type === 'stroke-end') {
      queue({ kind: 'end', id: change.id });
      schedule({ urgent: true });
      return;
    } else if (change.type === 'stroke-remove') {
      removeStroke(change.id);
    }
    schedule();
  }

  // Wysyłka od razu, jeśli od poprzedniej minęło `batchMs` (albo zmiana jest pilna), inaczej po tym czasie.
  // Czekanie nie przekracza `batchMs`: zegar systemowy cofnięty przez synchronizację czasu w telefonie
  // wstrzymałby inaczej punkty kreski aż do podniesienia palca.
  function schedule({ urgent = false } = {}) {
    if (stopped) return;
    const wait = urgent ? 0 : Math.min(batchMs, Math.max(0, lastSendAt + batchMs - Date.now()));
    if (wait === 0) {
      flush();
    } else if (timer === null) {
      timer = setTimeout(flush, wait);
    }
  }

  function messageFor(change) {
    if (change.kind === 'end') return { type: 'stroke-end', strokeId: change.id };
    if (change.kind === 'remove') return { type: 'stroke-remove', strokeId: change.id };
    const stroke = drawing.getStroke(change.id);
    if (!stroke) return null;
    if (change.kind === 'start') {
      return { type: 'stroke-start', strokeId: change.id, x: stroke.points[0], y: stroke.points[1], lineWidth: stroke.lineWidth };
    }
    const { from, count } = change;
    return { type: 'stroke-points', strokeId: change.id, from, points: stroke.points.slice(from * 2, (from + count) * 2) };
  }

  function stop() {
    stopped = true;
    pending = [];
    clearTimeout(timer);
    timer = null;
  }

  function flush() {
    clearTimeout(timer);
    timer = null;
    if (stopped || (!snapshotPending && pending.length === 0)) return;
    // Łącze nie nadąża: zmiany czekają i łączą się w kolejce; sprawdzenie znowu po czasie paczki.
    if (bufferedAmount() > highWaterBytes) {
      timer = setTimeout(flush, batchMs);
      return;
    }
    let messages = pending.map(messageFor);
    if (messages.includes(null)) {
      // Zaległa zmiana kreski, której model już nie ma — błąd programu; migawka i tak oddaje stan gościa.
      logger.error('transport', 'Zaległa zmiana nieistniejącej kreski — wysyłam migawkę.');
      requestSnapshot();
      messages = [];
    }
    const sentStarts = pending.filter((change) => change.kind === 'start').map((change) => change.id);
    pending = [];
    lastSendAt = Date.now();
    if (snapshotPending) {
      snapshotPending = false;
      const snapshot = drawing.snapshot();
      if (!send({ type: 'snapshot', drawing: snapshot })) return stop();
      knownToHost = new Set(snapshot.strokes.map((stroke) => stroke.id));
    }
    for (const message of messages) {
      if (!send(message)) return stop();
    }
    for (const id of sentStarts) knownToHost.add(id);
  }

  const unsubscribe = drawing.subscribe(onChange);

  return {
    /** Wysyła pełną migawkę rysunku (po powitaniu i na prośbę hosta) zamiast zaległych zmian. */
    sendSnapshot() {
      if (stopped) return;
      requestSnapshot();
      schedule({ urgent: true });
    },
    /** Kończy śledzenie: zaległe zmiany przepadają — nowe połączenie zaczyna od migawki. */
    destroy() {
      unsubscribe();
      stop();
    },
  };
}
