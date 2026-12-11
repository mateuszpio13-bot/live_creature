// Oczy stworka (E4-05): oczy wybrane z rysunku przez parser (E5-07: wybór poprzedza tam ustalenie
// głowy) albo dorysowane własne, i mruganie. Gdy rysunek oczu nie ma — stworek dostaje dwa, w skali
// ciała, przy głowie.
// Oczy jadą za szkieletem (rig.locate), więc mrugają i falują razem z ciałem. Mruganie (E5-07):
//   - powieka opada szybciej, niż się podnosi, a czasem zaraz po mrugnięciu przychodzi drugie;
//   - odstęp mrugnięć jest losowy (równy wyglądałby mechanicznie); źródło losowości jest
//     wstrzykiwane, więc testy są deterministyczne;
//   - gwałtowne szarpnięcie głową wywołuje mrugnięcie odruchowe;
//   - powieki zamykają się prostopadle do linii łączącej parę oczu (pojedyncze oko — w pionie
//     rysunku) i obracają się razem z głową: kierunek jest zapamiętany względem kręgosłupa.
// Wzrok (E5-07): dokąd oczy patrzą, liczy gaze.js (wskazany punkt, ruch głowy, zerknięcia); tutaj
// spojrzenie zamienia się na przesunięcie — źrenicy w oku dorysowanym, a całej kreski w oku
// narysowanym (nieznacznie, żeby nie wyjechało z twarzy).
// Czas pochodzi z zegara symulacji rig-a: zatrzymany stworek nie mruga i nie wodzi wzrokiem.
// Układ oczu i ich ustawienie w pozie (createEyeLayout) są wspólne z lustrem u gościa (E6-06, D-02):
// tam powieki i wzrok przychodzą z pozy hosta, a mruganie i gaze.js zostają po stronie hosta.

import { CREATURE_CONFIG } from '../creature-config.js';
import { createGaze } from './gaze.js';

/** Gładkie przejście 0→1 z zerową prędkością na końcach — powieka nie szarpie. */
function ease(x) {
  return 0.5 - 0.5 * Math.cos(Math.PI * x);
}

/**
 * Oczy stworka w układzie osi (s, d, promień): wybrane z rysunku przez parser, a gdy rysunek oczu
 * nie ma — dwa dorysowane przy głowie (strokeIndex −1). Jedno źródło dla oczu i dla sylwetki
 * do trafienia (rig.js): u chudego stworka dorysowane oczy leżą poza tuszem.
 * @param {import('../creature-parser.js').CreatureDescription} description
 * @param {typeof CREATURE_CONFIG} [config]
 * @returns {ReadonlyArray<{ strokeIndex: number, s: number, d: number, radius: number }>}
 */
export function chooseEyes(description, config = CREATURE_CONFIG) {
  if (description.eyes.length > 0) return description.eyes;
  const { length } = description.axis;
  const radius = config.eyes.radiusFraction * length;
  const half = (config.eyes.spacingFraction * length) / 2;
  return [
    { strokeIndex: -1, s: config.eyes.placement, d: -half, radius },
    { strokeIndex: -1, s: config.eyes.placement, d: half, radius },
  ];
}

/**
 * Układ oczu (E6-06): oczy wybrane z rysunku albo dorysowane, zasięg ich spojrzenia i kierunek
 * zamykania powiek — oraz ustawienie ich w bieżącej pozie. Wspólny dla oczu żywego stworka
 * (createEyes liczy do niego mruganie i wzrok) i lustra u gościa (D-02: powieki i wzrok przychodzą
 * z pozy hosta), więc obie strony mają te same oczy i tak samo je rysują.
 * @param {import('../creature-parser.js').CreatureDescription} description
 * @param {typeof CREATURE_CONFIG} [config]
 * @returns {{
 *   eyes: Array<{ strokeIndex: number, s: number, d: number, radius: number, x: number, y: number,
 *     dirX: number, dirY: number, openness: number, lidX: number, lidY: number, lookX: number, lookY: number,
 *     travel: number, pupils: number[] }>,
 *   place: (locate: (s: number, d: number, target: { x: number, y: number, dirX?: number, dirY?: number }) => void,
 *     openness: number) => void,
 *   look: (x: number, y: number) => void,
 * }} eyes — stan dla renderera, nadpisywany w miejscu (§4.4; opis pól w createEyes); place — oczy
 *   w bieżącej pozie: środek każdego z locate (rig u hosta, skóra lustra u gościa), otwarcie powiek
 *   i ich kierunek obrócony razem z głową; look — spojrzenie, wektor w kole jednostkowym jak w gaze.js,
 *   zamienione na przesunięcie źrenicy albo kreski każdego oka
 */
