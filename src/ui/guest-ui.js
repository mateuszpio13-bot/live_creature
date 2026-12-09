// Widok gościa: pasek statusu, kartka do rysowania i przyciski poprawiania — razem na ekranie telefonu.
// Pusta kartka przyjmuje proporcje wolnego miejsca w bieżącej orientacji; pierwsza kreska je zamraża
// aż do wyczyszczenia (D-14) — potem obrót telefonu tylko zmniejsza kartkę, nie zmienia jej kształtu.

import { APP_CONFIG } from '../config/app-config.js';
import { createCanvas, drawStrokes } from '../drawing/canvas.js';
import { attachPointerInput } from '../drawing/input.js';
import { sheetFrame } from '../drawing/strokes.js';
import { createConfirmDialog } from './confirm-dialog.js';
import { createStatusIndicator } from './status-ui.js';

/**
 * @param {HTMLElement} container
 * @param {{ roomCode: string, drawing: ReturnType<typeof import('../drawing/strokes.js').createDrawing> }} options
 *   drawing — model rysunku (K-1), który tworzy app.js
 * @returns {{ setStatus: (state: string) => void, destroy: () => void }}
 */
export function createGuestView(container, { roomCode, drawing }) {
  const view = document.createElement('section');
  view.className = 'guest';
  view.setAttribute('aria-label', 'Widok gościa');
  view.innerHTML = `
    <header class="guest__bar">
      <p class="guest__room">Pokój <strong class="guest__code"></strong></p>
      <div class="guest__status"></div>
    </header>
    <div class="guest__stage">
      <div class="guest__sheet">
        <p class="guest__hint">Narysuj tu stworka</p>
      </div>
    </div>
    <div class="guest__tools" role="toolbar" aria-label="Rysunek">
      <button type="button" class="button guest__undo" disabled>Cofnij</button>
      <button type="button" class="button guest__clear" disabled>Wyczyść</button>
    </div>`;
  // Kod pochodzi z adresu, więc trafia na stronę wyłącznie jako tekst.
  view.querySelector('.guest__code').textContent = roomCode;
  const status = createStatusIndicator('guest');
  view.querySelector('.guest__status').append(status.element);
  container.append(view);

  // Kolor tuszu z motywu (--ink w base.css), żeby kreski i podpowiedź miały jedno źródło koloru.
  const strokeStyle = {
    color: getComputedStyle(view).getPropertyValue('--ink').trim(),
    lineWidth: APP_CONFIG.drawing.lineWidth,
  };
  const sheet = createCanvas(view.querySelector('.guest__sheet'), {
    label: 'Kartka do rysowania',
    draw: (ctx, size) => drawStrokes(ctx, drawing, size, strokeStyle),
  });
  const input = attachPointerInput(sheet.canvas, drawing);
  const hint = view.querySelector('.guest__hint');

  // Kształt kartki na ekranie zawsze wynika z modelu: CSS wpisuje ją w wolne miejsce z tymi proporcjami.
  const showSheetShape = () =>
    view.style.setProperty('--sheet-aspect', String(drawing.width / drawing.height));

  // Wolne miejsce na kartkę (obszar treści sceny) — zapamiętane, bo po wyczyszczeniu rysunku
  // kartka dopasowuje się od nowa, a obserwator nie zgłosi rozmiaru, który się nie zmienił.
  const stage = view.querySelector('.guest__stage');
  let stageWidth = 0;
  let stageHeight = 0;
  const fitSheet = () => {
    const frame = drawing.isEmpty ? sheetFrame(stageWidth, stageHeight) : null;
    if (frame) drawing.setSheet(frame);
  };
  // Scena ma rozmiar z siatki widoku, a nie z kartki, więc dopasowanie kartki nie zmienia sceny (bez pętli).
  const stageObserver = new ResizeObserver(([entry]) => {
    stageWidth = entry.contentRect.width;
    stageHeight = entry.contentRect.height;
    fitSheet();
  });
  stageObserver.observe(stage);

  // Poprawianie pomyłek: „Cofnij” zdejmuje ostatnią kreskę (kolejne naciśnięcia — kolejne kreski),
  // „Wyczyść” usuwa wszystko, ale dopiero po potwierdzeniu, bo tego nie da się cofnąć.
  const undoButton = view.querySelector('.guest__undo');
  const clearButton = view.querySelector('.guest__clear');
  const confirmClear = createConfirmDialog(view, {
    title: 'Wyczyścić cały rysunek?',
    message: 'Wszystkie kreski znikną i nie da się ich przywrócić.',
    confirmLabel: 'Wyczyść',
  });
  undoButton.addEventListener('click', () => {
    const { strokes } = drawing;
    if (strokes.length > 0) drawing.removeStroke(strokes[strokes.length - 1].id);
  });
  clearButton.addEventListener('click', async () => {
    if (await confirmClear.ask()) drawing.clear();
  });

  // Pusta kartka: podpowiedź widoczna, przyciski wyłączone. Atrybuty zmieniane tylko przy zmianie
  // stanu — inaczej każde zdarzenie wskaźnika przeliczałoby style strony.
  let shownEmpty = null;
  const showEmptiness = () => {
    const empty = drawing.isEmpty;
    if (empty === shownEmpty) return;
    shownEmpty = empty;
    hint.hidden = !empty;
    undoButton.disabled = empty;
    clearButton.disabled = empty;
  };

  const unsubscribe = drawing.subscribe((change) => {
    if (change.type === 'sheet' || change.type === 'load') showSheetShape();
    // Po zdjęciu ostatniej kreski kartka jest znowu pusta, więc znowu dopasowuje się do ekranu (D-14).
    if (change.type === 'clear' || change.type === 'load' || change.type === 'stroke-remove') fitSheet();
    showEmptiness();
    sheet.requestRedraw();
  });
  showSheetShape();
  showEmptiness();

  return {
    setStatus: status.set,
    destroy() {
      unsubscribe();
      confirmClear.destroy();
      input.destroy();
      stageObserver.disconnect();
      sheet.destroy();
      view.remove();
    },
  };
}
