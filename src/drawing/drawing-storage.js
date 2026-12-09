// Rysunek gościa w pamięci karty (sessionStorage; decyzja użytkownika z E3-07, D-05). Odświeżenie strony albo
// wyrzucenie karty z pamięci przez Androida nie kasuje kresek: po powrocie kartka wraca, a nowe połączenie
// wysyła ją hostowi (migawka, K-2). Zapis należy do kodu pokoju — inny pokój zaczyna od pustej kartki —
// i znika razem z kartą (tak działa sessionStorage). Nie dotyka DOM: magazyn podaje wywołujący; zapis po zmianie
// moduł odkłada sam, a natychmiastowy (ukrycie lub zamknięcie strony) zleca wywołujący przez save().

import { APP_CONFIG } from '../config/app-config.js';
import { logger } from '../utils/logger.js';

const STORAGE_KEY = 'live-creature.guestDrawing';
const { saveDelayMs } = APP_CONFIG.drawing;

// Zmiany, po których rysunek jest w stanie wartym zapisu. Początek i punkty kreski czekają na jej koniec:
// zapis po każdym ruchu palca kosztowałby cały rysunek w JSON kilkadziesiąt razy na sekundę.
const SETTLED_CHANGES = new Set(['stroke-end', 'stroke-remove', 'clear', 'sheet', 'load']);

/**
 * Przywraca rysunek tego pokoju zapisany w karcie i zapisuje kolejne zmiany.
 * @param {ReturnType<typeof import('./strokes.js').createDrawing>} drawing pusty model, który dopiero powstał
 * @param {{ roomCode: string, storage: Pick<Storage, 'getItem' | 'setItem'> | null }} options
 *   storage — sessionStorage karty albo null, gdy przeglądarka go nie daje (rysunek żyje wtedy tylko w pamięci)
 * @returns {{ restored: boolean, save: () => void, destroy: () => void }}
 *   restored — czy wrócił zapisany rysunek; save — zapis od razu (ukrycie lub zamknięcie strony);
 *   destroy — zapisuje zaległą zmianę i kończy śledzenie
 */
export function keepDrawing(drawing, { roomCode, storage }) {
  let timer = null;

  function save() {
    clearTimeout(timer);
    timer = null;
    if (!storage) return;
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify({ roomCode, drawing: drawing.snapshot() }));
    } catch (error) {
      // Pełny albo zablokowany magazyn: rysowanie działa dalej, tylko odświeżenie nie przywróci kresek.
      logger.warn('drawing', error);
    }
  }

  // Zapis z karty to dane z zewnątrz programu (inna wersja aplikacji, ręczna zmiana): wraca tylko poprawna
  // migawka tego samego pokoju, a każda inna jest pomijana — gość dostaje wtedy pustą kartkę.
  function restore() {
    let saved = null;
    try {
      saved = JSON.parse(storage?.getItem(STORAGE_KEY) ?? 'null');
    } catch {
      return false;
    }
    if (saved?.roomCode !== roomCode) return false;
    try {
      drawing.load(saved.drawing);
      return true;
    } catch (error) {
      logger.warn('drawing', `Pomijam zapisany rysunek: ${error.message}`);
      return false;
    }
  }

  const restored = restore();
  const unsubscribe = drawing.subscribe((change) => {
    if (SETTLED_CHANGES.has(change.type) && timer === null) timer = setTimeout(save, saveDelayMs);
  });

  return {
    restored,
    save,
    destroy() {
      unsubscribe();
      if (timer !== null) save();
    },
  };
}
