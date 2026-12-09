// Odbiór rysunku u hosta: wiadomości K-2 od gościa (już sprawdzone przez dekoder protocol.js) zmieniają
// model rysunku hosta (K-1). Host nie przejmuje identyfikatorów kresek gościa — trzyma mapę id gościa →
// id hosta (po migawce: tożsamość), więc model nie musi przyjmować cudzych numerów (K-2).
//
// Host nigdy nie zgaduje brakujących kresek (§4.3). Gdy zmiana nie pasuje do jego rysunku — nieznana
// kreska, punkty nie od tego miejsca, pełny rysunek — prosi o pełną migawkę i do jej przyjścia pomija
// zmiany przyrostowe: zbudowane na rozjechanym stanie tylko pogłębiałyby różnicę. Kanał jest
// uporządkowany, więc migawka przychodzi po wszystkim, co gość wysłał przed prośbą.

import { logger } from '../utils/logger.js';

/**
 * @param {ReturnType<typeof import('../drawing/strokes.js').createDrawing>} drawing model rysunku hosta
 * @param {{ requestSnapshot: () => void }} actions requestSnapshot — wysłanie `snapshot-request` do gościa
 * @returns {{ apply: (message: { type: string, [field: string]: unknown }) => boolean, readonly waitingForSnapshot: boolean }}
 *   apply zwraca, czy wiadomość dotyczyła rysunku (inne typy zostawia wywołującemu)
 */
export function createDrawingReceiver(drawing, { requestSnapshot }) {
  /** @type {Map<number, number>} id kreski u gościa → id u hosta */
  const strokeIds = new Map();
  let waitingForSnapshot = false;

  // Pierwszy rozjazd prosi o migawkę; kolejne zmiany do jej przyjścia są pomijane bez nowych próśb.
  function desync(reason) {
    if (waitingForSnapshot) return;
    waitingForSnapshot = true;
    logger.warn('drawing', `Rysunek u hosta rozjechał się z rysunkiem gościa (${reason}) — proszę o migawkę.`);
    requestSnapshot();
  }

  function loadSnapshot(snapshot) {
    try {
      drawing.load(snapshot);
    } catch (error) {
      // Dekoder sprawdza migawkę tak samo jak model, więc tu trafia tylko błąd programu.
      logger.error('drawing', error);
      return;
    }
    strokeIds.clear();
    for (const { id } of snapshot.strokes) strokeIds.set(id, id);
    waitingForSnapshot = false;
  }

  // Kreska hosta dla kreski gościa albo null (rozjazd zgłoszony).
  function hostStroke(guestStrokeId, what) {
    const id = strokeIds.get(guestStrokeId);
    const stroke = id === undefined ? undefined : drawing.getStroke(id);
    if (stroke) return stroke;
    desync(`${what} nieznanej kreski ${guestStrokeId}`);
    return null;
  }

  function startStroke({ strokeId, x, y, lineWidth }) {
    // Gość nie używa identyfikatora drugi raz (K-1), więc powtórzony start to rozjazd.
    if (strokeIds.has(strokeId)) return desync(`ponowny start kreski ${strokeId}`);
    // Bez grubości (starsza wersja gościa) model bierze domyślną.
    const id = drawing.beginStroke(x, y, { lineWidth });
    if (id === null) return desync('rysunek hosta nie przyjął kreski');
    strokeIds.set(strokeId, id);
  }

  function addPoints({ strokeId, from, points }) {
    const stroke = hostStroke(strokeId, 'punkty');
    if (!stroke) return;
    const count = stroke.points.length / 2;
    if (from !== count) return desync(`punkty od ${from}, a kreska ma ${count}`);
    for (let i = 0; i < points.length; i += 2) {
      if (!drawing.addPoint(stroke.id, points[i], points[i + 1])) return desync('rysunek hosta nie przyjął punktu');
    }
  }

  function removeStroke({ strokeId }) {
    const stroke = hostStroke(strokeId, 'usunięcie');
    if (!stroke) return;
    strokeIds.delete(strokeId);
    drawing.removeStroke(stroke.id);
  }

  function endStroke({ strokeId }) {
    const stroke = hostStroke(strokeId, 'koniec');
    if (stroke) drawing.endStroke(stroke.id);
  }

  // Map, a nie obiekt: typ z sieci nie trafi w nic z prototypu (np. „toString”).
  const handlers = new Map([
    ['stroke-start', startStroke],
    ['stroke-points', addPoints],
    ['stroke-end', endStroke],
    ['stroke-remove', removeStroke],
  ]);

  return {
    apply(message) {
      if (message.type === 'snapshot') {
        loadSnapshot(message.drawing);
        return true;
      }
      const handle = handlers.get(message.type);
      if (!handle) return false;
      if (!waitingForSnapshot) handle(message);
      return true;
    },
    get waitingForSnapshot() {
      return waitingForSnapshot;
    },
  };
}
