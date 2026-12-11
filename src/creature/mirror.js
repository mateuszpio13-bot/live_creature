// Lustro stworka u gościa (E6-06, D-02): stworka liczy silnik hosta, a gość pokazuje jego pozę na tej
// samej migawce i szkielecie co host (szkielet: oś i oczy wybrane przez parser hosta, creature-parser.js),
// w kadrze pola hosta. Pozy podaje push kilkanaście razy na sekundę, a lustro odtwarza je z bufora
// (render/pose-buffer.js) we własnej pętli requestAnimationFrame. Ta sama skóra (skin.js), te same oczy
// (createEyeLayout) i ten sam renderer co u hosta, ale bez fizyki, zachowań i losowości — miejsce,
// szturchnięcia, marsz i mrugnięcia są jak u hosta, z opóźnieniem bufora. Do pierwszej pozy scena jest
// pusta. Silnik nie zna sieci (K-3): pozy z wiadomości podaje app.js; wejściem jest creature.js
// (createCreatureMirror).
// Stery gościa (E6-07, K-3 wersja 6): lustro przelicza punkt ekranu na jednostki rysunku przez kadr, który
// właśnie pokazuje, a dla stuknięcia dokłada zasięg trafienia w skali swojego ekranu i czas hosta
// pokazanej pozy — silnik hosta wyrówna nim opóźnienie lustra (poke z seenAt).

import { createCanvas, sceneToSheet, sheetScale, sheetToScene } from '../drawing/canvas.js';
import { logger } from '../utils/logger.js';
import { CREATURE_CONFIG } from './creature-config.js';
import { describeWithSkeleton } from './creature-parser.js';
import { createSkin } from './skin.js';
import { isPose } from './pose.js';
import { createEyeLayout } from './animation/blinking.js';
import { createPoseBuffer } from './render/pose-buffer.js';
import { createCreatureRenderer } from './render/creature-renderer.js';

/**
 * Ciało lustra bez sceny: opis postaci z migawki i szkieletu hosta, skóra i oczy ustawiane pozą.
 * Osobno od sceny, żeby testy w Node sprawdziły, że lustro rysuje to samo co host (D-16).
 * @param {Parameters<typeof describeWithSkeleton>[0]} snapshot migawka K-1 stworka hosta
 * @param {Parameters<typeof describeWithSkeleton>[1]} skeleton szkielet hosta (creature.skeleton())
 * @param {typeof CREATURE_CONFIG} [config]
 * @returns {{
 *   count: number,
 *   strokes: ReturnType<typeof createSkin>['strokes'],
 *   eyes: ReturnType<typeof createEyeLayout>['eyes'],
 *   show: (sample: { nodes: ArrayLike<number>, widths: ArrayLike<number>, open: number, lookX: number, lookY: number }) => void,
 * }} count — liczba węzłów kręgosłupa (długość pozy); strokes i eyes — stan dla renderera; show — ciało
 *   w pozie: węzły, grubość, powieki i spojrzenie (próbka bufora)
 */
export function createMirrorBody(snapshot, skeleton, config = CREATURE_CONFIG) {
  const description = describeWithSkeleton(snapshot, skeleton);
  const skin = createSkin(description);
  const layout = createEyeLayout(description, config);
  skin.pose();
  layout.place(skin.locate, 1);
  return {
    count: skin.widths.length,
    strokes: skin.strokes,
    eyes: layout.eyes,
    show(sample) {
      skin.nodes.set(sample.nodes);
      skin.widths.set(sample.widths);
      skin.pose();
      layout.place(skin.locate, sample.open);
      layout.look(sample.lookX, sample.lookY);
    },
  };
}

/**
 * Punkt rysunku → punkt sceny lustra (piksele CSS): kadr wpisany w scenę i wyśrodkowany jak kartka,
 * przesunięty o swój róg — to samo przejście, które renderer ustawia na kontekście (frame).
 * @param {{ x: number, y: number, width: number, height: number }} frame kadr w jednostkach rysunku
 * @param {{ width: number, height: number }} size scena w pikselach CSS
 * @param {number} x
 * @param {number} y
 * @returns {{ x: number, y: number }}
 */
