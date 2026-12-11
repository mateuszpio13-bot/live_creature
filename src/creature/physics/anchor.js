// Ruchoma kotwica stworka (E6-00, D-20): przesunięcie całej pozy spoczynkowej łańcucha. Sprężyny
// kotwiczące ciągną węzły do `chain.restPose`, więc przesunięta poza to nowe miejsce, do którego
// stworek wraca. W trybie przesuwającym szturchnięcie daje kotwicy prędkość ślizgu, ciało dogania
// ją na sprężynach z galaretowatym opóźnieniem i staje w nowym miejscu dokładnie w kształcie
// rysunku (pomiar E6-00: 40% osi drogi po stuknięciu, spokój po 0,7–1,5 s). Tylko przesunięcie,
// bez obrotu: stworek zawsze wraca do pionu z rysunku, a długości spoczynkowe segmentów (liczone
// na starcie przez sprężyny, ograniczenia i squash & stretch) zostają ważne.
// To jedyny moduł, który pisze restPose — zachowania z E6 (odkrywca, podążanie) sterują tą samą
// kotwicą. Wartość nieskończona w kotwicy wracałaby w każdym kroku fizyki (sprężyny i bezpiecznik
// ograniczeń celują w restPose), więc wejścia są sprawdzane, a stan pilnowany.
// Ślizg gaśnie tarciem (mnożnik 1/(1+μ·dt), stabilny przy każdym kroku — jak tłumienie sprężyn),
// ma limit prędkości i odbija się od brzegu sceny. Zakres przesunięcia wynika z widocznej sceny
// w jednostkach rysunku, ramki tuszu i zapasu od brzegu (ciało dogania kotwicę z opóźnieniem,
// więc przy odbiciu przestrzeliwuje) i zawsze obejmuje miejsce z rysunku — tam stworek był
// widoczny od początku. Ramka rośnie, gdy tryb pogrubia ciało (setFrame z rig-a, E6-04): grubszy
// stworek zatrzymuje się dalej od brzegu. Bez granic (stworek bez sceny, testy) przesunięcie nie ma
// ograniczeń.
// Kotwica w spoczynku niczego nie pisze, więc tryb sprężysty działa co do bitu jak bez niej.
// Czysta logika bez DOM (D-16), bez alokacji w kroku (§4.4); parametry w creature-config.js (§4.5).

/**
 * @param {{ restPose: Float64Array }} chain łańcuch z createSpringChain — kotwica pisze jego restPose
 * @param {{ minX: number, minY: number, maxX: number, maxY: number }} frame ramka tuszu rysunku
 *   (z grubością kresek, parser: description.bounds) — z niej i z granic sceny wynika zakres
 *   przesunięcia; kotwica trzyma jej kopię, którą zmienia setFrame
 * @param {{ friction: number, restitution: number, maxSpeed: number, stopSpeed: number, margin: number }} options
 *   tarcie w 1/s; restitution — część prędkości zostająca po odbiciu od brzegu (0…1); maxSpeed
 *   i stopSpeed w jednostkach rysunku na sekundę (poniżej stopSpeed ślizg staje); margin — zapas
 *   od brzegu sceny w jednostkach rysunku
 * @returns {{
 *   kick: (vx: number, vy: number) => boolean,
 *   step: (dt: number) => void,
 *   setBounds: (minX: number, minY: number, maxX: number, maxY: number) => boolean,
 *   setFrame: (minX: number, minY: number, maxX: number, maxY: number) => boolean,
 *   offsetX: () => number,
 *   offsetY: () => number,
 *   velocityX: () => number,
 *   velocityY: () => number,
 *   moving: () => boolean,
 *   limits: { lowX: number, highX: number, lowY: number, highY: number },
 * }} kick — dodaje prędkość ślizgu (jednostki rysunku/s), false dla wartości nieskończonych;
 *   najbliższy krok jej nie zeruje, choćby była mniejsza od stopSpeed;
 *   step — krok o dt sekund, wołany przed każdym krokiem fizyki; setBounds — widoczna scena
 *   w jednostkach rysunku, false (granice bez zmian) dla wartości nieskończonych albo odwróconego
 *   prostokąta; setFrame — nowa ramka tuszu (np. grubszego ciała), zakres liczy się od razu
 *   z ostatnich granic sceny, false (ramka bez zmian) jak w setBounds; offsetX/offsetY — bieżące
 *   przesunięcie względem rysunku; velocityX/velocityY —
 *   prędkość ślizgu; moving — czy kotwica sunie; limits — zakres przesunięcia (bez granic sceny
 *   nieskończony): zamrożony widok, zawsze bieżący (setBounds), zapis rzuca TypeError — zachowania
 *   (K-4) wybierają z niego cele
 */
