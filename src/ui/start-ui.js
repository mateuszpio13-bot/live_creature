// Ekran startowy: wybór roli — utworzenie pokoju (host) albo wpisanie kodu (gość).

import { connectionNotice } from './status-ui.js';

const EMPTY_CODE_HINT = 'Wpisz kod pokoju, który widzisz na ekranie hosta.';
const invalidCodeHint = () => {
  const { title, text } = connectionNotice('guest', 'invalid-code');
  return `${title}. ${text}`;
};

const CREATURE_ICON = `
  <svg class="start__icon" viewBox="0 0 32 32" aria-hidden="true">
    <path d="M6 20c0-7 4.5-13 10-13s10 6 10 13c0 4-3 6-10 6S6 24 6 20z" fill="currentColor"/>
    <circle cx="12.5" cy="16" r="2.2" fill="var(--bg)"/>
    <circle cx="19.5" cy="16" r="2.2" fill="var(--bg)"/>
  </svg>`;

/**
 * @param {HTMLElement} container
 * @param {{
 *   onCreateRoom: () => void,
 *   onJoin: (code: string) => void,
 *   readCode: (text: string) => string | null,
 *   code?: string,
 *   codeInvalid?: boolean,
 * }} options
 *   readCode — poprawny kod z tekstu pola (wpisanego kodu albo wklejonego linku) albo null; onJoin dostaje
 *   już sprawdzony kod. code — kod wpisany na start (do poprawienia), codeInvalid — czy od razu powiedzieć,
 *   że jest zły (np. zły kod z linku).
 * @returns {{ destroy: () => void }}
 */
export function createStartView(container, { onCreateRoom, onJoin, readCode, code = '', codeInvalid = false }) {
  const view = document.createElement('section');
  view.className = 'start';
  view.innerHTML = `
    <header class="start__header">
      ${CREATURE_ICON}
      <h1 class="start__title">Live Creature</h1>
      <p class="start__tagline">Narysuj stworka na telefonie — ożyje na dużym ekranie.</p>
    </header>

    <div class="start__block">
      <button type="button" class="button button--primary start__create">Utwórz pokój</button>
      <p class="start__note">Na komputerze albo dużym ekranie, na którym stworek ma ożyć.</p>
    </div>

    <p class="start__divider"><span>albo</span></p>

    <form class="start__block start__join" novalidate>
      <label class="start__label" for="room-code">Masz kod od znajomego?</label>
      <div class="start__row">
        <input id="room-code" class="input start__code" name="room" type="text"
          placeholder="KOD" autocomplete="off" autocapitalize="characters"
          spellcheck="false" enterkeyhint="go" aria-describedby="room-code-hint">
        <button type="submit" class="button">Dołącz</button>
      </div>
      <p id="room-code-hint" class="start__hint" aria-live="polite"></p>
    </form>`;

  const createButton = view.querySelector('.start__create');
  const form = view.querySelector('.start__join');
  const input = view.querySelector('.start__code');
  const hint = view.querySelector('.start__hint');

  const showHint = (text) => {
    hint.textContent = text;
    input.setAttribute('aria-invalid', 'true');
    input.focus();
  };
  const handleCreate = () => onCreateRoom();
  // Format kodu sprawdzamy od razu, bez łączenia: literówka nie kosztuje czekania na sieć.
  // Czy pokój istnieje, powie dopiero sieć — w widoku gościa.
  const handleSubmit = (event) => {
    event.preventDefault();
    const text = input.value.trim();
    if (!text) {
      showHint(EMPTY_CODE_HINT);
      return;
    }
    const roomCode = readCode(text);
    if (!roomCode) {
      showHint(invalidCodeHint());
      return;
    }
    onJoin(roomCode);
  };
  const clearHint = () => {
    hint.textContent = '';
    input.removeAttribute('aria-invalid');
  };

  createButton.addEventListener('click', handleCreate);
  form.addEventListener('submit', handleSubmit);
  input.addEventListener('input', clearHint);
  container.append(view);
  input.value = code;
  if (codeInvalid) showHint(invalidCodeHint());
  else if (code) input.focus();

  return {
    destroy() {
      createButton.removeEventListener('click', handleCreate);
      form.removeEventListener('submit', handleSubmit);
      input.removeEventListener('input', clearHint);
      view.remove();
    },
  };
}
