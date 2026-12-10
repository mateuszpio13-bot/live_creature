// Szkielet stworka (E4-03, D-13): kręgosłup jako łańcuch sprężyn na węzłach osi z parsera
// i przypięte do niego punkty rysunku. Rig prowadzi fizykę stałym krokiem z akumulatorem
// i limitem skoku czasu (§4.4), po każdym kroku nakłada twarde limity geometrii
// (constraints.js, E5-04), a `pose()` przelicza zdeformowane kreski z przypięć (s, d):
// punkt leży na gładkiej krzywej Hermite'a (Catmulla-Roma) przez węzły łańcucha, odsunięty
// w poprzek o d wzdłuż ciągłej normalnej (E5-02), razy grubość ciała ze squash & stretch
// (E5-05) i oddychania (E5-06) — na prostym, spoczynkowym kręgosłupie krzywa jest dokładnie
// prostą, a w chwili ożywienia grubość to 1, więc pierwsza poza odtwarza rysunek co do punktu.
// Ruch spoczynkowy (E4-05) to boczna fala
// wędrująca od głowy do ogona, o częstotliwości i fali dopasowanych do wielkości i wydłużoności
// rysunku oraz sile dzielonej przez masy węzłów (E5-03): siła kotwiczna przesuniętego celu, liczona w każdym kroku fizyki
// z czasu symulacji — więc jest niezależna od klatek i deterministyczna; dwie niewspółmierne
// częstotliwości nie powtarzają się jak metronom. Bez DOM (D-16), bez alokacji w klatce:
// zdeformowane kreski są pisane w miejsce prealokowanych tablic (§4.4).

import { createBreathing } from './animation/breathing.js';
import { createSquashStretch } from './animation/squash-stretch.js';
import { CREATURE_CONFIG } from './creature-config.js';
import { createChainConstraints } from './physics/constraints.js';
import { createSpringChain } from './physics/springs.js';

/**
 * @param {import('./creature-parser.js').CreatureDescription} description opis postaci z parsera
 * @param {typeof CREATURE_CONFIG} [config]
 * @returns {{
 *   update: (elapsedMs: number) => number,
 *   pose: () => void,
 *   locate: (s: number, d: number, target: { x: number, y: number }) => void,
 *   time: () => number,
 *   strokes: Array<{ id: number, lineWidth: number, points: Float64Array }>,
 *   chain: ReturnType<typeof createSpringChain>,
 * }} strokes — zdeformowane kreski w kolejności rysowania (points aktualizuje pose());
 *   locate — punkt (s, d) na bieżącym łańcuchu (np. środek oka) i lokalny kierunek kręgosłupa,
 *   pisane do target bez alokacji;
 *   time — czas symulacji w sekundach (staje razem z animacją);
 *   chain — kręgosłup: positions/velocities wolno zaburzać (zachowania, testy).
 */