export function createAnchor(chain, frame, options) {
  const { restPose } = chain;
  const drawn = Float64Array.from(restPose);
  const { friction, restitution, maxSpeed, stopSpeed, margin } = options;
  let offsetX = 0;
  let offsetY = 0;
  let velocityX = 0;
  let velocityY = 0;
  // Czy od poprzedniego kroku ślizg dostał prędkość (kick) — wtedy próg zatrzymania czeka.
  let kicked = false;
  // Ramka tuszu, od której liczy się zakres (setFrame ją zmienia), i ostatnie granice sceny —
  // zmienne zamiast obiektów: rig może zmieniać ramkę w każdym kroku fizyki (§4.4).
  let frameMinX = frame.minX;
  let frameMinY = frame.minY;
  let frameMaxX = frame.maxX;
  let frameMaxY = frame.maxY;
  let bounded = false;
  let sceneMinX = 0;
  let sceneMinY = 0;
  let sceneMaxX = 0;
  let sceneMaxY = 0;
  // Zakres przesunięcia; bez granic sceny nieograniczony. Zachowania (K-4) czytają go przez
  // zamrożony widok z getterami: zawsze bieżący, bez kopiowania, i bez możliwości zapisu.
  const range = { lowX: -Infinity, highX: Infinity, lowY: -Infinity, highY: Infinity };
  const limits = Object.freeze({
    get lowX() {
      return range.lowX;
    },
    get highX() {
      return range.highX;
    },
    get lowY() {
      return range.lowY;
    },
    get highY() {
      return range.highY;
    },
  });

  /** Pisze przesuniętą pozę spoczynkową — cały rysunek o to samo przesunięcie. */
  function apply() {
    for (let i = 0; i < restPose.length; i += 2) {
      restPose[i] = drawn[i] + offsetX;
      restPose[i + 1] = drawn[i + 1] + offsetY;
    }
  }

  function kick(vx, vy) {
    if (!Number.isFinite(vx) || !Number.isFinite(vy)) return false;
    velocityX += vx;
    velocityY += vy;
    kicked = true;
    // Seria stuknięć w jedną stronę sumuje prędkość — limit nie pozwala wystrzelić stworka przez ekran.
    const speed = Math.hypot(velocityX, velocityY);
    if (speed > maxSpeed) {
      velocityX *= maxSpeed / speed;
      velocityY *= maxSpeed / speed;
    }
    return true;
  }

  function step(dt) {
    const pushed = kicked;
    kicked = false;
    if (velocityX === 0 && velocityY === 0) return;
    const decay = 1 / (1 + friction * dt);
    velocityX *= decay;
    velocityY *= decay;
    offsetX += velocityX * dt;
    offsetY += velocityY * dt;
    // Brzeg sceny: przesunięcie zostaje w zakresie, a prędkość odbija się, tracąc część siły.
    if (offsetX < range.lowX || offsetX > range.highX) {
      offsetX = offsetX < range.lowX ? range.lowX : range.highX;
      velocityX = -velocityX * restitution;
    }
    if (offsetY < range.lowY || offsetY > range.highY) {
      offsetY = offsetY < range.lowY ? range.lowY : range.highY;
      velocityY = -velocityY * restitution;
    }
    // Próg zatrzymania nie działa w kroku po kick(): zachowanie, które rusza stworka łagodnie
    // (w każdym kroku mniej niż stopSpeed), byłoby zerowane, zanim ruszy.
    if (!pushed && Math.hypot(velocityX, velocityY) < stopSpeed) {
      velocityX = 0;
      velocityY = 0;
    }
    // Bezpiecznik: wejścia są sprawdzane, więc to się nie zdarza — a gdyby, stworek wraca
    // w miejsce z rysunku, zamiast nieść NaN do każdego kroku fizyki.
    if (!Number.isFinite(offsetX + offsetY + velocityX + velocityY)) {
      offsetX = 0;
      offsetY = 0;
      velocityX = 0;
      velocityY = 0;
    }
    apply();
  }

  /** Zakres z granic sceny, ramki tuszu i zapasu; przesunięcie spoza zakresu wraca do niego. */
  function fit() {
    // Zakres zawsze obejmuje zero: scena mniejsza od stworka z zapasem nie przesuwa go, tylko nie
    // pozwala mu odejść od rysunku w tę stronę.
    range.lowX = Math.min(0, sceneMinX + margin - frameMinX);
    range.highX = Math.max(0, sceneMaxX - margin - frameMaxX);
    range.lowY = Math.min(0, sceneMinY + margin - frameMinY);
    range.highY = Math.max(0, sceneMaxY - margin - frameMaxY);
    // Mniejsza scena (np. zmiana rozmiaru okna) albo grubszy stworek: przesunięcie wraca do zakresu —
    // ciało dojdzie tam na sprężynach — a prędkość w tej osi przepada.
    const clampedX = Math.min(range.highX, Math.max(range.lowX, offsetX));
    const clampedY = Math.min(range.highY, Math.max(range.lowY, offsetY));
    if (clampedX !== offsetX || clampedY !== offsetY) {
      if (clampedX !== offsetX) velocityX = 0;
      if (clampedY !== offsetY) velocityY = 0;
      offsetX = clampedX;
      offsetY = clampedY;
      apply();
    }
  }

  function setBounds(minX, minY, maxX, maxY) {
    if (!isBox(minX, minY, maxX, maxY)) return false;
    bounded = true;
    sceneMinX = minX;
    sceneMinY = minY;
    sceneMaxX = maxX;
    sceneMaxY = maxY;
    fit();
    return true;
  }

  function setFrame(minX, minY, maxX, maxY) {
    if (!isBox(minX, minY, maxX, maxY)) return false;
    frameMinX = minX;
    frameMinY = minY;
    frameMaxX = maxX;
    frameMaxY = maxY;
    if (bounded) fit();
    return true;
  }

  return {
    kick,
    step,
    setBounds,
    setFrame,
    offsetX: () => offsetX,
    offsetY: () => offsetY,
    velocityX: () => velocityX,
    velocityY: () => velocityY,
    moving: () => velocityX !== 0 || velocityY !== 0,
    limits,
  };
}

/** Skończony, nieodwrócony prostokąt (granice sceny albo ramka tuszu). */
function isBox(minX, minY, maxX, maxY) {
  const finite = Number.isFinite(minX) && Number.isFinite(minY) && Number.isFinite(maxX) && Number.isFinite(maxY);
  return finite && maxX >= minX && maxY >= minY;
}
