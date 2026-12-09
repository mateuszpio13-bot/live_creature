// Wskaźnik stanu połączenia: kropka w kolorze stanu i krótki opis, inny dla hosta i dla gościa.
// Pokazuje wyłącznie to, co mu się poda — o samym stanie decyduje sieć (E3), na razie atrapa.

import { logger } from '../utils/logger.js';

export const STATUS_STATES = Object.freeze(['idle', 'waiting', 'connecting', 'connected', 'error']);

const LABELS = Object.freeze({
  host: {
    idle: 'Przygotowuję pokój',
    waiting: 'Czekam na gościa',
    connecting: 'Gość się łączy…',
    connected: 'Gość połączony',
    error: 'Błąd połączenia',
  },
  guest: {
    idle: 'Przygotowuję połączenie',
    waiting: 'Czekam na hosta',
    connecting: 'Łączę z pokojem…',
    connected: 'Połączono',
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

/**
 * Atrapa do ręcznego przełączania stanów (adres z `?demo`). Do usunięcia, gdy stany poda sieć (E3).
 * @param {HTMLElement} container
 * @param {'host' | 'guest'} role
 * @param {(state: string) => void} onSelect
 * @returns {{ destroy: () => void }}
 */
export function createStatusDemo(container, role, onSelect) {
  const bar = document.createElement('div');
  bar.className = 'status-demo';
  bar.setAttribute('aria-label', 'Atrapa stanów połączenia');
  for (const state of STATUS_STATES) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'button button--small';
    button.dataset.state = state;
    button.textContent = statusLabel(role, state);
    bar.append(button);
  }
  const handleClick = (event) => {
    const state = event.target.closest('button')?.dataset.state;
    if (state) onSelect(state);
  };
  bar.addEventListener('click', handleClick);
  container.append(bar);

  return {
    destroy() {
      bar.removeEventListener('click', handleClick);
      bar.remove();
    },
  };
}
