// Szkielet stworka (E4-03, D-13): kręgosłup jako łańcuch sprężyn na węzłach osi z parsera
// i przypięte do niego punkty rysunku. Rig prowadzi fizykę stałym krokiem z akumulatorem
// i limitem skoku czasu (§4.4), po każdym kroku nakłada twarde limity geometrii
// (constraints.js, E5-04), a `pose()` przelicza zdeformowane kreski skórą (skin.js, E6-06):
// z węzłów łańcucha i grubości ciała ze squash & stretch (E5-05) i oddychania (E5-06) —
// na prostym, spoczynkowym kręgosłupie krzywa skóry jest dokładnie prostą, a w chwili ożywienia
// grubość to 1, więc pierwsza poza odtwarza rysunek co do punktu. Tą samą skórą lustro u gościa
// rysuje pozę z silnika hosta (D-02).
// Ruch spoczynkowy to boczna fala wędrująca od głowy do ogona (animation/sway.js) i oddychanie
// (animation/breathing.js), w tempie życia dopasowanym do wielkości rysunku (E5-03). Szturchnięcie
// (E6-00) to impuls w punkcie sceny, a w trybie przesuwającym (D-20) także ślizg ruchomej kotwicy:
// przesuniętej pozy spoczynkowej, do której sprężyny ciągną ciało.
// Zachowania (K-4, E6-01) sterują ciałem przez pokrętła rig-a — siłę falowania i oddechu oraz własny
// mnożnik grubości — i przez krok zachowań wołany przed każdym krokiem fizyki; bez nich rig faluje
// i oddycha pełną siłą, jak spoczywający stworek. Cała grubość ciała ma jedne widełki, a gdy tryb
// pogrubia ciało, limit zgięcia i zapas od brzegu liczą się dla grubszego (E6-04). Bez DOM (D-16),
// bez alokacji w klatce:
// zdeformowane kreski są pisane w miejsce prealokowanych tablic (§4.4).

import { createSkin } from './skin.js';
import { createBreathing } from './animation/breathing.js';
import { createSquashStretch } from './animation/squash-stretch.js';
import { createSway } from './animation/sway.js';
import { lifeTempo } from './animation/tempo.js';
import { chooseEyes } from './animation/blinking.js';
import { CREATURE_CONFIG } from './creature-config.js';
import { createAnchor } from './physics/anchor.js';
import { createChainConstraints } from './physics/constraints.js';
import { createPoke } from './physics/poke.js';
import { createSpringChain } from './physics/springs.js';

