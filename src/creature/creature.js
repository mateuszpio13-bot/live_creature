// Publiczne API silnika stworka (kontrakt K-3) — jedyne wejście do creature/: modułów silnika nie
// importuje się spoza niego. Silnik dostaje migawkę rysunku (K-1, z drawing.snapshot()) na własność —
// późniejsze rysowanie i ścieranie gościa zmienia tablice żywego modelu, ale nie migawkę — oraz kontener
// sceny. Nie zna sieci ani interfejsu (D-02, §3.3), więc działa tak samo u hosta i w piaskownicy
// dev/sandbox.html. Silnik: parser (opis postaci) → rig (kręgosłup z fizyką, D-13) → jedna pętla
// requestAnimationFrame na stworka (§4.4): update stałym krokiem, pose, jedno przerysowanie sceny.
// Renderer rysuje zdeformowane kreski z rig.strokes tą samą funkcją co kartka (K-1).
// Wersja 2 kontraktu (E6-00): przeliczenie punktów ekranu na jednostki rysunku i szturchnięcie
// w dwóch trybach (D-20): sprężystym i przesuwającym — w tym drugim stworek sunie po widocznej
// scenie, więc silnik przelicza jej granice na jednostki rysunku przy każdej zmianie rozmiaru.
// Zdarzenia wskaźnika obsługuje strona (piaskownica, widok hosta) — silnik dostaje tylko punkt.
// Zachowania (K-4, E6-01): menedżer trybów z rejestru woła wybrany tryb przed każdym krokiem fizyki
// i składa pokrętła ciała rig-a; setBehavior tylko wybiera tryb.
// Wersja 3 (E6-03): wejście trybów input(name, value) — kanały z nazwą, które czyta wybrany tryb:
// punkt wskazany kursorem lub palcem ('point', podążanie), później np. takt muzyki (E8-04). Nowy
// kanał to nowa nazwa, nie nowa metoda — skąd przychodzi wartość, silnik nie wie.
// Wersja 4 (E6-05): tryb do pokazania — odczyt behavior(), zdarzenie zmiany przez subscribe (także
// powrót do spoczynku po błędzie trybu) i lista nazw BEHAVIOR_NAMES. Panel hosta i stan u gościa
// (E6-06) pokazują tryb, w którym stworek naprawdę jest, a nie ten, który ktoś kliknął.
// Wersja 5 (E6-06, D-02): lustro u gościa. Stworek hosta oddaje szkielet (oś i oczy z analizy rysunku)
// i pozę z ostatniej klatki (węzły, grubość, powieki, wzrok, kadr — pose.js); createCreatureMirror
// rysuje je u gościa na tej samej migawce, bez fizyki i zachowań. Silnik dalej nie zna sieci: szkielet
// i pozy przenosi app.js.
// Wersja 6 (E6-07, D-21): stery gościa. Lustro przelicza stuknięcie na punkt rysunku z zasięgiem trafienia
// w skali ekranu gościa i chwilą pozy, którą gość widział (pokeTarget); poke przyjmuje oba, a punkt
// przesuwa o drogę ciała od tamtej chwili (body-trail.js) — lustro pokazuje stworka z opóźnieniem.

import { createCanvas, sceneToSheet, sheetScale, sheetToScene } from '../drawing/canvas.js';
import { logger } from '../utils/logger.js';
import { createBodyTrail } from './body-trail.js';
import { CREATURE_CONFIG } from './creature-config.js';
import { parseDrawing, skeletonOf } from './creature-parser.js';
import { capturePose } from './pose.js';
import { createRig } from './rig.js';
import { createBehaviorManager } from './animation/behavior-manager.js';
import { BEHAVIORS } from './animation/behaviors/registry.js';
import { createEyes } from './animation/blinking.js';
import { createCreatureRenderer } from './render/creature-renderer.js';

// Tryby szturchnięcia (D-20): sprężysty — odskok i powrót w miejsce, w którym stworek stoi;
// przesuwający — dodatkowo ślizg całego stworka po scenie.
const POKE_MODES = Object.freeze(new Set(['spring', 'push']));

/**
 * Nazwy zachowań (K-3 wersja 4, K-4) w kolejności rejestru — z nich panel hosta buduje przyciski
 * trybów, także przed pierwszym OŻYW. Rejestr jest wspólny dla wszystkich stworków, więc lista nie
 * zależy od rysunku: tryb, który na danym rysunku nie wejdzie, zostaje na liście, a jego wybór
 * kończy się w spoczynku (bez zdarzenia zmiany).
 */
