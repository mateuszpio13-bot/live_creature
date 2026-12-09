// Stan połączenia i komunikaty o nim: kropka w kolorze stanu z krótkim opisem (inny dla hosta i gościa)
// oraz komunikat z wyjaśnieniem i przyciskami, gdy połączenie się nie udało. Pokazuje wyłącznie to,
// co mu się poda — o stanie decyduje sieć (network.js), a o tym, co robią przyciski, app.js.

import { logger } from '../utils/logger.js';

export const STATUS_STATES = Object.freeze([
  'idle',
  'waiting',
  'connecting',
  'connected',
  'reconnecting',
  'disconnected',
  'error',
]);

const LABELS = Object.freeze({
  host: {
    idle: 'Przygotowuję pokój',
    waiting: 'Czekam na gościa',
    connecting: 'Gość się łączy…',
    connected: 'Gość połączony',
    reconnecting: 'Łączę ponownie…',
    disconnected: 'Rozłączono',
    error: 'Błąd połączenia',
  },
  guest: {
    idle: 'Przygotowuję połączenie',
    waiting: 'Czekam na hosta',
    connecting: 'Łączę z pokojem…',
    connected: 'Połączono',
    // Po zerwaniu gość łączy się sam (network.js) — rysuje dalej, a host dostanie rysunek po połączeniu.
    reconnecting: 'Łączę ponownie…',
    disconnected: 'Rozłączono',
    error: 'Nie udało się połączyć',
  },
});

/**
 * @param {'host' | 'guest'} role
 * @param {string} state
 */
export function statusLabel(role, state) {
  const labels = LABELS[role];
  if (!labels || !Object.hasOwn(labels, state)) throw new Error(`Nieznany stan „${state}” dla roli „${role}”`);
  return labels[state];
}

/**
 * @param {'host' | 'guest'} role
 * @returns {{ element: HTMLElement, set: (state: string) => void }}
 */
export function createStatusIndicator(role) {
  const element = document.createElement('div');
  element.className = 'status';
  // role="status": czytnik ekranu odczyta zmianę stanu bez przerywania użytkownikowi
  element.setAttribute('role', 'status');
  element.innerHTML = '<span class="status__dot" aria-hidden="true"></span><span class="status__text"></span>';
  const text = element.querySelector('.status__text');

  function set(state) {
    // Nieznany stan (np. nowy stan sieci bez opisu) nie może zostawić na ekranie starego „Połączono”:
    // wskaźnik pokazuje błąd, a pomyłka trafia do loggera.
    const shown = STATUS_STATES.includes(state) ? state : 'error';
    if (shown !== state) logger.error('status', `Nieznany stan „${state}” — pokazuję błąd`);
    text.textContent = statusLabel(role, shown);
    element.dataset.state = shown;
  }

  set('idle');
  return { element, set };
}

/** Działania, które komunikat może zaproponować; co robią, podaje wywołujący (app.js). */
export const NOTICE_ACTIONS = Object.freeze({
  retry: 'Spróbuj ponownie',
  reconnect: 'Połącz ponownie',
  'change-code': 'Wpisz inny kod',
  reload: 'Odśwież stronę',
});

// Komunikaty dla kodów błędów z network.js (i stanu `disconnected`): co się stało, co można zrobić
// i które działania mają sens — pierwsze jest główne. Najpierw wersja dla roli, potem wspólna;
// nieznany kod dostaje komunikat `internal`.
const NOTICES = Object.freeze({
  common: {
    signaling: {
      title: 'Brak połączenia z serwerem',
      text: 'Sprawdź, czy masz internet, i spróbuj ponownie.',
      actions: ['retry'],
    },
    library: {
      title: 'Nie udało się wczytać połączenia',
      text: 'Odśwież stronę. Jeśli to nie pomoże, sprawdź internet.',
      actions: ['reload'],
    },
    unsupported: {
      title: 'Ta przeglądarka nie obsługuje połączeń',
      text: 'Otwórz stronę w aktualnym Chrome albo Edge.',
      actions: [],
    },
    'p2p-failed': {
      title: 'Sieć blokuje połączenie',
      text:
        'Urządzenia nie mogą się połączyć — tak bywa w sieciach firmowych i publicznym Wi-Fi. ' +
        'Spróbuj innej sieci, np. danych komórkowych zamiast Wi-Fi.',
      actions: ['retry'],
    },
    protocol: {
      title: 'Różne wersje aplikacji',
      text: 'Odśwież stronę na obu urządzeniach, żeby miały tę samą wersję.',
      actions: ['reload'],
    },
    internal: {
      title: 'Coś poszło nie tak',
      text: 'Spróbuj ponownie. Jeśli błąd wraca, odśwież stronę.',
      actions: ['retry'],
    },
  },
  host: {
    signaling: {
      title: 'Pokój nie powstał',
      text: 'Brak połączenia z serwerem. Sprawdź, czy masz internet, i spróbuj ponownie.',
      actions: ['retry'],
    },
    'room-code-taken': {
      title: 'Pokój nie powstał',
      text: 'Nie udało się zarezerwować kodu pokoju. Spróbuj ponownie.',
      actions: ['retry'],
    },
  },
  guest: {
    'invalid-code': {
      title: 'To nie jest kod pokoju',
      text: 'Kod ma 4 znaki — przepisz go z ekranu hosta.',
      actions: ['change-code'],
    },
    'room-not-found': {
      title: 'Nie ma takiego pokoju',
      text: 'Sprawdź kod na ekranie hosta. Jeśli host zamknął kartę, poproś o nowy kod.',
      actions: ['retry', 'change-code'],
    },
    'room-busy': {
      title: 'Pokój jest zajęty',
      text: 'Ktoś inny już rysuje w tym pokoju — w pokoju jest miejsce dla jednego gościa.',
      actions: ['retry', 'change-code'],
    },
    handshake: {
      title: 'Host nie odpowiada',
      text: 'Połączenie powstało, ale host nie odpowiedział. Spróbuj ponownie za chwilę.',
      actions: ['retry'],
    },
    'room-closed': {
      title: 'Host zamknął pokój',
      text: 'Jeśli chcecie rysować dalej, poproś hosta o nowy kod.',
      actions: ['change-code'],
    },
    // Koniec serii prób bez pokoju na serwerze: zamknięta karta hosta albo host bez internetu — tego strona
    // nie odróżni, więc gość może jeszcze spróbować albo wpisać nowy kod.
    'room-gone': {
      title: 'Pokoju już nie ma',
      text:
        'Host zamknął stronę albo stracił internet. Rysunek został na tym urządzeniu — gdy host wróci, ' +
        'połącz się ponownie; jeśli dostaniesz nowy kod, wpisz go.',
      actions: ['reconnect', 'change-code'],
    },
    disconnected: {
      title: 'Połączenie zerwane',
      text: 'Rysunek został na tym urządzeniu. Połącz się ponownie, a host znowu go zobaczy.',
      actions: ['reconnect'],
    },
  },
});