export function frameToScene(frame, size, x, y) {
  return sheetToScene(frame, size, x - frame.x, y - frame.y);
}

/**
 * Punkt sceny lustra → punkt rysunku: odwrotność frameToScene. Scena bez rozmiaru daje wartości
 * nieskończone albo NaN — sprawdza je wołający (jak sceneToSheet).
 * @param {{ x: number, y: number, width: number, height: number }} frame
 * @param {{ width: number, height: number }} size
 * @param {number} x
 * @param {number} y
 * @returns {{ x: number, y: number }}
 */
export function sceneToFrame(frame, size, x, y) {
  const point = sceneToSheet(frame, size, x, y);
  return { x: point.x + frame.x, y: point.y + frame.y };
}

/**
 * Lustro stworka hosta w kontenerze sceny gościa (K-3 wersja 5 — createCreatureMirror w creature.js).
 * @param {{ width: number, height: number, strokes: ReadonlyArray<{ points: ReadonlyArray<number>, lineWidth: number }> }} snapshot
 *   migawka K-1, z której host zrobił stworka — co najmniej jedna kreska
 * @param {{ container: HTMLElement, skeleton: Parameters<typeof describeWithSkeleton>[1], config?: typeof CREATURE_CONFIG }} options
 *   container — element sceny (rozmiar z CSS strony); skeleton — szkielet hosta; config — w testach
 * @returns {{ push: (pose: unknown) => boolean, start: () => void, stop: () => void, isRunning: () => boolean,
 *   destroy: () => void,
 *   clientToDrawing: (clientX: number, clientY: number) => ({ x: number, y: number } | null),
 *   drawingToClient: (x: number, y: number) => ({ x: number, y: number } | null),
 *   pokeTarget: (clientX: number, clientY: number) => ({ x: number, y: number, reach: number, seenAt: number } | null),
 * }} push — poza z silnika hosta (creature.pose()); false — błędna (wpis w dzienniku) albo nie nowsza
 *   niż ostatnia; start/stop — pętla odtwarzania (zatrzymane lustro zamiera na ostatniej klatce, a pozy
 *   dalej trafiają do bufora); clientToDrawing i drawingToClient (K-3 wersja 6) — jak u stworka hosta,
 *   ale przez pokazany kadr; null także do pierwszej pozy (pusta scena, kadru hosta jeszcze nie ma);
 *   pokeTarget — stuknięcie w punkcie ekranu jako opcje poke hosta: punkt rysunku, zasięg trafienia
 *   (config.poke.hitSlopPx w skali tego lustra) i czas hosta pokazanej pozy; po destroy każda metoda
 *   to pusta operacja (przeliczenia — null)
 */
