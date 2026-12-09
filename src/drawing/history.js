// Historia czynności gościa dla „Cofnij” (E3-10). Czynność to narysowana kreska albo jedno starcie, czyli
// wszystko, co gumka zrobiła od dotknięcia do puszczenia. „Cofnij” cofa ostatnią czynność: kreskę usuwa,
// a starcie odwraca — zdejmuje kawałki i przywraca kreski sprzed starcia.
//
// Przywrócona kreska dostaje nowy identyfikator (K-1: numery nie wracają, bo zna je host i spóźnione
// wiadomości), więc wcześniejsze czynności, które ją wskazują, dostają nowy numer. Czynności cofa się
// od ostatniej, więc przed cofnięciem każdej rysunek jest dokładnie w stanie tuż po niej: jej kawałki
// istnieją, a przywracane kreski mieszczą się w limitach rysunku.
//
// Narysowane kreski historia zapisuje sama ze zdarzeń modelu (stroke-start), więc wejście pióra nic o niej
// nie wie. Wyczyszczenie, nowa kartka i wczytanie zaczynają historię od nowa: „Wyczyść” jest nieodwracalne
// (dlatego pyta o potwierdzenie), a kresek ze starej kartki nie da się sensownie przenieść na nową.

import { logger } from '../utils/logger.js';
import { eraseAlong as eraseDrawing } from './eraser.js';

/**
 * @typedef {import('./eraser.js').StrokeCopy} StrokeCopy
 * @typedef {{ kind: 'draw', id: number }} DrawAction
 * @typedef {{ kind: 'erase', removed: StrokeCopy[], added: number[] }} EraseAction
 *   removed — kreski sprzed starcia (do przywrócenia), added — kawałki, które z nich zostały
 */

/**
 * Zaczyna historię rysunku gościa. Twórz ją przed innymi słuchaczami rysunku, którzy czytają canUndo:
 * słuchacze dostają zdarzenia w kolejności zapisu, a historia ma je znać pierwsza.
 * @param {ReturnType<typeof import('./strokes.js').createDrawing>} drawing
 * @param {{ radius?: number }} [options] radius — promień gumki w jednostkach rysunku (domyślnie z konfiguracji)
 */
export function createHistory(drawing, { radius } = {}) {
  /** @type {Array<DrawAction | EraseAction>} */
  let actions = [];
  /** @type {EraseAction | null} starcie w toku — na stosie od pierwszego ruchu, który coś starł */
  let erasing = null;
  // Zmiany rysunku robione przez samą historię (kawałki, przywrócenia) nie są nowymi czynnościami.
  let applying = false;
  /** @type {Set<() => void>} */
  const listeners = new Set();

  function notify() {
    for (const listener of listeners) {
      try {
        listener();
      } catch (error) {
        logger.error('history', error);
      }
    }
  }

  function apply(change) {
    applying = true;
    try {
      return change();
    } finally {
      applying = false;
    }
  }

  function reset() {
    erasing = null;
    if (actions.length === 0) return;
    actions = [];
    notify();
  }

  // Nowy numer przywróconej kreski we wcześniejszych czynnościach.
  function renumber(oldId, newId) {
    for (const action of actions) {
      if (action.kind === 'draw') {
        if (action.id === oldId) action.id = newId;
      } else {
        const index = action.added.indexOf(oldId);
        if (index !== -1) action.added[index] = newId;
      }
    }
  }

  const unsubscribe = drawing.subscribe((change) => {
    if (applying) return;
    if (change.type === 'stroke-start') {
      erasing = null; // nowa kreska zamyka starcie, gdyby wejście nie zgłosiło jego końca
      actions.push({ kind: 'draw', id: change.id });
      notify();
    } else if (change.type === 'clear' || change.type === 'sheet' || change.type === 'load') {
      reset();
    }
  });

  return {
    /** Czy jest co cofnąć. */
    get canUndo() {
      return actions.length > 0;
    },

    /**
     * Ruch gumki po odcinku drogi (pierwszy — przy dotknięciu, z obu końcami w jednym miejscu). Kolejne
     * ruchy aż do endErase() to jedna czynność dla „Cofnij”.
     * @param {readonly [number, number, number, number]} path [ax, ay, bx, by] w jednostkach rysunku
     * @param {number} [moveRadius] promień gumki dla tego ruchu (zależy od wskaźnika); domyślnie z createHistory
     */
    eraseAlong(path, moveRadius = radius) {
      const { removed, added } = apply(() => eraseDrawing(drawing, path, moveRadius));
      if (removed.length === 0) return;
      if (erasing === null) {
        erasing = { kind: 'erase', removed: [], added: [] };
        actions.push(erasing);
      }
      for (const copy of removed) {
        // Kawałek z tego samego starcia to stan pośredni: przed starciem go nie było, więc się go nie przywraca.
        const index = erasing.added.indexOf(copy.id);
        if (index === -1) erasing.removed.push(copy);
        else erasing.added.splice(index, 1);
      }
      erasing.added.push(...added);
      notify();
    },

    /** Koniec starcia (puszczenie albo przerwanie wskaźnika). */
    endErase() {
      erasing = null;
    },

    /**
     * Cofa ostatnią czynność. Czynność zdejmowana jest ze stosu dopiero po zmianie rysunku: w jej trakcie
     * canUndo jest jeszcze prawdą, więc widok nie dopasuje w połowie pustej na chwilę kartki do ekranu.
     * @returns {boolean} false, gdy nie było czego cofnąć
     */
    undo() {
      erasing = null;
      const action = actions.at(-1);
      if (!action) return false;
      if (action.kind === 'draw') {
        apply(() => drawing.removeStroke(action.id));
        actions.pop();
      } else {
        const restored = apply(() =>
          drawing.replaceStrokes(
            action.added,
            action.removed.map(({ points, lineWidth, role }) => ({ points, lineWidth, role })),
          ),
        );
        actions.pop();
        // Nie powinno się zdarzyć (kolejność cofania gwarantuje stan) — czynność przepada, żeby „Cofnij” nie utknęło.
        if (restored === null) logger.error('history', 'Nie udało się cofnąć starcia — pomijam je.');
        else action.removed.forEach((copy, i) => renumber(copy.id, restored[i]));
      }
      notify();
      return true;
    },

    /**
     * Powiadomienie po każdej zmianie historii (także po cofnięciu, gdy rysunek jest już zmieniony).
     * @param {() => void} listener
     * @returns {() => void} wypisanie się
     */
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    destroy() {
      unsubscribe();
      listeners.clear();
      actions = [];
      erasing = null;
    },
  };
}