export function createRig(description, config = CREATURE_CONFIG) {
  const chain = createSpringChain({
    rest: description.spine,
    structuralStiffness: config.spine.structuralStiffness,
    anchorStiffness: config.spine.anchorStiffness,
    damping: config.spine.damping,
    // Limit prędkości względny do osi (E5-04): mały i duży stworek dostają ten sam limit w swojej skali.
    maxSpeed: config.physics.maxSpeedAxes * description.axis.length,
    masses: description.spineMasses,
  });
  // Limit zgięcia zależny od obwodu (testy etapu 5): tusz odsunięty od kręgosłupa o d rozciąga się
  // przy zgięciu θ na węzeł około 1 + 2·θ·d / (długość segmentu) razy — ten sam kąt, który wąż znosi
  // bez śladu, u grubego stworka rozrywa obrys (pomiar: do ×15 przy serii kopnięć). Gruby stworek
  // zgina się więc mniej, chudy zostaje giętki; obwód to typowy zasięg tuszu w poprzek osi.
  const girth = inkGirth(description.strokes, config.physics.girthPercentile) / description.axis.length;
  const bendForGirth = (config.physics.maxInkFanning - 1) / (2 * (chain.count - 1) * Math.max(girth, 1e-9));
  // Twarde limity geometrii po każdym kroku całkowania (E5-04): pasmo długości segmentów,
  // stożek zgięcia, prędkości bez odbicia od ogranicznika, bezpiecznik NaN.
  const constraints = createChainConstraints(chain, {
    stretchTolerance: config.physics.stretchTolerance,
    maxBend: Math.min((config.physics.maxBendDegrees * Math.PI) / 180, bendForGirth),
    iterations: config.physics.constraintIterations,
    masses: description.spineMasses,
  });
  // Grubość ciała w węzłach — kanał, przez który rig mnoży odsunięcie punktów w poprzek osi;
  // fizyki to nie dotyka. Składają się na nią squash & stretch (E5-05: odpowiedź na rozciąganie
  // i ściskanie kręgosłupa) oraz oddychanie (E5-06), przeliczane po każdym kroku symulacji.
  const squashStretch = createSquashStretch(chain, config.squashStretch);
  const widthScales = new Float64Array(chain.count).fill(1);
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

  // Wygładzenie między krokiem fizyki a klatką (testy etapu 5): krok ma stałą długość, więc klatki
  // dostają na przemian różną liczbę kroków (przy 60 Hz dwa albo trzy, przy 144 Hz zero albo jeden)
  // i ruch rysowany wprost ze stanu fizyki drobno szarpie. Poza liczy się więc z węzłów cofniętych
  // o tę część ostatniego kroku, której czas klatki jeszcze nie dogonił — przesuwa się równo z czasem,
  // a opóźnienie nie przekracza jednego kroku. Zapis wprost do chain.positions widać w pozie od razu.
  const stepStart = new Float64Array(chain.count * 2);
  const stepDelta = new Float64Array(chain.count * 2);
  const posed = Float64Array.from(chain.positions);

  /** Węzły, z których liczy się poza: bieżący stan fizyki bez niedogonionej części ostatniego kroku. */
  function settlePose() {
    const lag = 1 - accumulator / config.physics.stepMs;
    const p = chain.positions;
    for (let i = 0; i < posed.length; i += 1) posed[i] = p[i] - stepDelta[i] * lag;
  }

  // Fala spoczynkowa: cel wychylenia węzła w poprzek osi; siła to sprężyna kotwiczna przesunięta
  // o ten cel (ta sama sztywność — fizyka zostaje spójna, a amplituda odpowiada ~swayFraction osi).
  const swayAmplitude = config.idle.swayFraction * description.axis.length;
  const { normX, normY } = description.axis;
  // Dynamika spoczynku dopasowana do rysunku (E5-03): mały stworek trzepocze szybciej, duży kołysze
  // się wolniej (√ stosunku osi odniesienia do osi), a wydłużony faluje wyraźniejszą falą wędrującą
  // niż okrągły (wydłużoność może być nieskończona — widełki ją ucinają). Wartości w §4.5.
  const { referenceAxisLength, frequencyScaleMin, frequencyScaleMax } = config.idle;
  const { referenceElongation, waveScaleMin, waveScaleMax } = config.idle;
  const frequencyScale = Math.min(
    frequencyScaleMax,
    Math.max(frequencyScaleMin, Math.sqrt(referenceAxisLength / description.axis.length)),
  );
  const waveScale = Math.min(waveScaleMax, Math.max(waveScaleMin, description.axis.elongation / referenceElongation));
  // Oddychanie w tym samym tempie życia co falowanie: mały stworek oddycha szybciej (E5-06).
  const breathing = createBreathing({ masses: description.spineMasses, tempo: frequencyScale }, config.breathing);
  // Siła falowania to przesunięta kotwica, więc jak każda siła dzieli przez masę węzła (E5-03):
  // ciężki tułów odpowiada na nią słabiej niż lekki ogon. Współczynniki raz — zero alokacji w kroku.
  const swayGain = new Float64Array(chain.count);
  for (let i = 0; i < chain.count; i += 1) {
    swayGain[i] = config.spine.anchorStiffness / (1 + config.idle.secondAmplitude) / description.spineMasses[i];
  }

  /** Dolicza siłę falowania do prędkości węzłów — wołane przed każdym krokiem fizyki. */
  function applySway(dt) {
    if (swayAmplitude === 0) return;
    const { frequencyHz, secondFrequencyRatio, secondAmplitude, wavePhase, headCalm } = config.idle;
    const base = 2 * Math.PI * frequencyHz * frequencyScale * time;
    const second = base * secondFrequencyRatio;
    const phase = wavePhase * waveScale;
    const v = chain.velocities;
    for (let i = 0; i < chain.count; i += 1) {
      const wave =
        Math.sin(base + phase * i) + secondAmplitude * Math.sin(second + phase * secondFrequencyRatio * i);
      // Głowa spokojniejsza od ogona: wychylenie rośnie wzdłuż ciała.
      const target = swayAmplitude * (headCalm + ((1 - headCalm) * i) / segments) * wave;
      v[2 * i] += normX * target * swayGain[i] * dt;
      v[2 * i + 1] += normY * target * swayGain[i] * dt;
    }
  }

  /**
   * Przesuwa fizykę o miniony czas: stały krok, reszta czeka w akumulatorze.
   * @param {number} elapsedMs czas od poprzedniej klatki; skok ponad limit jest przycinany,
   *   żeby powrót z nieaktywnej karty nie nadrabiał minut jednym razem (§4.4)
   * @returns {number} liczba węzłów, które w tej klatce naprawił bezpiecznik wartości
   *   nieskończonych (zwykle zero) — wołający wpisuje to do dziennika
   */
  function update(elapsedMs) {
    const { stepMs, maxFrameDeltaMs } = config.physics;
    accumulator += Math.min(Math.max(elapsedMs, 0), maxFrameDeltaMs);
    const dt = stepMs / 1000;
    let repaired = 0;
    while (accumulator >= stepMs) {
      stepStart.set(chain.positions);
      applySway(dt);
      chain.step(dt);
      repaired += constraints.apply();
      // Przesunięcie węzłów w tym kroku — do wygładzenia pozy; wartość nieskończona (stan zatruty
      // przed bezpiecznikiem ograniczeń) nie wchodzi do pozy.
      for (let i = 0; i < stepDelta.length; i += 1) {
        const moved = chain.positions[i] - stepStart[i];
        stepDelta[i] = Number.isFinite(moved) ? moved : 0;
      }
      squashStretch.update(dt);
      breathing.update(dt);
      for (let i = 0; i < chain.count; i += 1) widthScales[i] = squashStretch.scales[i] * breathing.scales[i];
      time += dt;
      accumulator -= stepMs;
    }
    return repaired;
  }

  // Wynik placePoint — zmienne zamiast obiektu, żeby klatka niczego nie tworzyła (§4.4):
  // położenie punktu i jednostkowa styczna kręgosłupa w tym miejscu (kierunek głowa→ogon).
  let placedX = 0;
  let placedY = 0;
  let placedDirX = 0;
  let placedDirY = 0;

  // Styczna węzła do ramki Hermite'a: połówkowa różnica sąsiadów (Catmull–Rom), na końcach
  // jednostronna. Wynik w tangentX/tangentY — bez alokacji w klatce (§4.4).
  let tangentX = 0;
  let tangentY = 0;
  function nodeTangent(i) {
    const p = posed;
    const prev = i > 0 ? i - 1 : i;
    const next = i < segments ? i + 1 : i;
    const scale = next - prev === 2 ? 0.5 : 1;
    tangentX = (p[2 * next] - p[2 * prev]) * scale;
    tangentY = (p[2 * next + 1] - p[2 * prev + 1]) * scale;
  }

  /**
   * Punkt (s, d) na bieżącym (zgiętym) łańcuchu — wynik w placedX/placedY. Pozycja i styczna
   * pochodzą z krzywej Hermite'a przez węzły (E5-02): ramka jest ciągła wzdłuż całego ciała,
   * więc punkt odsunięty o d nie skacze na granicach segmentów — stara ramka odcinkowa skakała
   * tam o 2·|d|·sin(Δθ/2) i fałdowała tusz po wewnętrznej stronie łuku (pomiar E5-01).
   * Na prostym kręgosłupie krzywa redukuje się do prostej (liniowa precyzja Catmulla-Roma).
   */
  function placePoint(s, d) {
    const p = posed;
    // Położenie wzdłuż osi → odcinek łańcucha i ułamek na nim (s=1 trafia w koniec ostatniego).
    const t = s * segments;
    let j = Math.floor(t);
    if (j > segments - 1) j = segments - 1;
    const f = t - j;
    const ax = p[2 * j];
    const ay = p[2 * j + 1];
    const bx = p[2 * j + 2];
    const by = p[2 * j + 3];
    nodeTangent(j);
    const m0x = tangentX;
    const m0y = tangentY;
    nodeTangent(j + 1);
    const m1x = tangentX;
    const m1y = tangentY;
    // Baza Hermite'a: pozycja na krzywej…
    const f2 = f * f;
    const f3 = f2 * f;
    const h00 = 2 * f3 - 3 * f2 + 1;
    const h10 = f3 - 2 * f2 + f;
    const h01 = -2 * f3 + 3 * f2;
    const h11 = f3 - f2;
    const cx = h00 * ax + h10 * m0x + h01 * bx + h11 * m1x;
    const cy = h00 * ay + h10 * m0y + h01 * by + h11 * m1y;
    // …i styczna z pochodnej — z niej ciągła normalna dla odsunięcia w poprzek.
    const d00 = 6 * f2 - 6 * f;
    const d10 = 3 * f2 - 4 * f + 1;
    const d11 = 3 * f2 - 2 * f;
    let tx = d00 * (ax - bx) + d10 * m0x + d11 * m1x;
    let ty = d00 * (ay - by) + d10 * m0y + d11 * m1y;
    const length = Math.hypot(tx, ty);
    if (length > 1e-9) {
      tx /= length;
      ty /= length;
    } else {
      // Styczna chwilowo zerowa (skrajne zaburzenie): kierunek z osi spoczynkowej.
      tx = description.axis.dirX;
      ty = description.axis.dirY;
    }
    // Odsunięcie w poprzek osi razy grubość ciała w tym miejscu (squash & stretch i oddychanie),
    // liniowo między węzłami; w chwili ożywienia skala to dokładnie 1, więc pierwsza poza
    // odtwarza rysunek co do punktu.
    const across = d * (widthScales[j] + (widthScales[j + 1] - widthScales[j]) * f);
    placedX = cx - ty * across;
    placedY = cy + tx * across;
    placedDirX = tx;
    placedDirY = ty;
  }

  /** Przelicza zdeformowane punkty kresek z bieżącego kształtu kręgosłupa (raz na klatkę). */
  function pose() {
    settlePose();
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
   * Punkt (s, d) na bieżącym łańcuchu (np. środek oka) pisany do target — bez alokacji. Razem
   * z położeniem zapisuje jednostkową styczną kręgosłupa w tym miejscu (dirX, dirY — kierunek
   * głowa→ogon): po niej widać, jak ta część ciała jest teraz obrócona (E5-07: powieki obracają
   * się razem z głową).
   * @param {number} s położenie wzdłuż osi 0…1
   * @param {number} d odsunięcie w poprzek
   * @param {{ x: number, y: number, dirX?: number, dirY?: number }} target
   */
  function locate(s, d, target) {
    settlePose();
    placePoint(s, d);
    target.x = placedX;
    target.y = placedY;
    target.dirX = placedDirX;
    target.dirY = placedDirY;
  }

  pose(); // kreski gotowe od pierwszej klatki — w spoczynku są dokładnie rysunkiem

  return { update, pose, locate, time: () => time, strokes, chain };
}

/**
 * Obwód stworka: typowy zasięg tuszu w poprzek osi — wskazany percentyl odległości punktów od
 * kręgosłupa. Percentyl zamiast maksimum, żeby pojedyncza plamka daleko od ciała nie usztywniała
 * całego stworka.
 * @param {Array<{ pins: ReadonlyArray<number> }>} strokes kreski z przypięciami [s0, d0, …]
 * @param {number} percentile ułamek 0…1
 * @returns {number} odległość od osi w jednostkach rysunku
 */
function inkGirth(strokes, percentile) {
  let total = 0;
  for (const { pins } of strokes) total += pins.length / 2;
  const offsets = new Float64Array(total);
  let next = 0;
  for (const { pins } of strokes) {
    for (let i = 1; i < pins.length; i += 2) offsets[next++] = Math.abs(pins[i]);
  }
  offsets.sort();
  return offsets[Math.min(total - 1, Math.floor(percentile * total))];
}