export function createEyeLayout(description, config = CREATURE_CONFIG) {
  const { axis } = description;

  // Oczy z rysunku wybrał parser; pusta lista znaczy, że trzeba je dorysować.
  const eyes = chooseEyes(description, config).map(({ strokeIndex, s, d, radius, pupils = [], inner = 0, pupilRadius = 0 }) => ({
    strokeIndex,
    // Kreski źrenic narysowanego oka (parser): mrugają razem z nim, a patrzenie przesuwa tylko je.
    pupils,
    s,
    d,
    radius,
    x: 0,
    y: 0,
    dirX: axis.dirX,
    dirY: axis.dirY,
    openness: 1,
    lidX: 0,
    lidY: 1,
    lookX: 0,
    lookY: 0,
    // Największe przesunięcie w stronę spojrzenia. Oko dorysowane: źrenica dochodzi do wewnętrznego
    // brzegu obwódki. Oko narysowane ze źrenicą: źrenica prawie do wewnętrznej krawędzi oka.
    // Oko narysowane bez źrenicy: cała kreska o ułamek swojej grubości — niezależnie od wielkości
    // oka (promień z przekątnej ramki zawyżał to przesunięcie dla kółek; ustalenie audytu E5).
    travel:
      strokeIndex < 0
        ? radius * (1 - config.eyes.outlineFraction - config.eyes.pupilFraction)
        : pupils.length > 0
          ? Math.max(0, inner - pupilRadius) * config.gaze.pupilReach
          : description.strokes[strokeIndex].lineWidth * config.gaze.drawnEyeShift,
  }));

  // Kierunek zamykania powiek w układzie rysunku: prostopadle do linii łączącej parę oczu (u stworka
  // od frontu oczy leżą w poprzek ciała, u widzianego z boku — wzdłuż; powieki zawsze zamykają się
  // w poprzek tej linii). Pojedyncze oko i oczy bez wyraźnej pary mrugają w pionie rysunku.
  let lidRestX = 0;
  let lidRestY = 1;
  if (eyes.length === 2) {
    const apartS = (eyes[1].s - eyes[0].s) * axis.length;
    const apartD = eyes[1].d - eyes[0].d;
    const betweenX = axis.dirX * apartS + axis.normX * apartD;
    const betweenY = axis.dirY * apartS + axis.normY * apartD;
    const apart = Math.hypot(betweenX, betweenY);
    if (apart > 1e-9) {
      lidRestX = -betweenY / apart;
      lidRestY = betweenX / apart;
    }
  }

  return {
    eyes,
    place(locate, openness) {
      for (let i = 0; i < eyes.length; i += 1) {
        const eye = eyes[i];
        eye.openness = openness;
        locate(eye.s, eye.d, eye);
        // Powieki obracają się razem z głową: o tyle, o ile kręgosłup przy oku odchylił się od osi rysunku.
        const cos = axis.dirX * eye.dirX + axis.dirY * eye.dirY;
        const sin = axis.dirX * eye.dirY - axis.dirY * eye.dirX;
        eye.lidX = lidRestX * cos - lidRestY * sin;
        eye.lidY = lidRestX * sin + lidRestY * cos;
      }
    },
    look(x, y) {
      for (let i = 0; i < eyes.length; i += 1) {
        eyes[i].lookX = x * eyes[i].travel;
        eyes[i].lookY = y * eyes[i].travel;
      }
    },
  };
}

/**
 * @param {import('../creature-parser.js').CreatureDescription} description
 * @param {ReturnType<typeof import('../rig.js').createRig>} rig
 * @param {typeof CREATURE_CONFIG} [config]
 * @param {{ random?: () => number, gazeRandom?: () => number }} [options] źródła losowości:
 *   random — odstępy i podwójne mrugnięcia; gazeRandom — zerknięcia (osobne, żeby jedno nie
 *   przestawiało drugiego)
 * @returns {{
 *   update: (time: number) => void,
 *   lookAt: (x: number, y: number) => void,
 *   lookAhead: () => void,
 *   gazeX: () => number,
 *   gazeY: () => number,
 *   eyes: Array<{ strokeIndex: number, s: number, d: number, radius: number, x: number, y: number,
 *     dirX: number, dirY: number, openness: number, lidX: number, lidY: number, lookX: number, lookY: number,
 *     travel: number, pupils: number[] }>,
 * }} eyes — stan dla renderera, nadpisywany w miejscu (§4.4): strokeIndex ≥ 0 to oko narysowane
 *   (mrugnięcie ściska jego kreskę i kreski jego źrenic — pupils), -1 — dorysowane; openness
 *   1 → minOpen → 1; lidX/lidY — jednostkowy kierunek, wzdłuż którego powieki ściskają oko;
 *   lookX/lookY — przesunięcie w stronę spojrzenia w jednostkach rysunku, najwyżej o travel:
 *   źrenicy (oko dorysowane albo narysowane ze źrenicą) albo całej kreski (narysowane bez źrenicy).
 *   lookAt — każe patrzeć na punkt w jednostkach rysunku (zachowania z E6), lookAhead — zwalnia wzrok;
 *   gazeX/gazeY — bieżące spojrzenie, wektor w kole jednostkowym (gaze.js): część pozy dla lustra u gościa
 *   (E6-06), które zamienia je na przesunięcia oczu tym samym układem (createEyeLayout).
 */
