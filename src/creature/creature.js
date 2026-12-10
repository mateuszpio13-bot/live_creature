// Publiczne API silnika stworka (kontrakt K-3) — jedyne wejście do creature/: modułów silnika nie
// importuje się spoza niego. Silnik dostaje migawkę rysunku (K-1, z drawing.snapshot()) na własność —
// późniejsze rysowanie i ścieranie gościa zmienia tablice żywego modelu, ale nie migawkę — oraz kontener
// sceny. Nie zna sieci ani interfejsu (D-02, §3.3), więc działa tak samo u hosta i w piaskownicy
// dev/sandbox.html. Silnik: parser (opis postaci) → rig (kręgosłup z fizyką, D-13) → jedna pętla
// requestAnimationFrame na stworka (§4.4): update stałym krokiem, pose, jedno przerysowanie sceny.
// Renderer rysuje zdeformowane kreski z rig.strokes tą samą funkcją co kartka (K-1).

import { createCanvas } from '../drawing/canvas.js';
import { logger } from '../utils/logger.js';
import { CREATURE_CONFIG } from './creature-config.js';
import { parseDrawing } from './creature-parser.js';
import { createRig } from './rig.js';
import { createEyes } from './animation/blinking.js';
import { createCreatureRenderer } from './render/creature-renderer.js';

// Zachowania stworka (kontrakt K-4 dojdzie w E6): dziś tylko spoczynek.
const BEHAVIORS = Object.freeze(new Set(['idle']));

/**
 * Tworzy stworka z migawki rysunku i osadza jego scenę (płótno) w kontenerze.
 * Wszystkie metody uchwytu są idempotentne; po `destroy()` każda jest pustą operacją (K-3).
 * @param {{ width: number, height: number, strokes: Array<{ points: number[], lineWidth: number }> }} snapshot
 *   migawka K-1 z co najmniej jedną kreską — mniej to błąd programisty (OŻYW sprawdza przed wywołaniem)
 * @param {{ container: HTMLElement, config?: typeof CREATURE_CONFIG }} options
 *   container — element sceny (rozmiar z CSS strony); config — parametry, wstrzykiwane w testach
 * @returns {{ start: () => void, stop: () => void, setBehavior: (name: string) => void,
 *   isRunning: () => boolean, destroy: () => void }}
 */
export function createCreature(snapshot, { container, config = CREATURE_CONFIG } = {}) {
  if (!Array.isArray(snapshot?.strokes) || snapshot.strokes.length === 0) {
    throw new TypeError('Stworek potrzebuje rysunku z co najmniej jedną kreską (K-3).');
  }
  if (!container) throw new TypeError('Stworek potrzebuje kontenera sceny (K-3).');

  let running = false;
  let destroyed = false;
  let behavior = 'idle';

  const description = parseDrawing(snapshot, config);
  const rig = createRig(description, config);
  const eyes = createEyes(description, rig, config);

  // Ten sam atrament co kartka (zmienna --ink z miejsca osadzenia): stworek ma wyglądać jak ożywiony
  // rysunek gościa, nie jak nowy obiekt w innym kolorze.
  const strokeStyle = {
    color: getComputedStyle(container).getPropertyValue('--ink').trim() || config.scene.fallbackInk,
  };

  // Scena rysuje bieżącą pozę stworka; createCanvas woła draw też po zmianie rozmiaru i odzyskaniu
  // kontekstu, więc zatrzymany stworek nie znika z ekranu (ostatnia klatka zostaje — K-3).
  const renderer = createCreatureRenderer({
    width: snapshot.width,
    height: snapshot.height,
    strokes: rig.strokes,
    style: strokeStyle,
    eyes: eyes.eyes,
    config,
  });
  const scene = createCanvas(container, {
    label: 'Ożywiony stworek',
    draw: renderer.draw,
  });

  // Jedna pętla requestAnimationFrame na stworka (§4.4): fizyka stałym krokiem w rig.update
  // (akumulator i limit skoku czasu tam), potem poza i jedno pełne przerysowanie sceny.
  let frameRequest = 0;
  let lastFrameTime = 0;
  const onFrame = (time) => {
    frameRequest = requestAnimationFrame(onFrame);
    // Pierwsza klatka po starcie i po wznowieniu nie ma poprzedniej — bez skoku czasu.
    const repaired = rig.update(lastFrameTime === 0 ? 0 : time - lastFrameTime);
    // Zdrowy stan nie potrzebuje napraw: wartość nieskończona w łańcuchu to błąd kodu, który go
    // ruszał (np. zachowania), więc ma zostawić ślad (§4.1); logger sam tłumi powtórki.
    if (repaired > 0) logger.warn('creature', `wartości nieskończone w łańcuchu — naprawione węzły: ${repaired}`);
    lastFrameTime = time;
    rig.pose();
    // Oczy i mruganie idą za zegarem symulacji: zatrzymany stworek nie mruga.
    eyes.update(rig.time());
    scene.redraw();
  };

  return {
    /** Uruchamia albo wznawia animację. */
    start() {
      if (destroyed || running) return;
      running = true;
      lastFrameTime = 0;
      frameRequest = requestAnimationFrame(onFrame);
    },
    /** Zatrzymuje animację; ostatnia klatka zostaje na płótnie. */
    stop() {
      running = false;
      cancelAnimationFrame(frameRequest);
      frameRequest = 0;
    },
    /** Przełącza zachowanie (K-4). Nieznana nazwa to wpis do dziennika, zachowanie bez zmian. */
    setBehavior(name) {
      if (destroyed) return;
      if (!BEHAVIORS.has(name)) {
        logger.warn('creature', `nieznane zachowanie: ${String(name)}`);
        return;
      }
      behavior = name;
    },
    /** Czy animacja trwa (po `destroy()` zawsze false). */
    isRunning: () => running,
    /** Zatrzymuje animację i usuwa scenę z kontenera. Ponowne ożywienie to nowy `createCreature`. */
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