export const BEHAVIOR_NAMES = Object.freeze(BEHAVIORS.map(({ name }) => name));

/**
 * Lustro stworka hosta u gościa (K-3 wersja 5, D-02): createCreatureMirror(snapshot, { container,
 * skeleton }) z push(pose) / start / stop / isRunning / destroy — opis w mirror.js.
 */
export { createMirror as createCreatureMirror } from './mirror.js';

/**
 * Tworzy stworka z migawki rysunku i osadza jego scenę (płótno) w kontenerze.
 * Wszystkie metody uchwytu są idempotentne; po `destroy()` każda jest pustą operacją (K-3).
 * @param {{ width: number, height: number, strokes: Array<{ points: number[], lineWidth: number }> }} snapshot
 *   migawka K-1 z co najmniej jedną kreską — mniej to błąd programisty (OŻYW sprawdza przed wywołaniem)
 * @param {{ container: HTMLElement, config?: typeof CREATURE_CONFIG }} options
 *   container — element sceny (rozmiar z CSS strony); config — parametry, wstrzykiwane w testach
 * @returns {{ start: () => void, stop: () => void, setBehavior: (name: string) => void,
 *   behavior: () => string,
 *   subscribe: (listener: (event: { type: 'behavior', name: string }) => void) => () => void,
 *   isRunning: () => boolean, destroy: () => void,
 *   clientToDrawing: (clientX: number, clientY: number) => ({ x: number, y: number } | null),
 *   drawingToClient: (x: number, y: number) => ({ x: number, y: number } | null),
 *   poke: (x: number, y: number, mode?: 'spring' | 'push', options?: { reach?: number, seenAt?: number }) => boolean,
 *   input: (name: string, value: Readonly<Record<string, number>> | null) => boolean,
 *   skeleton: () => (ReturnType<typeof skeletonOf> | null),
 *   pose: () => (import('./pose.js').Pose | null) }}
 */
