// Ograniczenia geometrii łańcucha po kroku całkowania (E5-04) — bezpieczniki z grupy „limity
// stabilności” (§4.5). Sprężyny strukturalne są celowo miękkie: dają galaretowaty ruch, ale przy
// gwałtownym impulsie pozwalały segmentom rozciągać się przejściowo o 32–127%, a na malutkim
// rysunku o ponad 600% (pomiar E5-01). Ten moduł nie zmienia ruchu wewnątrz limitów (tam jest
// pustą operacją co do bitu), tylko twardo zamyka geometrię na ich brzegach — metodą FABRIK
// z limitami stawów, ale bez celu do sięgania:
//   1. przebiegi przód–tył po łańcuchu sprowadzają za długi albo za krótki segment do brzegu
//      pasma długości, dzieląc poprawkę odwrotnie do mas (ciężki tułów prawie stoi, lekki ogon
//      wraca do niego);
//   2. przebieg gwarancyjny idzie od najcięższego węzła na zewnątrz i rusza tylko węzeł dalszy:
//      ustawia go w paśmie długości i w stożku zgięcia wokół kierunku poprzedniego, już
//      ustawionego segmentu. Raz ustawionego segmentu nic później nie rusza, więc oba limity są
//      twarde, nie przybliżone. Stożek chroni przed złożeniem ciała w harmonijkę: przy
//      pojedynczym impulsie samo pasmo długości trzyma zgięcia poniżej ~60° (pomiar E5-04),
//      więc stożek włącza się dopiero przy seriach skrajnych kopnięć małego stworka i po
//      teleportacji węzłów (zachowanie ciągnące głowę, błędny zapis);
//   3. korekta prędkości bez odbicia: na brzegu pasma znika ta składowa prędkości względnej,
//      która dalej łamałaby limit — segment nie „dzwoni” o ogranicznik, a energia kinetyczna
//      może przy tym tylko zmaleć (ochrona przed oscylacją i eksplozją energii, §4.4);
//   4. bezpiecznik wartości nieskończonych: węzeł z NaN albo nieskończonością (np. po błędnym
//      zapisie zachowania) wraca do pozy spoczynkowej z zerową prędkością, zamiast zatruć cały
//      łańcuch i na stałe zabrać stworka z ekranu.
// Czysta logika na tablicach łańcucha, bez alokacji w kroku (§4.4) i bez DOM (D-16).
// Wartości parametrów są w creature-config.js (§4.5) — ten moduł dostaje je w opcjach.

// Względny luz rozpoznania „w paśmie”: segment ustawiony dokładnie na brzeg ma po przeliczeniu
// długość różną o błąd zaokrągleń — bez luzu kolejne wywołanie poprawiałoby go w nieskończoność.
const BAND_SLACK = 1e-12;
// Luz rozpoznania „w stożku” (na cosinusie kąta) — z tego samego powodu.
const CONE_SLACK = 1e-12;
// Względny margines rozpoznania „na brzegu pasma” przy korekcie prędkości.
const EDGE = 1e-9;
// Poniżej tej długości kierunek segmentu jest nieokreślony.
const DEGENERATE = 1e-9;

/**
 * @param {{ count: number, positions: Float64Array, velocities: Float64Array, restPose: Float64Array }} chain
 *   łańcuch z createSpringChain — pozycje i prędkości są poprawiane w miejscu
 * @param {{ stretchTolerance: number, maxBend: number, iterations: number, masses?: ReadonlyArray<number> }} options
 *   stretchTolerance — dopuszczalne względne rozciągnięcie i ściśnięcie segmentu (0,15 = ±15%);
 *   maxBend — największy kąt między sąsiednimi segmentami w radianach (mniej niż π/2);
 *   iterations — liczba przebiegów przód–tył z wagami mas przed przebiegiem gwarancyjnym;
 *   masses — masy węzłów (> 0, domyślnie 1), te same co w łańcuchu
 * @returns {{ apply: () => number, setMaxBend: (angle: number) => boolean }} apply — wołane po
 *   każdym kroku całkowania; zwraca liczbę węzłów naprawionych przez bezpiecznik wartości
 *   nieskończonych; setMaxBend — nowy limit zgięcia (radiany, jak maxBend), ważny od następnego
 *   apply; false (limit bez zmian) dla kąta spoza (0, π/2)
 */