/**
 * @param {import('./creature-parser.js').CreatureDescription} description opis postaci z parsera
 * @param {typeof CREATURE_CONFIG} [config]
 * @returns {{
 *   update: (elapsedMs: number, onStep?: (dt: number) => void) => number,
 *   pose: () => void,
 *   locate: (s: number, d: number, target: { x: number, y: number }) => void,
 *   poke: (x: number, y: number, slop: number, mode?: string) => boolean,
 *   setBounds: (minX: number, minY: number, maxX: number, maxY: number) => boolean,
 *   time: () => number,
 *   strokes: Array<{ id: number, lineWidth: number, points: Float64Array }>,
 *   nodes: Float64Array,
 *   widths: Float64Array,
 *   chain: ReturnType<typeof createSpringChain>,
 *   controls: { sway: number, breath: number, girth: Float64Array },
 *   anchor: { kick: (vx: number, vy: number) => boolean, offsetX: () => number, offsetY: () => number,
 *     velocityX: () => number, velocityY: () => number, moving: () => boolean,
 *     limits: { lowX: number, highX: number, lowY: number, highY: number } },
 * }} strokes — zdeformowane kreski w kolejności rysowania (points aktualizuje pose());
 *   nodes, widths — węzły i grubość ciała, z których pose() policzył kreski (tylko do odczytu): poza
 *   dla lustra u gościa (E6-06, pose.js), który z tych samych dwóch tablic odtwarza te same kreski;
 *   locate — punkt (s, d) na bieżącym łańcuchu (np. środek oka) i lokalny kierunek kręgosłupa,
 *   pisane do target bez alokacji;
 *   poke — szturchnięcie w punkcie (jednostki rysunku) z zapasem slop wokół sylwetki w rysowanej
 *   pozie (physics/poke.js, E6-00): true — trafione, impuls w prędkościach łańcucha; tryb 'push'
 *   dodaje ślizg całego stworka w stronę odepchnięcia (physics/anchor.js, D-20), każdy inny
 *   to sam odskok i powrót w miejsce, w którym stworek stoi;
 *   setBounds — widoczna scena w jednostkach rysunku, w której sunie stworek (anchor.js);
 *   time — czas symulacji w sekundach (staje razem z animacją);
 *   chain — kręgosłup: positions/velocities wolno zaburzać (zachowania przez widok łańcucha
 *   z menedżera, testy); restPose pisze tylko kotwica;
 *   controls — pokrętła dla zachowań (K-4), czytane w każdym kroku fizyki: sway i breath — siła
 *   falowania i oddechu 0…1 (domyślnie 1), girth — mnożnik grubości ciała w każdym węźle
 *   (domyślnie 1, w widełkach squash & stretch); wartości spoza zakresu rig przycina, a NaN
 *   zastępuje domyślnymi; całą grubość (squash & stretch × oddech × girth) trzyma w tych samych
 *   widełkach, a dla girth ponad 1 zaostrza limit zgięcia i poszerza ramkę tuszu kotwicy;
 *   anchor — miejsce stworka na scenie dla zachowań (physics/anchor.js, D-20), obiekt zamrożony:
 *   ślizg (kick, prędkość w jednostkach rysunku/s z limitem), bieżące przesunięcie i prędkość,
 *   zakres przesunięcia w widocznej scenie (limits, tylko do odczytu).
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
  const maxBendAngle = (config.physics.maxBendDegrees * Math.PI) / 180;
  // Twarde limity geometrii po każdym kroku całkowania (E5-04): pasmo długości segmentów,
  // stożek zgięcia, prędkości bez odbicia od ogranicznika, bezpiecznik NaN.
  const constraints = createChainConstraints(chain, {
    stretchTolerance: config.physics.stretchTolerance,
    maxBend: Math.min(maxBendAngle, bendForGirth),
    iterations: config.physics.constraintIterations,
    masses: description.spineMasses,
  });
  // Ruchoma kotwica (E6-00, D-20): przesunięcie pozy spoczynkowej. Szturchnięty w trybie
  // przesuwającym stworek sunie po scenie i staje w nowym miejscu w kształcie rysunku; prędkości
  // i zapas od brzegu względne do osi — jak limit prędkości wyżej.
  const anchor = createAnchor(chain, description.bounds, {
    friction: config.anchor.friction,
    restitution: config.anchor.restitution,
    maxSpeed: config.anchor.maxSpeedAxes * description.axis.length,
    stopSpeed: config.anchor.stopSpeedAxes * description.axis.length,
    margin: config.anchor.edgeMarginAxes * description.axis.length,
  });
  const glideSpeed = config.poke.glideSpeedAxes * description.axis.length;
  // Skóra (skin.js): rysunek przypięty do kręgosłupa i jego deformacja. Rig pisze jej węzły (poza
  // z fizyki — settlePose niżej) i grubość ciała w węzłach — kanał, przez który mnoży odsunięcie
  // punktów w poprzek osi; fizyki to nie dotyka. Na grubość składają się squash & stretch (E5-05:
  // odpowiedź na rozciąganie i ściskanie kręgosłupa), oddychanie (E5-06) i mnożnik zachowania (K-4),
  // przeliczane po każdym kroku symulacji.
  const skin = createSkin(description);
  const squashStretch = createSquashStretch(chain, config.squashStretch);
  const widthScales = skin.widths;

  let accumulator = 0;
  let time = 0;

  // Wygładzenie między krokiem fizyki a klatką (testy etapu 5): krok ma stałą długość, więc klatki
  // dostają na przemian różną liczbę kroków (przy 60 Hz dwa albo trzy, przy 144 Hz zero albo jeden)
  // i ruch rysowany wprost ze stanu fizyki drobno szarpie. Poza liczy się więc z węzłów cofniętych
  // o tę część ostatniego kroku, której czas klatki jeszcze nie dogonił — przesuwa się równo z czasem,
  // a opóźnienie nie przekracza jednego kroku. Zapis wprost do chain.positions widać w pozie od razu.
  // Węzły pozy to węzły skóry: z nich skóra liczy kreski i punkty (pose, locate).
  const stepStart = new Float64Array(chain.count * 2);
  const stepDelta = new Float64Array(chain.count * 2);
  const posed = skin.nodes;

  /** Węzły, z których liczy się poza: bieżący stan fizyki bez niedogonionej części ostatniego kroku. */
  function settlePose() {
    const lag = 1 - accumulator / config.physics.stepMs;
    const p = chain.positions;
    for (let i = 0; i < posed.length; i += 1) posed[i] = p[i] - stepDelta[i] * lag;
  }

  // Tempo życia (E5-03): mały stworek trzepocze i oddycha szybciej, duży kołysze się i oddycha wolniej
  // (animation/tempo.js — tym samym wzorem odkrywca liczy rytm kroków).
  const tempo = lifeTempo(description.axis.length, config.idle);
  const sway = createSway(chain, { masses: description.spineMasses, axis: description.axis, tempo }, config);
  const breathing = createBreathing({ masses: description.spineMasses, tempo }, config.breathing);
  // Pokrętła ciała dla zachowań (K-4): domyślnie pełne falowanie i oddech oraz grubość z rysunku —
  // sam rig żyje jak spoczywający stworek. Zachowanie pisze je w swoim kroku, rig czyta w każdym
  // kroku fizyki i pilnuje zakresów: błąd zachowania nie zatruje pozy ani nie nadmucha ciała.
  const controls = { sway: 1, breath: 1, girth: new Float64Array(chain.count).fill(1) };
  const { minScale, maxScale } = config.squashStretch;

  // Wspólny limit grubości (E6-04). Widełki squash & stretch obowiązują całą grubość ciała — squash ×
  // oddech × mnożnik trybu — a nie tylko każdy czynnik z osobna: iloczyn sięgał 2,2 rysunku. Limit
  // zgięcia i zapas od brzegu dobrano dla ciała z rysunku (testy etapu 5, E6-00), więc gdy tryb
  // pogrubia ciało, rig liczy je dla grubszego: zgięcie maleje odwrotnie do mnożnika (tusz na brzegu
  // rozciąga się przy zgięciu proporcjonalnie do odsunięcia od osi), a ramka tuszu kotwicy rośnie
  // o tusz odsunięty dalej w poprzek osi, w każdą stronę osobno. Liczy się największy mnożnik wzdłuż
  // ciała i tylko ponad 1 — chudszy tryb zostawia limity rysunku. Pomiar E6-04 przy mnożniku 1,45:
  // rozciąg tuszu w serii kopnięć ×7,9 → ×4,7, tusz za sceną w serii stuknięć w ścianę 34% → 0% osi.
  // Zasięg tuszu w poprzek osi, rzutowany na osie sceny: o tyle na jednostkę mnożnika ponad 1
  // przesuwa się najdalszy tusz po każdej stronie.
  let reachLowX = 0;
  let reachHighX = 0;
  let reachLowY = 0;
  let reachHighY = 0;
  for (const { pins } of description.strokes) {
    for (let i = 1; i < pins.length; i += 2) {
      const shiftX = pins[i] * description.axis.normX;
      const shiftY = pins[i] * description.axis.normY;
      if (-shiftX > reachLowX) reachLowX = -shiftX;
      if (shiftX > reachHighX) reachHighX = shiftX;
      if (-shiftY > reachLowY) reachLowY = -shiftY;
      if (shiftY > reachHighY) reachHighY = shiftY;
    }
  }
  let fittedGirth = 1; // mnożnik trybu, dla którego liczone są bieżące limity

  /** Limit zgięcia i ramka tuszu kotwicy dla największego mnożnika grubości trybu, gdy się zmienił. */
  function fitGirth() {
    let widest = 1;
    for (let i = 0; i < chain.count; i += 1) {
      const scale = within(controls.girth[i], minScale, maxScale, 1);
      if (scale > widest) widest = scale;
    }
    if (widest === fittedGirth) return;
    fittedGirth = widest;
    constraints.setMaxBend(Math.min(maxBendAngle, bendForGirth / widest));
    const extra = widest - 1;
    const { bounds } = description;
    anchor.setFrame(
      bounds.minX - extra * reachLowX,
      bounds.minY - extra * reachLowY,
      bounds.maxX + extra * reachHighX,
      bounds.maxY + extra * reachHighY,
    );
  }

  /**
   * Przesuwa fizykę o miniony czas: stały krok, reszta czeka w akumulatorze.
   * @param {number} elapsedMs czas od poprzedniej klatki; skok ponad limit jest przycinany,
   *   żeby powrót z nieaktywnej karty nie nadrabiał minut jednym razem (§4.4); wartość ujemna
   *   albo NaN to zero — NaN w akumulatorze zatrzymałby fizykę na zawsze
   * @param {(dt: number) => void} [onStep] krok zachowań (K-4), wołany przed każdym krokiem fizyki
   *   z jego długością w sekundach: siły i pokrętła ustawione w nim działają już w tym kroku
   * @returns {number} liczba węzłów, które w tej klatce naprawił bezpiecznik wartości
   *   nieskończonych (zwykle zero) — wołający wpisuje to do dziennika
   */
  function update(elapsedMs, onStep) {
    const { stepMs, maxFrameDeltaMs } = config.physics;
    accumulator += elapsedMs > 0 ? Math.min(elapsedMs, maxFrameDeltaMs) : 0;
    const dt = stepMs / 1000;
    let repaired = 0;
    while (accumulator >= stepMs) {
      stepStart.set(chain.positions);
      if (onStep) onStep(dt);
      // Limity dla grubości, którą tryb właśnie ustawił — działają już w tym kroku.
      fitGirth();
      // Kotwica przed krokiem: sprężyny ciągną ciało już do miejsca, do którego właśnie sunie.
      anchor.step(dt);
      sway.apply(dt, time, within(controls.sway, 0, 1, 1));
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
      // Grubość ciała: squash & stretch × oddech (jego część ponad rysunek razy pokrętło) × mnożnik
      // zachowania, razem w widełkach squash & stretch (wspólny limit, E6-04). Przy pokrętłach
      // domyślnych to squash & stretch × oddech — mnożenie przez 1 niczego nie zmienia, a widełki
      // tną najwyżej skrajne przestrzelenie squash & stretch na szczycie wdechu.
      const breath = within(controls.breath, 0, 1, 1);
      for (let i = 0; i < chain.count; i += 1) {
        const scale =
          squashStretch.scales[i] *
          (1 + (breathing.scales[i] - 1) * breath) *
          within(controls.girth[i], minScale, maxScale, 1);
        widthScales[i] = within(scale, minScale, maxScale, 1);
      }
      time += dt;
      accumulator -= stepMs;
    }
    return repaired;
  }

  /** Przelicza zdeformowane punkty kresek z bieżącego kształtu kręgosłupa (raz na klatkę). */
  function pose() {
    settlePose();
    skin.pose();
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
    skin.locate(s, d, target);
  }

  // Szturchnięcie (E6-00): sylwetkę do trafienia rozkłada ta sama funkcja co tusz (locate —
  // bieżąca rysowana poza i grubość ciała), więc stuknięcie w widoczny rysunek trafia także
  // w zgiętym, ruszającym się ciele; zasięg impulsu wzdłuż ciała rośnie z obwodem — jak limit
  // zgięcia wyżej. Dorysowane oczy (rysunek bez oczu) należą do sylwetki jak tusz: u chudego
  // stworka leżą poza nim, a to najbardziej oczywisty cel dla palca. Wpisane jako punkty brzegu
  // koła, gęściej niż pasma sylwetki, z zerową grubością kreski — grubość wydłużałaby sylwetkę
  // za głową i ogonem.
  const targets = [...description.strokes];
  for (const eye of chooseEyes(description, config)) {
    if (eye.strokeIndex >= 0) continue;
    const pins = [];
    for (let k = -4; k <= 4; k += 1) {
      const s = eye.s + (k / 4) * (eye.radius / description.axis.length);
      const half = eye.radius * Math.sqrt(1 - (k / 4) ** 2);
      if (s >= 0 && s <= 1) pins.push(s, eye.d - half, s, eye.d + half);
    }
    targets.push({ pins, lineWidth: 0 });
  }
  const poker = createPoke(
    chain,
    {
      strokes: targets,
      masses: description.spineMasses,
      axisLength: description.axis.length,
      girth,
      place: locate,
    },
    config.poke,
  );

  /** Szturchnięcie; w trybie 'push' cały stworek dostaje też ślizg w stronę odepchnięcia (D-20). */
  function poke(x, y, slop, mode) {
    if (!poker.poke(x, y, slop)) return false;
    if (mode === 'push') anchor.kick(poker.push[0] * glideSpeed, poker.push[1] * glideSpeed);
    return true;
  }

  pose(); // kreski gotowe od pierwszej klatki — w spoczynku są dokładnie rysunkiem

  // Miejsce stworka na scenie dla zachowań (K-4): ślizg kotwicy i jego odczyt — bez kroku i granic,
  // którymi rządzi rig i silnik. Zamrożone: tryb nie podmieni sobie metody.
  const place = Object.freeze({
    kick: anchor.kick,
    offsetX: anchor.offsetX,
    offsetY: anchor.offsetY,
    velocityX: anchor.velocityX,
    velocityY: anchor.velocityY,
    moving: anchor.moving,
    limits: anchor.limits,
  });

  return {
    update,
    pose,
    locate,
    poke,
    setBounds: anchor.setBounds,
    time: () => time,
    strokes: skin.strokes,
    nodes: skin.nodes,
    widths: skin.widths,
    chain,
    controls,
    anchor: place,
  };
}

/**
 * Wartość w widełkach [low, high]; NaN (błąd w pokrętle) daje wartość domyślną.
 * @param {number} value @param {number} low @param {number} high @param {number} fallback
 */
function within(value, low, high, fallback) {
  if (value >= low) return value <= high ? value : high;
  return value < low ? low : fallback;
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