/**
 * Komunikat dla kodu błędu połączenia, z przyciskami gotowymi dla createNotice().show().
 * @param {'host' | 'guest'} role
 * @param {string} code kod błędu z network.js albo `disconnected`
 * @param {Partial<Record<keyof typeof NOTICE_ACTIONS, () => void>>} [handlers] co robią działania;
 *   działanie bez obsługi nie dostaje przycisku
 * @returns {{ title: string, text: string, actions: Array<{ label: string, onSelect: () => void, primary: boolean }> }}
 */
export function connectionNotice(role, code, handlers = {}) {
  const own = NOTICES[role];
  if (!own) throw new Error(`Nieznana rola „${role}”`);
  let notice;
  if (typeof code === 'string' && Object.hasOwn(own, code)) notice = own[code];
  else if (typeof code === 'string' && Object.hasOwn(NOTICES.common, code)) notice = NOTICES.common[code];
  else {
    logger.warn('status', `Brak komunikatu dla „${code}” — pokazuję ogólny.`);
    notice = NOTICES.common.internal;
  }
  const actions = notice.actions
    .filter((key) => typeof handlers[key] === 'function')
    .map((key, index) => ({ label: NOTICE_ACTIONS[key], onSelect: handlers[key], primary: index === 0 }));
  return { title: notice.title, text: notice.text, actions };
}

/**
 * Komunikat z przyciskami (np. „Spróbuj ponownie”). Ukryty, dopóki ktoś go nie pokaże.
 * @returns {{
 *   element: HTMLElement,
 *   show: (notice: { title: string, text: string,
 *     actions?: Array<{ label: string, onSelect: () => void, primary?: boolean }> }) => void,
 *   hide: () => void,
 * }}
 */
export function createNotice() {
  const element = document.createElement('div');
  element.className = 'notice';
  // role="alert": czytnik ekranu odczyta komunikat od razu, bo zmienia on to, co użytkownik może zrobić.
  element.setAttribute('role', 'alert');
  element.hidden = true;
  element.innerHTML = `
    <p class="notice__title"></p>
    <p class="notice__text"></p>
    <div class="notice__actions"></div>`;
  const title = element.querySelector('.notice__title');
  const text = element.querySelector('.notice__text');
  const actionsRow = element.querySelector('.notice__actions');
  let actions = [];

  // Jeden nasłuchiwacz na cały komunikat: przyciski powstają przy każdym pokazaniu od nowa.
  element.addEventListener('click', (event) => {
    const index = event.target.closest('button')?.dataset.action;
    if (index !== undefined) actions[Number(index)]?.onSelect();
  });

  return {
    element,
    show(notice) {
      title.textContent = notice.title;
      text.textContent = notice.text;
      actions = notice.actions ?? [];
      actionsRow.replaceChildren(
        ...actions.map((action, index) => {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = `button button--small${action.primary ? ' button--primary' : ''}`;
          button.dataset.action = String(index);
          button.textContent = action.label;
          return button;
        }),
      );
      actionsRow.hidden = actions.length === 0;
      element.hidden = false;
    },
    hide() {
      element.hidden = true;
      actions = [];
      actionsRow.replaceChildren();
    },
  };
}