export function createChainConstraints(chain, { stretchTolerance, maxBend, iterations, masses }) {
  const { count, positions, velocities, restPose } = chain;
  const segments = count - 1;
  // Stożek zgięcia jako cosinus i sinus limitu. Limit bywa zmienny (setMaxBend): rig zaostrza go,
  // gdy tryb pogrubia ciało (E6-04) — tusz odsunięty dalej od osi rozciąga się przy tym samym
  // zgięciu bardziej.
  let bendCos = Math.cos(maxBend);
  let bendSin = Math.sin(maxBend);

  const invMass = new Float64Array(count).fill(1);
  if (masses) for (let i = 0; i < count; i += 1) invMass[i] = 1 / masses[i];

  // Pasmo długości każdego segmentu i jego kierunek spoczynkowy — zapas na segment ściśnięty
  // do punktu, gdy nie ma jeszcze kierunku biegu łańcucha.
  const minLength = new Float64Array(segments);
  const maxLength = new Float64Array(segments);
  const restDirX = new Float64Array(segments);
  const restDirY = new Float64Array(segments);
  for (let i = 0; i < segments; i += 1) {
    const dx = restPose[2 * i + 2] - restPose[2 * i];
    const dy = restPose[2 * i + 3] - restPose[2 * i + 1];
    const length = Math.hypot(dx, dy);
    minLength[i] = length * (1 - stretchTolerance);
    maxLength[i] = length * (1 + stretchTolerance);
    restDirX[i] = length > DEGENERATE ? dx / length : 0;
    restDirY[i] = length > DEGENERATE ? dy / length : 0;
  }

  // Korzeń przebiegu gwarancyjnego: najcięższy węzeł (przy remisie — najbliższy środka ciała).
  // To on zostaje w miejscu, gdy poprawki idą na zewnątrz — tak jak ciężki tułów w naturze.
  let root = 0;
  {
    const middle = (count - 1) / 2;
    let lightest = Infinity; // najmniejsza odwrotność masy = największa masa
    for (let i = 0; i < count; i += 1) {
      const closer = Math.abs(i - middle) < Math.abs(root - middle);
      if (invMass[i] < lightest - 1e-12 || (Math.abs(invMass[i] - lightest) <= 1e-12 && closer)) {
        lightest = invMass[i];
        root = i;
      }
    }
  }

  /**
   * Węzeł z wartością nieskończoną albo NaN wraca do pozy spoczynkowej z zerową prędkością.
   * @returns {number} liczba naprawionych węzłów
   */
  function sanitize() {
    let repaired = 0;
    for (let i = 0; i < count; i += 1) {
      const x = 2 * i;
      const y = x + 1;
      if (
        Number.isFinite(positions[x]) &&
        Number.isFinite(positions[y]) &&
        Number.isFinite(velocities[x]) &&
        Number.isFinite(velocities[y])
      ) {
        continue;
      }
      positions[x] = restPose[x];
      positions[y] = restPose[y];
      velocities[x] = 0;
      velocities[y] = 0;
      repaired += 1;
    }
    return repaired;
  }

  /**
   * Przebieg przód–tył: sprowadza segment i (węzły i oraz i+1) do pasma długości, dzieląc
   * poprawkę odwrotnie do mas. Segment ściśnięty do punktu zostaje dla przebiegu gwarancyjnego —
   * dopiero on zna kierunek biegu łańcucha, wzdłuż którego trzeba go rozsunąć.
   */
  function shareCorrection(i) {
    const a = 2 * i;
    const b = a + 2;
    const dx = positions[b] - positions[a];
    const dy = positions[b + 1] - positions[a + 1];
    const length = Math.hypot(dx, dy);
    const min = minLength[i];
    const max = maxLength[i];
    if (length < DEGENERATE) return;
    if (length >= min * (1 - BAND_SLACK) && length <= max * (1 + BAND_SLACK)) return;
    // shift > 0: segment za długi, końce idą ku sobie; shift < 0: za krótki, końce od siebie.
    const shift = (length - (length > max ? max : min)) / length;
    const total = invMass[i] + invMass[i + 1];
    const moveA = (shift * invMass[i]) / total;
    const moveB = (shift * invMass[i + 1]) / total;
    positions[a] += dx * moveA;
    positions[a + 1] += dy * moveA;
    positions[b] -= dx * moveB;
    positions[b + 1] -= dy * moveB;
  }

  // Kierunek ostatnio ustawionego segmentu (zawsze w sensie głowa→ogon): odniesienie stożka
  // zgięcia dla następnego segmentu przebiegu gwarancyjnego. Zmienne zamiast obiektu (§4.4).
  let flowX = 0;
  let flowY = 0;
  let flowKnown = false;

  /**
   * Przebieg gwarancyjny dla segmentu i: węzeł bliższy korzenia stoi, dalszy trafia w pasmo
   * długości i w stożek zgięcia wokół kierunku poprzedniego, już ustawionego segmentu.
   * @param {number} i numer segmentu (węzły i oraz i+1)
   * @param {boolean} outerIsNext czy dalszym od korzenia jest węzeł i+1 (strona ogona)
   */
  function settleSegment(i, outerIsNext) {
    const a = 2 * i;
    const b = a + 2;
    let ux = positions[b] - positions[a];
    let uy = positions[b + 1] - positions[a + 1];
    const length = Math.hypot(ux, uy);
    const min = minLength[i];
    const max = maxLength[i];
    let target = length;
    if (length > max * (1 + BAND_SLACK)) target = max;
    else if (length < min * (1 - BAND_SLACK)) target = min;
    let turned = false;
    if (length > DEGENERATE) {
      ux /= length;
      uy /= length;
      if (flowKnown) {
        const dot = ux * flowX + uy * flowY;
        if (dot < bendCos - CONE_SLACK) {
          const cross = flowX * uy - flowY * ux;
          if (dot < 0 && Math.abs(cross) < DEGENERATE) {
            // Segment dokładnie odwrócony względem biegu łańcucha: nie ma „bliższej strony”
            // stożka — prostujemy go wzdłuż biegu.
            ux = flowX;
            uy = flowY;
          } else {
            // Zgięcie ponad limit: kierunek wraca na brzeg stożka po tej samej stronie.
            const side = cross >= 0 ? 1 : -1;
            ux = flowX * bendCos - side * flowY * bendSin;
            uy = flowY * bendCos + side * flowX * bendSin;
          }
          turned = true;
        }
      }
    } else {
      // Węzły w jednym punkcie: rozsuwamy je wzdłuż biegu łańcucha, a bez niego — wzdłuż
      // kierunku spoczynkowego segmentu.
      ux = flowKnown ? flowX : restDirX[i];
      uy = flowKnown ? flowY : restDirY[i];
      turned = true;
    }
    if (turned || target !== length) {
      if (outerIsNext) {
        positions[b] = positions[a] + ux * target;
        positions[b + 1] = positions[a + 1] + uy * target;
      } else {
        positions[a] = positions[b] - ux * target;
        positions[a + 1] = positions[b + 1] - uy * target;
      }
    }
    flowX = ux;
    flowY = uy;
    flowKnown = target > DEGENERATE;
  }

  /**
   * Na brzegu pasma zeruje składową prędkości względnej, która dalej łamałaby limit (rozciąganie
   * przy najdłuższym, ściskanie przy najkrótszym) — impulsem niesprężystym, podzielonym wg mas:
   * pęd zostaje, energia kinetyczna maleje, a ruch w poprzek segmentu i powrót do pasma zostają.
   */
  function settleVelocity(i) {
    const a = 2 * i;
    const b = a + 2;
    const dx = positions[b] - positions[a];
    const dy = positions[b + 1] - positions[a + 1];
    const length = Math.hypot(dx, dy);
    if (length < DEGENERATE) return;
    const atMax = length >= maxLength[i] * (1 - EDGE);
    const atMin = length <= minLength[i] * (1 + EDGE);
    if (!atMax && !atMin) return;
    const nx = dx / length;
    const ny = dy / length;
    // Prędkość względna wzdłuż segmentu: dodatnia rozciąga, ujemna ściska.
    const relative = (velocities[b] - velocities[a]) * nx + (velocities[b + 1] - velocities[a + 1]) * ny;
    if ((atMax && relative > 0) || (atMin && relative < 0)) {
      const impulse = relative / (invMass[i] + invMass[i + 1]);
      velocities[a] += nx * impulse * invMass[i];
      velocities[a + 1] += ny * impulse * invMass[i];
      velocities[b] -= nx * impulse * invMass[i + 1];
      velocities[b + 1] -= ny * impulse * invMass[i + 1];
    }
  }

  /**
   * Jedno przejście ograniczeń — po każdym kroku całkowania łańcucha.
   * @returns {number} liczba węzłów naprawionych przez bezpiecznik wartości nieskończonych —
   *   zero w zdrowym stanie; wołający wpisuje to do dziennika (błąd zachowania nie może wyglądać
   *   jak niewyjaśnione szarpnięcie)
   */
  function apply() {
    const repaired = sanitize();
    // 1. Przebiegi przód–tył z wagami mas: sprawiedliwy podział poprawek długości między węzły.
    for (let k = 0; k < iterations; k += 1) {
      for (let i = 0; i < segments; i += 1) shareCorrection(i);
      for (let i = segments - 1; i >= 0; i -= 1) shareCorrection(i);
    }
    // 2. Przebieg gwarancyjny od korzenia na zewnątrz: najpierw ku ogonowi…
    flowKnown = false;
    for (let i = root; i < segments; i += 1) settleSegment(i, true);
    // …potem ku głowie; odniesieniem pierwszego segmentu jest ustawiony już segment za korzeniem.
    flowKnown = false;
    if (root < segments) {
      const dx = positions[2 * root + 2] - positions[2 * root];
      const dy = positions[2 * root + 3] - positions[2 * root + 1];
      const length = Math.hypot(dx, dy);
      if (length > DEGENERATE) {
        flowX = dx / length;
        flowY = dy / length;
        flowKnown = true;
      }
    }
    for (let i = root - 1; i >= 0; i -= 1) settleSegment(i, false);
    // 3. Prędkości: bez odbicia od ogranicznika.
    for (let i = 0; i < segments; i += 1) settleVelocity(i);
    for (let i = segments - 1; i >= 0; i -= 1) settleVelocity(i);
    return repaired;
  }

  /**
   * Nowy limit zgięcia od następnego apply. Ostrzejszy limit sprowadza zgięte ponad niego stawy
   * na brzeg stożka w najbliższym przebiegu gwarancyjnym, łagodniejszy niczego nie rusza.
   * @param {number} angle kąt w radianach, w (0, π/2)
   * @returns {boolean} false — kąt spoza zakresu albo nieskończony; limit zostaje bez zmian
   */
  function setMaxBend(angle) {
    if (!(angle > 0 && angle < Math.PI / 2)) return false;
    bendCos = Math.cos(angle);
    bendSin = Math.sin(angle);
    return true;
  }

  return { apply, setMaxBend };
}