export function createEyes(
  description,
  rig,
  config = CREATURE_CONFIG,
  { random = Math.random, gazeRandom = Math.random } = {},
) {
  const { axis } = description;
  // Układ oczu wspólny z lustrem u gościa; tutaj dochodzą do niego mruganie i wzrok.
  const layout = createEyeLayout(description, config);
  const { eyes } = layout;

  const { minGapS, maxGapS, durationS, closeFraction } = config.blinking;
  const { doubleBlinkChance, doubleBlinkGapS, startleAccelAxes, startleRefractoryS } = config.blinking;
  const nextGap = () => minGapS + random() * (maxGapS - minGapS);
  let nextBlink = nextGap();
  let blinkStart = -1;
  let lastBlinkEnd = -Infinity;
  // Podwójne mrugnięcie to jedno dodatkowe, nie seria: po nim zawsze zwykły odstęp.
  let mayDouble = true;

  // Odruch: gwałtowna zmiana prędkości węzła kręgosłupa najbliższego oczom to „szarpnięcie głową”.
  // Liczy się zmiana, nie sama prędkość — stworek jadący szybko i równo nie mruga bez przerwy
  // (ustalenie audytu E5).
  let meanS = 0;
  for (const eye of eyes) meanS += eye.s;
  const eyeNode = Math.round((meanS / eyes.length) * (rig.chain.count - 1));
  const startleAccel = startleAccelAxes * axis.length;
  let headVelX = rig.chain.velocities[2 * eyeNode];
  let headVelY = rig.chain.velocities[2 * eyeNode + 1];

  // Wzrok: spojrzenie liczy gaze.js; tutaj trzymamy wskazany punkt i zegar do kroku czasu.
  const gaze = createGaze(config.gaze, { random: gazeRandom });
  let lastTime = 0;
  let hasTarget = false;
  let targetX = 0;
  let targetY = 0;

  /**
   * Prowadzi oczy za szkieletem i mrugnięciem. @param {number} time zegar symulacji (rig.time())
   */
  function update(time) {
    const dt = Math.max(0, time - lastTime);
    lastTime = time;
    const velocities = rig.chain.velocities;
    // Zmiana prędkości głowy od poprzedniego wywołania; bez upływu czasu symulacji (klatka bez
    // kroku fizyki) nie ma czego mierzyć.
    if (dt > 0) {
      const jolt = Math.hypot(velocities[2 * eyeNode] - headVelX, velocities[2 * eyeNode + 1] - headVelY) / dt;
      headVelX = velocities[2 * eyeNode];
      headVelY = velocities[2 * eyeNode + 1];
      if (blinkStart < 0 && time - lastBlinkEnd >= startleRefractoryS && jolt > startleAccel) blinkStart = time;
    }
    let openness = 1;
    if (blinkStart >= 0) {
      const phase = (time - blinkStart) / durationS;
      if (phase >= 1) {
        blinkStart = -1;
        lastBlinkEnd = time;
        if (mayDouble && random() < doubleBlinkChance) {
          nextBlink = time + doubleBlinkGapS;
          mayDouble = false;
        } else {
          nextBlink = time + nextGap();
          mayDouble = true;
        }
      } else {
        // Powieka: szybkie, gładkie domknięcie do szparki (minOpen) i wolniejszy powrót — oba oczy naraz.
        const lid =
          phase < closeFraction ? ease(phase / closeFraction) : 1 - ease((phase - closeFraction) / (1 - closeFraction));
        openness = 1 - lid * (1 - config.eyes.minOpen);
      }
    } else if (time >= nextBlink) {
      blinkStart = time;
    }
    layout.place(rig.locate, openness);

    // Wzrok: prędkość głowy i wskazany punkt (względem środka oczu) w długościach osi → spojrzenie
    // → przesunięcie źrenicy albo kreski każdego oka.
    let centerX = 0;
    let centerY = 0;
    for (let i = 0; i < eyes.length; i += 1) {
      centerX += eyes[i].x;
      centerY += eyes[i].y;
    }
    centerX /= eyes.length;
    centerY /= eyes.length;
    gaze.update(
      dt,
      velocities[2 * eyeNode] / axis.length,
      velocities[2 * eyeNode + 1] / axis.length,
      hasTarget,
      (targetX - centerX) / axis.length,
      (targetY - centerY) / axis.length,
    );
    layout.look(gaze.x, gaze.y);
  }

  update(0);

  return {
    update,
    eyes,
    /**
     * Każe patrzeć na punkt (x, y) w jednostkach rysunku — aż do lookAhead (zachowania, np.
     * podążanie z E6-03). Punkt z wartością nieskończoną albo NaN (np. przeliczenie kursora przy
     * scenie o zerowym rozmiarze) jest pomijany — inaczej zatrułby wzrok na stałe.
     */
    lookAt(x, y) {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      hasTarget = true;
      targetX = x;
      targetY = y;
    },
    /** Zwalnia wzrok: stworek znów patrzy za ruchem głowy i rozgląda się sam. */
    lookAhead() {
      hasTarget = false;
    },
    gazeX: () => gaze.x,
    gazeY: () => gaze.y,
  };
}