export function createCreature(snapshot, { container, config = CREATURE_CONFIG } = {}) {
  if (!Array.isArray(snapshot?.strokes) || snapshot.strokes.length === 0) {
    throw new TypeError('Stworek potrzebuje rysunku z co najmniej jedną kreską (K-3).');
  }
  if (!container) throw new TypeError('Stworek potrzebuje kontenera sceny (K-3).');

  let running = false;
  let destroyed = false;

  const description = parseDrawing(snapshot, config);
  const rig = createRig(description, config);
  const eyes = createEyes(description, rig, config);
  // Tryby powstają tu raz (K-4); stworek zaczyna w spoczynku.
  const behaviors = createBehaviorManager({ rig, eyes, description, behaviors: BEHAVIORS, config });

  // Słuchacze zdarzeń stworka (K-3 wersja 4) — na razie jedno: zmiana wybranego zachowania.
  const listeners = new Set();
  let announcing = false;
  /**
   * Ogłasza zmianę trybu, jeśli zaszła: po setBehavior i po klatce (powrót do spoczynku po błędzie
   * trybu zachodzi w kroku fizyki — słuchacz dostaje go dopiero po nim). Słuchacz, który sam
   * przełącza tryb, nie zagnieżdża ogłoszeń: jego zmianę ogłasza ta sama pętla po bieżącej, więc
   * każdy słuchacz widzi zmiany w kolejności, w jakiej zaszły. Błąd słuchacza nie zatrzymuje
   * pozostałych ani animacji (§4.1).
   */
  function announceBehavior() {
    if (announcing) return;
    announcing = true;
    try {
      for (let name = behaviors.takeChange(); name !== null; name = behaviors.takeChange()) {
        const event = Object.freeze({ type: 'behavior', name });
        for (const listener of listeners) {
          try {
            listener(event);
          } catch (error) {
            logger.error('creature', error);
          }
        }
      }
    } finally {
      announcing = false;
    }
  }

  // Ten sam atrament co kartka (zmienna --ink z miejsca osadzenia): stworek ma wyglądać jak ożywiony
  // rysunek gościa, nie jak nowy obiekt w innym kolorze.
  const strokeStyle = {
    color: getComputedStyle(container).getPropertyValue('--ink').trim() || config.scene.fallbackInk,
  };

  // Scena rysuje bieżącą pozę stworka; createCanvas woła draw też po zmianie rozmiaru i odzyskaniu
  // kontekstu, więc zatrzymany stworek nie znika z ekranu (ostatnia klatka zostaje — K-3).
  const sheet = { width: snapshot.width, height: snapshot.height };
  const renderer = createCreatureRenderer({
    width: sheet.width,
    height: sheet.height,
    strokes: rig.strokes,
    style: strokeStyle,
    eyes: eyes.eyes,
    config,
  });
  // Rozmiar sceny z ostatniego rysowania (piksele CSS; createCanvas podaje ten sam obiekt aż do zmiany
  // rozmiaru, więc zapamiętanie niczego nie alokuje): w niego wpisana jest kartka, więc według niego
  // przeliczamy punkty ekranu. Przed pierwszym rysowaniem — brak. Sceny bez rozmiaru createCanvas
  // nie rysuje, więc po ukryciu zostaje ostatni niezerowy rozmiar; ukrytą scenę rozpoznaje sceneRect.
  let sceneSize = null;
  // Granice ślizgu stworka (D-20): do pierwszego rysowania kartka, potem cała widoczna scena —
  // pas obok wpisanej kartki też jest sceną.
  rig.setBounds(0, 0, sheet.width, sheet.height);
  const scene = createCanvas(container, {
    label: 'Ożywiony stworek',
    draw: (ctx, size) => {
      if (size !== sceneSize) {
        sceneSize = size;
        updateBounds();
      }
      renderer.draw(ctx, size);
    },
  });

  // Kadr dla lustra u gościa (pose): widoczna scena w jednostkach rysunku — ten sam prostokąt co granice
  // ślizgu; do pierwszego rysowania kartka.
  const frame = { x: 0, y: 0, width: sheet.width, height: sheet.height };
  // Środek ciała w ostatnich klatkach — dla szturchnięć z lustra gościa (seenAt w poke).
  const trail = createBodyTrail(config.poke.trailFrames);

  /** Widoczna scena w jednostkach rysunku → granice ślizgu i kadr; po zmianie rozmiaru stworek wraca w kadr. */
  function updateBounds() {
    const topLeft = sceneToSheet(sheet, sceneSize, 0, 0);
    const bottomRight = sceneToSheet(sheet, sceneSize, sceneSize.width, sceneSize.height);
    rig.setBounds(topLeft.x, topLeft.y, bottomRight.x, bottomRight.y);
    frame.x = topLeft.x;
    frame.y = topLeft.y;
    frame.width = bottomRight.x - topLeft.x;
    frame.height = bottomRight.y - topLeft.y;
  }

  /** Prostokąt płótna sceny na ekranie — null, gdy scena nie ma rozmiaru albo stworka zniszczono. */
  function sceneRect() {
    if (destroyed || sceneSize === null) return null;
    const rect = scene.canvas.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 ? rect : null;
  }

  // Jedna pętla requestAnimationFrame na stworka (§4.4): fizyka stałym krokiem w rig.update
  // (akumulator i limit skoku czasu tam) z krokiem zachowań przed każdym krokiem fizyki, potem poza
  // i jedno pełne przerysowanie sceny.
  let frameRequest = 0;
  let lastFrameTime = 0;
  // Chwila ostatniej narysowanej klatki (zegar strony, jak czas klatki requestAnimationFrame) — czas pozy
  // dla lustra. Do pierwszej klatki: chwila utworzenia, poza spoczynkowa.
  let shownAt = performance.now();
  const onFrame = (time) => {
    frameRequest = requestAnimationFrame(onFrame);
    // Pierwsza klatka po starcie i po wznowieniu nie ma poprzedniej — bez skoku czasu.
    const repaired = rig.update(lastFrameTime === 0 ? 0 : time - lastFrameTime, behaviors.step);
    // Zdrowy stan nie potrzebuje napraw: wartość nieskończona w łańcuchu to błąd kodu, który go
    // ruszał (np. zachowania), więc ma zostawić ślad (§4.1); logger sam tłumi powtórki.
    if (repaired > 0) logger.warn('creature', `wartości nieskończone w łańcuchu — naprawione węzły: ${repaired}`);
    lastFrameTime = time;
    // Zmiana trybu z kroku (powrót do spoczynku po błędzie) — ogłoszona po nim; słuchacz mógł przy
    // tym zniszczyć stworka, a zniszczony już nie rysuje.
    announceBehavior();
    if (destroyed) return;
    rig.pose();
    // Oczy i mruganie idą za zegarem symulacji: zatrzymany stworek nie mruga.
    eyes.update(rig.time());
    scene.redraw();
    shownAt = time;
    trail.record(time, rig.nodes);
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
    /**
     * Przełącza zachowanie (K-4) — płynnie, przez config.behaviors.blendS. Nieznana nazwa to wpis
     * do dziennika, zachowanie bez zmian. Zatrzymany stworek zmienia tryb, a przejście rusza po
     * wznowieniu. Zmianę słuchacze dostają od razu, przed powrotem z tej metody (subscribe).
     */
    setBehavior(name) {
      if (destroyed) return;
      if (!behaviors.select(name)) logger.warn('creature', `nieznane zachowanie: ${String(name)}`);
      announceBehavior();
    },
    /**
     * Nazwa wybranego zachowania (K-3 wersja 4): początkowo 'idle'; po wyborze trybu, który nie
     * wszedł, i po błędzie trybu — znów 'idle'. Po destroy() — ostatnia.
     */
    behavior: () => behaviors.current(),
    /**
     * Zdarzenia stworka (K-3 wersja 4): { type: 'behavior', name } — zmiana wybranego zachowania.
     * Przychodzi po setBehavior (synchronicznie) i po powrocie do spoczynku po błędzie trybu (po klatce,
     * w której zaszedł); nieudany wybór — nieznana nazwa albo tryb, który nie wszedł — zmianą nie jest.
     * Błąd słuchacza trafia do dziennika. Po destroy() zdarzeń już nie ma.
     * @param {(event: { type: 'behavior', name: string }) => void} listener
     * @returns {() => void} wypisanie się
     */
    subscribe(listener) {
      if (typeof listener !== 'function') throw new TypeError('Słuchacz stworka musi być funkcją (K-3).');
      if (destroyed) return () => {};
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /** Czy animacja trwa (po `destroy()` zawsze false). */
    isRunning: () => running,
    /**
     * Punkt w pikselach CSS okna (clientX/clientY zdarzenia wskaźnika) → jednostki rysunku (K-3).
     * Poza kartką wartości wychodzą poza jej wymiary. Null — scena bez rozmiaru, wartość
     * nieskończona, stworek zniszczony.
     */
    clientToDrawing(clientX, clientY) {
      const rect = sceneRect();
      if (rect === null) return null;
      // Płótno pokazuje obraz narysowany w rozmiarze sceny, rozciągnięty na swój prostokąt na ekranie
      // (różnią się np. o obramowanie kontenera), więc położenie przenosimy ułamkami prostokąta.
      const point = sceneToSheet(
        sheet,
        sceneSize,
        ((clientX - rect.left) / rect.width) * sceneSize.width,
        ((clientY - rect.top) / rect.height) * sceneSize.height,
      );
      return Number.isFinite(point.x) && Number.isFinite(point.y) ? point : null;
    },
    /** Jednostki rysunku → piksele CSS okna; odwrotność clientToDrawing, null w tych samych sytuacjach. */
    drawingToClient(x, y) {
      const rect = sceneRect();
      if (rect === null) return null;
      const inScene = sheetToScene(sheet, sceneSize, x, y);
      const point = {
        x: rect.left + (inScene.x / sceneSize.width) * rect.width,
        y: rect.top + (inScene.y / sceneSize.height) * rect.height,
      };
      return Number.isFinite(point.x) && Number.isFinite(point.y) ? point : null;
    },
    /**
     * Szturchnięcie w punkcie (jednostki rysunku): gdy trafia w sylwetkę stworka w bieżącej pozie
     * (z zapasem config.poke.hitSlopPx pikseli ekranu), ciało odskakuje od palca i ściska się wokół
     * miejsca dotknięcia. Tryb 'spring' (domyślny): stworek wraca w miejsce, w którym stał;
     * 'push': sunie w stronę odepchnięcia i w nowym miejscu wraca do kształtu z rysunku, w granicach
     * widocznej sceny (D-20). Nieznany tryb to wpis do dziennika bez szturchnięcia. Zatrzymany
     * stworek nie reaguje — impuls nie czeka na wznowienie.
     * Opcje (K-3 wersja 6, E6-07) — stuknięcie z lustra gościa (mirror.pokeTarget): `reach` — zasięg
     * trafienia w jednostkach rysunku zamiast zapasu w skali tej sceny (gość ma inny ekran); `seenAt` —
     * chwila pozy (czas z pose()), w której wskazano punkt: punkt przesuwa się o drogę środka ciała od
     * tamtej chwili, więc trafia w to miejsce ciała, które gość dotknął w opóźnionym lustrze. Błędna
     * opcja (zasięg ujemny, wartość nieskończona) to wpis do dziennika bez szturchnięcia.
     * @returns {boolean} czy trafiło
     */
    poke(x, y, mode = 'spring', options = undefined) {
      if (destroyed) return false;
      if (!POKE_MODES.has(mode)) {
        logger.warn('creature', `nieznany tryb szturchnięcia: ${String(mode)}`);
        return false;
      }
      const reach = options?.reach;
      const seenAt = options?.seenAt;
      if ((reach !== undefined && !(Number.isFinite(reach) && reach >= 0)) || (seenAt !== undefined && !Number.isFinite(seenAt))) {
        logger.warn('creature', 'błędne opcje szturchnięcia');
        return false;
      }
      if (!running) return false;
      // Zapas trafienia w pikselach ekranu przeliczony na jednostki rysunku w skali sceny z ostatniego
      // rysowania (także sceny już ukrytej); przed pierwszym rysowaniem — bez zapasu.
      const scale = sceneSize === null ? 0 : sheetScale(sheet, sceneSize);
      const slop = reach ?? (scale > 0 ? config.poke.hitSlopPx / scale : 0);
      if (seenAt === undefined) return rig.poke(x, y, slop, mode);
      const shift = trail.shiftSince(seenAt);
      return rig.poke(x + shift.x, y + shift.y, slop, mode);
    },
    /**
     * Wejście trybów (K-3 wersja 3, K-4): nowa wartość kanału o nazwie jak tryb — zwykły obiekt
     * z kilkoma skończonymi liczbami — albo null, gdy wejścia już nie ma. Kanał 'point' to punkt
     * wskazany kursorem lub palcem: { x, y } w jednostkach rysunku (z clientToDrawing); idzie za nim
     * podążanie (E6-03). Silnik tylko przechowuje wartość, a czyta ją wybrany tryb w każdym kroku —
     * zatrzymany stworek zastanie ją po wznowieniu. Błędna nazwa albo wartość to wpis do dziennika
     * i false, kanał zostaje bez zmian. @returns {boolean} czy przyjęto
     */
    input(name, value) {
      if (destroyed) return false;
      if (behaviors.input(name, value)) return true;
      logger.warn('creature', `błędne wejście trybu: ${String(name)}`);
      return false;
    },
    /**
     * Szkielet dla lustra u gościa (K-3 wersja 5): węzły spoczynkowe osi i oczy wybrane z rysunku —
     * zwykły obiekt gotowy do JSON, stały przez całe życie stworka. Null po destroy().
     */
    skeleton() {
      return destroyed ? null : skeletonOf(description);
    },
    /**
     * Poza z ostatniej narysowanej klatki dla lustra u gościa (K-3 wersja 5, pose.js): nowy obiekt gotowy
     * do JSON. Czas to chwila tej klatki — zatrzymany stworek oddaje wciąż tę samą pozę z tym samym
     * czasem. Kadr to widoczna scena w jednostkach rysunku. Null po destroy().
     */
    pose() {
      if (destroyed) return null;
      return capturePose({
        time: shownAt,
        nodes: rig.nodes,
        widths: rig.widths,
        // Powieki obu oczu zamykają się razem (blinking.js) — jedno otwarcie wystarczy.
        open: eyes.eyes[0].openness,
        lookX: eyes.gazeX(),
        lookY: eyes.gazeY(),
        frame,
      });
    },
    /** Zatrzymuje animację i usuwa scenę z kontenera. Ponowne ożywienie to nowy `createCreature`. */
    destroy() {
      if (destroyed) return;
      destroyed = true;
      running = false;
      cancelAnimationFrame(frameRequest);
      frameRequest = 0;
      listeners.clear();
      scene.destroy();
    },
  };
}
