// Okno potwierdzenia nieodwracalnej akcji (np. „Wyczyść” u gościa). Natywny <dialog> otwierany przez
// showModal(): przeglądarka sama trzyma w nim fokus, zamyka go klawiszem Esc albo gestem „Wstecz”
// i blokuje stronę pod spodem. Domyślnie wybrana jest bezpieczna odpowiedź — rezygnacja.

import { APP_CONFIG } from '../config/app-config.js';

let nextId = 1; // unikalne id tytułu i treści okna dla czytników ekranu

/**
 * @param {HTMLElement} container
 * @param {{ title: string, message: string, confirmLabel: string, cancelLabel?: string }} options
 * @returns {{ ask: () => Promise<boolean>, destroy: () => void }}
 *   ask — otwiera okno; obietnica daje true tylko po wybraniu przycisku potwierdzenia
 */
export function createConfirmDialog(container, { title, message, confirmLabel, cancelLabel = 'Anuluj' }) {
  const id = `confirm-${nextId++}`;
  const dialog = document.createElement('dialog');
  dialog.className = 'confirm';
  dialog.setAttribute('aria-labelledby', `${id}-title`);
  dialog.setAttribute('aria-describedby', `${id}-message`);
  dialog.innerHTML = `
    <form method="dialog" class="confirm__body">
      <h2 class="confirm__title" id="${id}-title"></h2>
      <p class="confirm__message" id="${id}-message"></p>
      <div class="confirm__actions">
        <button type="submit" value="cancel" class="button" autofocus></button>
        <button type="submit" value="confirm" class="button button--danger"></button>
      </div>
    </form>`;
  // Teksty wstawiane jako tekst, nie HTML: moduł nie zakłada, skąd przyjdą.
  dialog.querySelector('.confirm__title').textContent = title;
  dialog.querySelector('.confirm__message').textContent = message;
  const [cancelButton, confirmButton] = dialog.querySelectorAll('button');
  cancelButton.textContent = cancelLabel;
  confirmButton.textContent = confirmLabel;
  container.append(dialog);

  let answer = null; // obietnica bieżącego pytania
  let resolveAnswer = null;
  const settle = (confirmed) => {
    const resolve = resolveAnswer;
    answer = null;
    resolveAnswer = null;
    resolve?.(confirmed);
  };

  // Przycisk formularza zamyka okno ze swoją wartością; Esc i „Wstecz” — z pustą (rezygnacja).
  const onClose = () => settle(dialog.returnValue === 'confirm');
  // Stuknięcie w tło poza oknem (cel to sam <dialog>, bo treść wypełnia go w całości) — też rezygnacja,
  // ale nie tuż po otwarciu: tam trafia drugie stuknięcie podwójnego naciśnięcia przycisku, który okno otworzył.
  let openedAt = 0;
  const onClick = (event) => {
    if (event.target !== dialog) return;
    if (performance.now() - openedAt < APP_CONFIG.dialog.backdropCloseDelayMs) return;
    dialog.close('cancel');
  };
  dialog.addEventListener('close', onClose);
  dialog.addEventListener('click', onClick);

  return {
    ask() {
      // Pytanie przy już otwartym oknie (tylko z kodu — przycisk pod oknem modalnym jest niedostępny)
      // dostaje tę samą odpowiedź, zamiast otwierać drugie okno.
      if (answer) return answer;
      answer = new Promise((resolve) => {
        resolveAnswer = resolve;
      });
      dialog.returnValue = '';
      dialog.showModal();
      openedAt = performance.now();
      return answer;
    },
    destroy() {
      dialog.removeEventListener('close', onClose);
      dialog.removeEventListener('click', onClick);
      // Widok znika z otwartym pytaniem — to nie jest zgoda.
      settle(false);
      dialog.remove();
    },
  };
}
