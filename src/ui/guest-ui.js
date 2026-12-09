// Widok gościa: pasek statusu i kartka do rysowania, które razem mieszczą się na ekranie telefonu.

import { APP_CONFIG } from '../config/app-config.js';
import { createCanvas } from '../drawing/canvas.js';
import { createStatusIndicator } from './status-ui.js';

/**
 * @param {HTMLElement} container
 * @param {{ roomCode: string }} options
 * @returns {{ setStatus: (state: string) => void, destroy: () => void }}
 */
export function createGuestView(container, { roomCode }) {
  const view = document.createElement('section');
  view.className = 'guest';
  view.setAttribute('aria-label', 'Widok gościa');
  view.style.setProperty('--sheet-aspect', String(APP_CONFIG.sheet.aspectRatio));
  view.innerHTML = `
    <header class="guest__bar">
      <p class="guest__room">Pokój <strong class="guest__code"></strong></p>
      <div class="guest__status"></div>
    </header>
    <div class="guest__stage">
      <div class="guest__sheet">
        <p class="guest__hint">Narysuj tu stworka</p>
      </div>
    </div>`;
  // Kod pochodzi z adresu, więc trafia na stronę wyłącznie jako tekst.
  view.querySelector('.guest__code').textContent = roomCode;
  const status = createStatusIndicator('guest');
  view.querySelector('.guest__status').append(status.element);
  container.append(view);

  const sheet = createCanvas(view.querySelector('.guest__sheet'), {
    label: 'Kartka do rysowania',
    // Kartka jest jeszcze pusta: kreski z modelu rysunku zacznie tu rysować etap 2.
    draw: () => {},
  });

  return {
    setStatus: status.set,
    destroy() {
      sheet.destroy();
      view.remove();
    },
  };
}
