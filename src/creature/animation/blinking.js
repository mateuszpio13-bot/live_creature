// Oczy stworka (E4-05): wybór prawdziwych oczu z rysunku albo dorysowanie własnych, i mruganie.
// Zasada: najpierw zaufaj gościowi — kreski z rolą „eye” (D-03) są oczami zawsze; bez nich szukamy
// w okolicy głowy pary małych śladów podobnego rozmiaru na tej samej wysokości (symetria względem
// osi pomaga wybrać właściwą parę spośród resztek po gumce); jedyny mały ślad całego rysunku przy
// głowie to celowe pojedyncze oko. Gdy rysunek oczu nie ma — stworek dostaje dwa, w skali ciała.
// Oczy jadą za szkieletem (rig.locate), więc mrugają i falują razem z ciałem. Odstęp mrugnięć jest
// losowy (równy wyglądałby mechanicznie); źródło losowości jest wstrzykiwane, więc testy są
// deterministyczne. Czas pochodzi z zegara symulacji rig-a: zatrzymany stworek nie mruga.

import { CREATURE_CONFIG } from '../creature-config.js';

/**
 * @param {import('../creature-parser.js').CreatureDescription} description
 * @param {ReturnType<typeof import('../rig.js').createRig>} rig
 * @param {typeof CREATURE_CONFIG} [config]
 * @param {{ random?: () => number }} [options] źródło losowości odstępów mrugnięć
 * @returns {{
 *   update: (time: number) => void,
 *   eyes: Array<{ strokeIndex: number, s: number, d: number, radius: number, x: number, y: number, openness: number }>,
 * }} eyes — stan dla renderera, nadpisywany w miejscu (§4.4): strokeIndex ≥ 0 to oko narysowane
 *   (mrugnięcie ściska jego kreskę), -1 — dorysowane (rysowane jako koło); openness 1 → minOpen → 1.
 */
export function createEyes(description, rig, config = CREATURE_CONFIG, { random = Math.random } = {}) {
  const { axis } = description;

  /** Środek kandydata we współrzędnych osi (s wzdłuż, d w poprzek) — jak przypięcia kresek. */
  function onAxis(candidate) {
    const relX = candidate.x - axis.headX;
    const relY = candidate.y - axis.headY;
    return {
      strokeIndex: candidate.strokeIndex,
      radius: candidate.radius,
      s: Math.min(1, Math.max(0, (relX * axis.dirX + relY * axis.dirY) / axis.length)),
      d: relX * axis.normX + relY * axis.normY,
      marked: candidate.marked,
    };
  }

  /** Oczy z rysunku albo null, gdy trzeba je dorysować. */
  function chooseDrawnEyes() {
    const candidates = description.eyes.map(onAxis);
    const marked = candidates.filter((eye) => eye.marked);
    if (marked.length > 0) return marked;
    const nearHead = candidates.filter((eye) => eye.s <= config.eyes.region);
    let best = null;
    let bestScore = Infinity;
    for (let i = 0; i < nearHead.length; i += 1) {
      for (let j = i + 1; j < nearHead.length; j += 1) {
        const a = nearHead[i];
        const b = nearHead[j];
        const skew = Math.abs(a.s - b.s);
        if (skew > config.eyes.maxPairSkew) continue;
        const ratio = Math.max(a.radius, b.radius) / Math.max(Math.min(a.radius, b.radius), 1e-9);
        if (ratio > config.eyes.maxPairSizeRatio) continue;
        // Oczy leżą po przeciwnych stronach osi albo oba tuż przy niej — dwie plamki
        // z jednej strony (pył po gumce) parą nie są.
        const sameSideLimit = config.eyes.maxSameSideOffset * axis.length;
        if (a.d * b.d > 0 && (Math.abs(a.d) > sameSideLimit || Math.abs(b.d) > sameSideLimit)) continue;
        // Im równiej i im symetryczniej względem osi, tym lepsza para.
        const score = skew * 2 + Math.abs(a.d + b.d) / axis.length;
        if (score < bestScore) {
          bestScore = score;
          best = [a, b];
        }
      }
    }
    if (best) return best;
    // Jedyny mały ślad całego rysunku, przy głowie: celowe pojedyncze oko, nie resztka po gumce.
    if (candidates.length === 1 && nearHead.length === 1 && description.strokes.length > 1) return nearHead;
    return null;
  }

  const drawn = chooseDrawnEyes();
  const chosen =
    drawn ??
    (() => {
      const radius = config.eyes.radiusFraction * axis.length;
      const half = (config.eyes.spacingFraction * axis.length) / 2;
      return [
        { strokeIndex: -1, s: config.eyes.placement, d: -half, radius },
        { strokeIndex: -1, s: config.eyes.placement, d: half, radius },
      ];
    })();
  const eyes = chosen.map(({ strokeIndex, s, d, radius }) => ({ strokeIndex, s, d, radius, x: 0, y: 0, openness: 1 }));

  const { minGapS, maxGapS, durationS } = config.blinking;
  const nextGap = () => minGapS + random() * (maxGapS - minGapS);
  let nextBlink = nextGap();
  let blinkStart = -1;

  /**
   * Prowadzi oczy za szkieletem i mrugnięciem. @param {number} time zegar symulacji (rig.time())
   */
  function update(time) {
    let openness = 1;
    if (blinkStart >= 0) {
      const phase = (time - blinkStart) / durationS;
      if (phase >= 1) {
        blinkStart = -1;
        nextBlink = time + nextGap();
      } else {
        // Łuk sinusa: płynne domknięcie do szparki (minOpen) i powrót — oba oczy naraz.
        openness = 1 - Math.sin(Math.PI * phase) * (1 - config.eyes.minOpen);
      }
    } else if (time >= nextBlink) {
      blinkStart = time;
    }
    for (let i = 0; i < eyes.length; i += 1) {
      const eye = eyes[i];
      eye.openness = openness;
      rig.locate(eye.s, eye.d, eye);
    }
  }

  update(0);

  return { update, eyes };
}