export function createMirror(snapshot, { container, skeleton, config = CREATURE_CONFIG } = {}) {
  if (!Array.isArray(snapshot?.strokes) || snapshot.strokes.length === 0) {
    throw new TypeError('Lustro stworka potrzebuje rysunku z co najmniej jedną kreską (K-3).');
  }
  if (!container) throw new TypeError('Lustro stworka potrzebuje kontenera sceny (K-3).');
  const body = createMirrorBody(snapshot, skeleton, config);
  const buffer = createPoseBuffer({ count: body.count, ...config.mirror });

  // Kadr: widoczna scena hosta w jednostkach rysunku, wpisana w scenę gościa zamiast kartki — gość widzi
  // pole hosta i miejsce stworka na nim. Do pierwszej pozy — kartka.
  const frame = { x: 0, y: 0, width: snapshot.width, height: snapshot.height };
  const renderer = createCreatureRenderer({
    width: snapshot.width,
    height: snapshot.height,
    strokes: body.strokes,
    // Ten sam atrament co kartka gościa i stworek hosta (zmienna --ink z miejsca osadzenia).
    style: { color: getComputedStyle(container).getPropertyValue('--ink').trim() || config.scene.fallbackInk },
    eyes: body.eyes,
    config,
    frame,
  });
  // Czas hosta pokazanej pozy (próbka bufora) — null, dopóki lustro nie ma pozy z hosta.
  let shownAt = null;
  // Rozmiar sceny z ostatniego rysowania (piksele CSS) — według niego przeliczamy punkty ekranu, jak
  // w creature.js: sceny bez rozmiaru createCanvas nie rysuje, a ukrytą scenę rozpoznaje sceneRect.
  let sceneSize = null;
  const scene = createCanvas(container, {
    label: 'Stworek hosta',
    draw: (ctx, size) => {
      sceneSize = size;
      if (shownAt !== null) renderer.draw(ctx, size);
    },
  });

  let running = false;
  let destroyed = false;
  let frameRequest = 0;
  // Pętla odtwarzania: próbka bufora na chwilę klatki; bez zmian (poza stoi) — bez przerysowania.
  const onFrame = (time) => {
    frameRequest = requestAnimationFrame(onFrame);
    const sample = buffer.sample(time);
    if (sample === null) return;
    body.show(sample);
    frame.x = sample.frameX;
    frame.y = sample.frameY;
    frame.width = sample.frameWidth;
    frame.height = sample.frameHeight;
    shownAt = sample.time;
    scene.redraw();
  };

  /** Prostokąt płótna na ekranie — null bez pozy z hosta, bez rozmiaru sceny i po destroy. */
  function sceneRect() {
    if (destroyed || shownAt === null || sceneSize === null) return null;
    const rect = scene.canvas.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 ? rect : null;
  }

  // Punkt ekranu → jednostki rysunku przez pokazany kadr. Płótno pokazuje obraz narysowany w rozmiarze
  // sceny, rozciągnięty na swój prostokąt na ekranie, więc położenie przenosimy ułamkami prostokąta.
  function clientToDrawing(clientX, clientY) {
    const rect = sceneRect();
    if (rect === null) return null;
    const point = sceneToFrame(
      frame,
      sceneSize,
      ((clientX - rect.left) / rect.width) * sceneSize.width,
      ((clientY - rect.top) / rect.height) * sceneSize.height,
    );
    return Number.isFinite(point.x) && Number.isFinite(point.y) ? point : null;
  }

  return {
    clientToDrawing,
    drawingToClient(x, y) {
      const rect = sceneRect();
      if (rect === null) return null;
      const inScene = frameToScene(frame, sceneSize, x, y);
      const point = {
        x: rect.left + (inScene.x / sceneSize.width) * rect.width,
        y: rect.top + (inScene.y / sceneSize.height) * rect.height,
      };
      return Number.isFinite(point.x) && Number.isFinite(point.y) ? point : null;
    },
    pokeTarget(clientX, clientY) {
      const point = clientToDrawing(clientX, clientY);
      if (point === null) return null;
      // Ten sam zapas w pikselach, co u hosta, ale ekranu gościa: małe lustro to więcej jednostek rysunku.
      const reach = config.poke.hitSlopPx / sheetScale(frame, sceneSize);
      return Number.isFinite(reach) ? { x: point.x, y: point.y, reach, seenAt: shownAt } : null;
    },
    push(pose) {
      if (destroyed) return false;
      if (!isPose(pose, body.count)) {
        logger.warn('creature', 'błędna poza lustra — pomijam');
        return false;
      }
      return buffer.push(pose, performance.now());
    },
    start() {
      if (destroyed || running) return;
      running = true;
      frameRequest = requestAnimationFrame(onFrame);
    },
    stop() {
      running = false;
      cancelAnimationFrame(frameRequest);
      frameRequest = 0;
    },
    isRunning: () => running,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      running = false;
      cancelAnimationFrame(frameRequest);
      frameRequest = 0;
      scene.destroy();
    },
  };
}
