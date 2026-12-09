// Widok hosta: scena stworka na całe okno, panel pokoju i przycisk OŻYW.

import { createRoomPanel } from './room-ui.js';
import { createStatusIndicator } from './status-ui.js';

/**
 * @param {HTMLElement} container
 * @returns {{ setStatus: (state: string) => void, focus: () => void, destroy: () => void }}
 */
export function createHostView(container) {
  const view = document.createElement('section');
  view.className = 'host';
  view.setAttribute('aria-label', 'Widok hosta');
  view.innerHTML = `
    <div class="host__scene" role="img" aria-label="Scena stworka"></div>
    <aside class="host__panel">
      <header class="host__panel-header">
        <h1 class="host__title" tabindex="-1">Live Creature</h1>
        <div class="host__status"></div>
      </header>
    </aside>
    <div class="host__actions">
      <button type="button" class="button button--primary host__animate" disabled
        aria-describedby="host-animate-hint">OŻYW</button>
      <p id="host-animate-hint" class="host__hint">Przycisk ożyje, gdy gość coś narysuje.</p>
    </div>`;

  const roomPanel = createRoomPanel();
  view.querySelector('.host__panel').append(roomPanel.element);
  const status = createStatusIndicator('host');
  view.querySelector('.host__status').append(status.element);
  container.append(view);

  const title = view.querySelector('.host__title');

  return {
    setStatus: status.set,
    focus: () => title.focus(),
    destroy() {
      roomPanel.destroy();
      view.remove();
    },
  };
}
