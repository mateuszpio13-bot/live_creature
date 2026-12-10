// Squash & stretch (E5-05): grubość ciała odpowiada na rozciąganie i ściskanie kręgosłupa.
// Zasada jak w animacji rysunkowej — ciało zachowuje „objętość”: odcinek, który gwałtowny ruch
// wydłużył, chudnie, a ściśnięty grubieje (skala w poprzek osi ≈ 1/wydłużenie, z lekkim
// przerysowaniem z konfiguracji). Sygnałem jest sama fizyka: pasmo długości segmentów z E5-04
// (±15%) zostawia dokładnie tyle rozciągnięcia, żeby było co pokazać, a w spoczynku rozciągnięcie
// jest pomijalne, więc grubość nie „pompuje” przy zwykłym falowaniu. Skala nie skacze za celem,
// tylko goni go jak sprężyna z tłumieniem: spóźnia się o ułamek sekundy i lekko go przestrzeliwuje —
// po szarpnięciu ciało jeszcze chwilę faluje grubością jak galareta.
// Moduł tylko czyta łańcuch i nigdy do niego nie pisze, więc nie może zdestabilizować fizyki;
// własny stan trzyma w widełkach (limit stabilności, §4.5). Czysta logika bez DOM (D-16),
// bez alokacji w kroku (§4.4); wartości parametrów są w creature-config.js.

// Poniżej tej długości spoczynkowej segment nie ma własnej skali (łańcuch zdegenerowany).
const DEGENERATE = 1e-9;

/**
 * @param {{ count: number, positions: Float64Array, restPose: Float64Array }} chain
 *   łańcuch z createSpringChain — tylko do odczytu
 * @param {{ gain: number, stiffness: number, damping: number, minScale: number, maxScale: number }} options
 *   gain — wykładnik odpowiedzi (1 = dokładne zachowanie pola, więcej = przerysowanie);
 *   stiffness (1/s²) i damping (1/s) — sprężyna, którą skala goni cel; minScale/maxScale — widełki
 * @returns {{ update: (dt: number) => void, scales: Float64Array }}
 *   scales — skala grubości w każdym węźle łańcucha (1 = jak na rysunku), nadpisywana w miejscu;
 *   update — jeden stały krok, wołany po kroku fizyki i ograniczeniach
 */
export function createSquashStretch(chain, { gain, stiffness, damping, minScale, maxScale }) {
  const { count, positions, restPose } = chain;
  const segments = count - 1;

  const restLength = new Float64Array(segments);
  for (let i = 0; i < segments; i += 1) {
    restLength[i] = Math.hypot(restPose[2 * i + 2] - restPose[2 * i], restPose[2 * i + 3] - restPose[2 * i + 1]);
  }
  // Wydłużenie każdego segmentu (długość bieżąca / spoczynkowa) — tablica wielokrotnego użytku.
  const elongation = new Float64Array(segments).fill(1);
  const scales = new Float64Array(count).fill(1);
  const rates = new Float64Array(count);

  /** Jeden stały krok: cel skali z wydłużenia sąsiednich segmentów, potem sprężyna do celu. */
  function update(dt) {
    for (let i = 0; i < segments; i += 1) {
      const length = Math.hypot(positions[2 * i + 2] - positions[2 * i], positions[2 * i + 3] - positions[2 * i + 1]);
      const ratio = restLength[i] > DEGENERATE ? length / restLength[i] : 1;
      // Wartość nieskończona (łańcuch zatruty przed bezpiecznikiem ograniczeń) nie wchodzi do stanu.
      elongation[i] = Number.isFinite(ratio) ? ratio : 1;
    }
    const damp = 1 / (1 + damping * dt);
    for (let i = 0; i < count; i += 1) {
      // Węzeł widzi średnie wydłużenie swoich segmentów (końce ciała — jedynego sąsiada).
      const before = elongation[i > 0 ? i - 1 : 0];
      const after = elongation[i < segments ? i : segments - 1];
      // Zachowanie pola: wydłużenie λ daje grubość λ^(-gain); segment ściśnięty do zera dałby
      // nieskończoność — widełki ucinają cel, zanim trafi do sprężyny.
      let target = Math.pow((before + after) / 2, -gain);
      if (target < minScale) target = minScale;
      else if (target > maxScale) target = maxScale;
      // Półniejawny Euler z tłumieniem mnożnikowym — ta sama, bezwarunkowo stabilna postać co w springs.js.
      let rate = (rates[i] + stiffness * (target - scales[i]) * dt) * damp;
      let scale = scales[i] + rate * dt;
      // Przestrzelenie nie wyprowadzi skali poza widełki; prędkość pchająca poza nie gaśnie.
      if (scale < minScale) {
        scale = minScale;
        if (rate < 0) rate = 0;
      } else if (scale > maxScale) {
        scale = maxScale;
        if (rate > 0) rate = 0;
      }
      rates[i] = rate;
      scales[i] = scale;
    }
  }

  return { update, scales };
}
