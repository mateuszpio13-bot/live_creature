// Szkielet stworka (E4-03, D-13): kręgosłup jako łańcuch sprężyn na węzłach osi z parsera
// i przypięte do niego punkty rysunku. Rig prowadzi fizykę stałym krokiem z akumulatorem
// i limitem skoku czasu (§4.4), a `pose()` przelicza zdeformowane kreski z przypięć (s, d):
// punkt leży na bieżącym (zgiętym) łańcuchu w swoim położeniu wzdłuż osi, odsunięty w poprzek
// o d — w spoczynku odtwarza to rysunek co do punktu. Ruch spoczynkowy (E4-05) to boczna fala
// wędrująca od głowy do ogona: siła kotwiczna przesuniętego celu, liczona w każdym kroku fizyki
// z czasu symulacji — więc jest niezależna od klatek i deterministyczna; dwie niewspółmierne
// częstotliwości nie powtarzają się jak metronom. Bez DOM (D-16), bez alokacji w klatce:
// zdeformowane kreski są pisane w miejsce prealokowanych tablic (§4.4).

import { CREATURE_CONFIG } from './creature-config.js';
import { createSpringChain } from './physics/springs.js';

/**
 * @param {import('./creature-parser.js').CreatureDescription} description opis postaci z parsera
 * @param {typeof CREATURE_CONFIG} [config]
 * @returns {{
 *   update: (elapsedMs: number) => void,
 *   pose: () => void,
 *   locate: (s: number, d: number, target: { x: number, y: number }) => void,
 *   time: () => number,
 *   strokes: Array<{ id: number, lineWidth: number, points: Float64Array }>,
 *   chain: ReturnType<typeof createSpringChain>,
 * }} strokes — zdeformowane kreski w kolejności rysowania (points aktualizuje pose());
 *   locate — punkt (s, d) na bieżącym łańcuchu (np. środek oka), pisany do target bez alokacji;
 *   time — czas symulacji w sekundach (staje razem z animacją);
 *   chain — kręgosłup: positions/velocities wolno zaburzać (zachowania, testy).
 */
export function createRig(description, config = CREATURE_CONFIG) {
  const chain = createSpringChain({
    rest: description.spine,
    structuralStiffness: config.spine.structuralStiffness,
    anchorStiffness: config.spine.anchorStiffness,
    damping: config.spine.damping,
    maxSpeed: config.physics.maxSpeed,
  });
  const segments = chain.count - 1;

  // Prywatne przypięcia obok publicznych kresek: renderer dostaje dokładnie kształt, który
  // rysuje drawStrokes ({ points, lineWidth }), bez danych fizyki.
  const pinned = description.strokes.map(({ pins }) => pins);
  const strokes = description.strokes.map(({ id, lineWidth, points }) => ({
    id,
    lineWidth,
    points: Float64Array.from(points),
  }));

  let accumulator = 0;
  let time = 0;

  // Fala spoczynkowa: cel wychylenia węzła w poprzek osi; siła to sprężyna kotwiczna przesunięta
  // o ten cel (ta sama sztywność — fizyka zostaje spójna, a amplituda odpowiada ~swayFraction osi).
  const swayAmplitude = config.idle.swayFraction * description.axis.length;
  const { normX, normY } = description.axis;

  /** Dolicza siłę falowania do prędkości węzłów — wołane przed każdym krokiem fizyki. */
  function applySway(dt) {
    if (swayAmplitude === 0) return;
    const { frequencyHz, secondFrequencyRatio, secondAmplitude, wavePhase, headCalm } = config.idle;
    const base = 2 * Math.PI * frequencyHz * time;
    const second = base * secondFrequencyRatio;
    const gain = (config.spine.anchorStiffness * dt) / (1 + secondAmplitude);
    const v = chain.velocities;
    for (let i = 0; i < chain.count; i += 1) {
      const wave =
        Math.sin(base + wavePhase * i) + secondAmplitude * Math.sin(second + wavePhase * secondFrequencyRatio * i);
      // Głowa spokojniejsza od ogona: wychylenie rośnie wzdłuż ciała.
      const target = swayAmplitude * (headCalm + ((1 - headCalm) * i) / segments) * wave;
      v[2 * i] += normX * target * gain;
      v[2 * i + 1] += normY * target * gain;
    }
  }

  /**
   * Przesuwa fizykę o miniony czas: stały krok, reszta czeka w akumulatorze.
   * @param {number} elapsedMs czas od poprzedniej klatki; skok ponad limit jest przycinany,
   *   żeby powrót z nieaktywnej karty nie nadrabiał minut jednym razem (§4.4)
   */
  function update(elapsedMs) {
    const { stepMs, maxFrameDeltaMs } = config.physics;
    accumulator += Math.min(Math.max(elapsedMs, 0), maxFrameDeltaMs);
    const dt = stepMs / 1000;
    while (accumulator >= stepMs) {
      applySway(dt);
      chain.step(dt);
      time += dt;
      accumulator -= stepMs;
    }
  }

  // Wynik placePoint — dwie zmienne zamiast obiektu, żeby klatka niczego nie tworzyła (§4.4).
  let placedX = 0;
  let placedY = 0;

  /** Punkt (s, d) na bieżącym (zgiętym) łańcuchu — wynik w placedX/placedY. */
  function placePoint(s, d) {
    const p = chain.positions;
    // Położenie wzdłuż osi → odcinek łańcucha i ułamek na nim (s=1 trafia w koniec ostatniego).
    const t = s * segments;
    let j = Math.floor(t);
    if (j > segments - 1) j = segments - 1;
    const f = t - j;
    const ax = p[2 * j];
    const ay = p[2 * j + 1];
    let dx = p[2 * j + 2] - ax;
    let dy = p[2 * j + 3] - ay;
    const length = Math.hypot(dx, dy);
    if (length > 1e-9) {
      dx /= length;
      dy /= length;
    } else {
      // Odcinek chwilowo zerowy (skrajne zaburzenie): kierunek z osi spoczynkowej.
      dx = description.axis.dirX;
      dy = description.axis.dirY;
    }
    // punkt = miejsce na odcinku + odsunięcie w poprzek odcinka
    placedX = ax + dx * f * length - dy * d;
    placedY = ay + dy * f * length + dx * d;
  }

  /** Przelicza zdeformowane punkty kresek z bieżącego kształtu kręgosłupa (raz na klatkę). */
  function pose() {
    for (let s = 0; s < strokes.length; s += 1) {
      const pins = pinned[s];
      const out = strokes[s].points;
      for (let i = 0; i < pins.length; i += 2) {
        placePoint(pins[i], pins[i + 1]);
        out[i] = placedX;
        out[i + 1] = placedY;
      }
    }
  }

  /**
   * Punkt (s, d) na bieżącym łańcuchu (np. środek oka) pisany do target — bez alokacji.
   * @param {number} s położenie wzdłuż osi 0…1
   * @param {number} d odsunięcie w poprzek
   * @param {{ x: number, y: number }} target
   */
  function locate(s, d, target) {
    placePoint(s, d);
    target.x = placedX;
    target.y = placedY;
  }

  pose(); // kreski gotowe od pierwszej klatki — w spoczynku są dokładnie rysunkiem

  return { update, pose, locate, time: () => time, strokes, chain };
}
