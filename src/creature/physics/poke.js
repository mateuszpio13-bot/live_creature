// Szturchnięcie stworka (E6-00): impuls w punkcie sceny. Stuknięcie (mysz, palec) trafia w stworka,
// gdy punkt leży w jego sylwetce w bieżącej pozie. Sylwetka to zasięg tuszu w poprzek ciała
// w kolejnych pasmach wzdłuż osi (z przypięć parsera), więc liczy się też wnętrze narysowanego
// obrysu, gdzie tuszu nie ma — nie tylko same kreski. Pasma rozkłada ta sama funkcja, która rysuje
// tusz (rig.locate: gładka krzywa kręgosłupa, ciągła normalna, bieżąca grubość ciała), więc
// sylwetka leży dokładnie pod widocznym rysunkiem także w zgiętym, ruszającym się ciele. Rzut punktu
// na łamaną kręgosłupa tego nie dawał: u szerokiego stworka tusz daleko od osi obraca się przy
// zgięciu razem z ramką krzywej, a rzut trafiał w inne pasmo — 3–23% stuknięć w widoczny tusz
// chybiało nawet z zapasem 3% osi (pomiar E6-00; z pasmami w ramce tuszu: 0 na 1200).
// Trafienie dodaje węzłom kręgosłupa prędkość:
//   - odepchnięcie od palca: od punktu stuknięcia do kręgosłupa w tym samym miejscu ciała — palec
//     z boku odpycha ciało w bok, palec za końcem ciała wpycha je w głąb;
//   - ściśnięcie wzdłuż ciała w stronę miejsca dotknięcia: palec wciska się w ciało, które
//     grubieje (squash & stretch z E5-05), odbija i wraca. Samo odepchnięcie zgina ciało prawie
//     bez zmiany długości segmentów, więc grubość drgnęłaby o ±4% (pomiar E6-00) — niewidocznie.
//     Ściśnięcie działa tylko w poprzek odepchnięcia: za końcem ciała biegłoby dokładnie przeciw
//     niemu i znosiło je co do bitu (ruszał sam czubek), a tak zostaje wepchnięcie w głąb;
//   - zasięg wzdłuż ciała jak krzywa Gaussa: chudy stworek wygina się w miejscu dotknięcia,
//     a gruby (zasięg rośnie z obwodem) odskakuje w całości, jak przy limicie zgięcia z E5-04;
//   - podział przez masę węzła (E5-03): gęsto narysowany tułów odskakuje mniej niż lekki ogon.
// Resztą zajmuje się fizyka: sprężyny ciągną ciało z powrotem do rysunku, a ograniczenia trzymają
// pasmo długości, stożek zgięcia i limit prędkości — także przy serii szybkich stuknięć.
// Czysta logika na tablicach łańcucha, bez DOM (D-16) i bez alokacji przy stuknięciu (§4.4);
// parametry w creature-config.js (§4.5).

// Poniżej takiej odległości (ułamek osi) kierunek jest nieokreślony: stuknięcie dokładnie w oś
// odpycha ciało wzdłuż normalnej.
const NEAR = 1e-6;
// Tolerancja współrzędnych w czworoboku pasma: punkt dokładnie na wspólnej krawędzi dwóch pasm
// (błąd zaokrąglenia ±1e-16) należy do nich, a nie wypada między nie.
const EDGE = 1e-9;

/**
 * @param {{ count: number, velocities: Float64Array }} chain
 *   łańcuch z createSpringChain: prędkości dostają impuls (położenia ciała daje place)
 * @param {{
 *   strokes: ReadonlyArray<{ pins: ReadonlyArray<number>, lineWidth: number }>,
 *   masses: ReadonlyArray<number>,
 *   axisLength: number,
 *   girth: number,
 *   place: (s: number, d: number, target: { x: number, y: number, dirX: number, dirY: number }) => void,
 * }} body kreski z przypięciami parsera [s0, d0, …] i grubością; masy węzłów (> 0); długość osi;
 *   obwód jako ułamek osi (rig.js); place — punkt (s, d) w bieżącej rysowanej pozie, razem
 *   z grubością ciała, i jednostkowa styczna kręgosłupa w tym miejscu (rig.locate)
 * @param {{ speedAxes: number, squashShare: number, squashFadeSegments: number, spreadAxes: number, profileBins: number }} options
 *   parametry z config.poke
 * @returns {{
 *   hits: (x: number, y: number, slop: number) => boolean,
 *   poke: (x: number, y: number, slop: number) => boolean,
 *   push: Float64Array,
 * }} hits — czy punkt (jednostki rysunku) leży w sylwetce z zapasem slop (jednostki rysunku);
 *   poke — to samo, a przy trafieniu impuls w prędkościach łańcucha. Punkt z wartością
 *   nieskończoną nie trafia. push — jednostkowy kierunek odepchnięcia ostatniego trafienia [x, y]:
 *   w tę stronę sunie cały stworek w trybie przesuwającym (D-20)
 */
export function createPoke(chain, body, options) {
  const { count, velocities } = chain;
  const segments = count - 1;
  const { masses, axisLength, place } = body;
  const bins = options.profileBins;

  // Sylwetka: w każdym paśmie wzdłuż osi najdalszy tusz po obu stronach kręgosłupa (d z przypięć,
  // poszerzone o połowę grubości kreski). Oś kończy się na skrajnych punktach rysunku, więc za jej
  // końce wystaje tylko grubość kreski.
  const low = new Float64Array(bins).fill(Infinity);
  const high = new Float64Array(bins).fill(-Infinity);
  let endReach = 0;
  for (const { pins, lineWidth } of body.strokes) {
    const half = lineWidth / 2;
    if (half > endReach) endReach = half;
    for (let i = 0; i < pins.length; i += 2) {
      const bin = Math.min(bins - 1, Math.floor(pins[i] * bins));
      if (pins[i + 1] - half < low[bin]) low[bin] = pins[i + 1] - half;
      if (pins[i + 1] + half > high[bin]) high[bin] = pins[i + 1] + half;
    }
  }
  fillGaps(low, high);

  // Zasięg impulsu wzdłuż ciała: co najmniej spreadAxes osi, a u grubego stworka jego obwód.
  const spread = Math.max(options.spreadAxes, body.girth) * axisLength;
  const kickSpeed = options.speedAxes * axisLength;
  // Odległość od palca, od której ściśnięcie ma pełną siłę (bliżej — proporcjonalnie mniej);
  // co najmniej NEAR osi, bo przez nią dzielimy.
  const fade = Math.max((options.squashFadeSegments * axisLength) / segments, NEAR * axisLength);

  // Bufory wielokrotnego użytku — stuknięcie niczego nie tworzy (§4.4).
  const spot = { x: 0, y: 0, dirX: 0, dirY: 0 };
  const corner = new Float64Array(8); // czworobok pasma: A (s0, low), B (s1, low), C (s1, high), D (s0, high)
  const solved = new Float64Array(2); // współrzędne (u, v) punktu w czworoboku
  const push = new Float64Array(2); // kierunek odepchnięcia ostatniego trafienia
  let hitS = 0; // miejsce trafienia wzdłuż ciała, 0…1 — wynik ostatniego hits()

  function hits(x, y, slop) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
    const margin = slop > 0 && Number.isFinite(slop) ? slop : 0;
    // Najlepsze trafienie wewnątrz pasma (przy zgięciu pasma mogą na siebie zachodzić — wygrywa
    // to, w którym punkt leży bliżej kręgosłupa) i najbliższa krawędź sylwetki (dla zapasu).
    let insideS = -1;
    let insideD = Infinity;
    let gap = Infinity;
    let gapS = 0;
    for (let b = 0; b < bins; b += 1) {
      const s0 = b / bins;
      const s1 = (b + 1) / bins;
      placeCorners(b, s0, s1);
      if (solveQuad(x, y)) {
        const d = Math.abs(low[b] + solved[1] * (high[b] - low[b]));
        if (d < insideD) {
          insideD = d;
          insideS = s0 + solved[0] * (s1 - s0);
        }
      }
      if (insideS >= 0 || margin === 0) continue;
      // Poza pasmem: odległość od jego czterech krawędzi i położenie najbliższego punktu wzdłuż ciała.
      for (let edge = 0; edge < 4; edge += 1) {
        const a = 2 * edge;
        const c = (a + 2) % 8;
        const t = segmentParameter(x, y, corner[a], corner[a + 1], corner[c], corner[c + 1]);
        const ex = x - (corner[a] + (corner[c] - corner[a]) * t);
        const ey = y - (corner[a + 1] + (corner[c + 1] - corner[a + 1]) * t);
        const distance = Math.hypot(ex, ey);
        if (distance < gap) {
          gap = distance;
          // Krawędzie AB i CD biegną wzdłuż ciała (CD wstecz), BC i DA w poprzek, na końcach pasma.
          const u = edge === 0 ? t : edge === 1 ? 1 : edge === 2 ? 1 - t : 0;
          gapS = s0 + u * (s1 - s0);
        }
      }
    }
    if (insideS >= 0) {
      hitS = insideS;
      return true;
    }
    if (gap <= margin) {
      hitS = gapS;
      return true;
    }
    return false;
  }

  /**
   * Narożniki czworoboku pasma b w bieżącej pozie, pisane do `corner`. Pierwsze i ostatnie pasmo
   * sięga za koniec osi o grubość kreski — wzdłuż stycznej w tym końcu.
   */
  function placeCorners(b, s0, s1) {
    place(s0, low[b], spot);
    const reach0 = b === 0 ? endReach : 0;
    corner[0] = spot.x - spot.dirX * reach0;
    corner[1] = spot.y - spot.dirY * reach0;
    place(s0, high[b], spot);
    corner[6] = spot.x - spot.dirX * reach0;
    corner[7] = spot.y - spot.dirY * reach0;
    const reach1 = b === bins - 1 ? endReach : 0;
    place(s1, low[b], spot);
    corner[2] = spot.x + spot.dirX * reach1;
    corner[3] = spot.y + spot.dirY * reach1;
    place(s1, high[b], spot);
    corner[4] = spot.x + spot.dirX * reach1;
    corner[5] = spot.y + spot.dirY * reach1;
  }

  /**
   * Odwrotność odwzorowania dwuliniowego: czy punkt leży w czworoboku `corner`, a jeśli tak —
   * jego współrzędne (u wzdłuż ciała, v w poprzek, oba 0…1) w `solved`. Czworobok zgiętego
   * pasma nie jest równoległobokiem, więc to równanie kwadratowe względem v (postać stabilna
   * numerycznie: dla równoległoboku sprowadza się do liniowej).
   */
  function solveQuad(x, y) {
    const ax = corner[0];
    const ay = corner[1];
    const ex = corner[2] - ax;
    const ey = corner[3] - ay;
    const fx = corner[6] - ax;
    const fy = corner[7] - ay;
    const gx = ax - corner[2] + corner[4] - corner[6];
    const gy = ay - corner[3] + corner[5] - corner[7];
    const hx = x - ax;
    const hy = y - ay;
    const k2 = gx * fy - gy * fx;
    const k1 = ex * fy - ey * fx + hx * gy - hy * gx;
    const k0 = hx * ey - hy * ex;
    const discriminant = k1 * k1 - 4 * k0 * k2;
    if (!(discriminant >= 0)) return false;
    const q = -0.5 * (k1 + (k1 < 0 ? -1 : 1) * Math.sqrt(discriminant));
    return tryRoot(q / k2, ex, ey, fx, fy, gx, gy, hx, hy) || tryRoot(k0 / q, ex, ey, fx, fy, gx, gy, hx, hy);
  }

  function tryRoot(v, ex, ey, fx, fy, gx, gy, hx, hy) {
    if (!(v >= -EDGE && v <= 1 + EDGE)) return false;
    // u z tej współrzędnej, w której mianownik jest większy (druga może być bliska zera).
    const denominatorX = ex + gx * v;
    const denominatorY = ey + gy * v;
    const u =
      Math.abs(denominatorX) >= Math.abs(denominatorY) ? (hx - fx * v) / denominatorX : (hy - fy * v) / denominatorY;
    if (!(u >= -EDGE && u <= 1 + EDGE)) return false;
    solved[0] = Math.min(1, Math.max(0, u));
    solved[1] = Math.min(1, Math.max(0, v));
    return true;
  }

  function poke(x, y, slop) {
    if (!hits(x, y, slop)) return false;
    // Kręgosłup w miejscu trafienia (ta sama rysowana poza co sylwetka).
    place(hitS, 0, spot);
    const nearX = spot.x;
    const nearY = spot.y;
    // Odepchnięcie: od palca do kręgosłupa; stuknięcie dokładnie w oś — wzdłuż normalnej.
    let pushX = -spot.dirY;
    let pushY = spot.dirX;
    const distance = Math.hypot(nearX - x, nearY - y);
    if (distance > NEAR * axisLength) {
      pushX = (nearX - x) / distance;
      pushY = (nearY - y) / distance;
    }
    push[0] = pushX;
    push[1] = pushY;
    for (let i = 0; i < count; i += 1) {
      const s = i / segments;
      const along = (s - hitS) * axisLength;
      const kick = (kickSpeed * Math.exp(-(along * along) / (2 * spread * spread))) / masses[i];
      // Ściśnięcie: węzeł rusza w stronę miejsca dotknięcia. Węzeł bierzemy z tej samej rysowanej
      // pozy co miejsce dotknięcia, więc węzeł pod palcem leży dokładnie w nim. Stan fizyki
      // (chain.positions) jest przesunięty o niedogonioną część kroku, a ten okruch, rozdęty
      // do pełnej siły, rzucał w czasie falowania końcem ciała w bok, gdy palec trafiał za głowę
      // albo ogon (pomiar: prędkość w bok równa odepchnięciu).
      place(s, 0, spot);
      let squashX = nearX - spot.x;
      let squashY = nearY - spot.y;
      const share = options.squashShare / Math.max(Math.hypot(squashX, squashY), fade);
      squashX *= share;
      squashY *= share;
      // Tylko składowa w poprzek odepchnięcia (nagłówek: palec za końcem ciała).
      const onPush = squashX * pushX + squashY * pushY;
      velocities[2 * i] += kick * (pushX + squashX - onPush * pushX);
      velocities[2 * i + 1] += kick * (pushY + squashY - onPush * pushY);
    }
    return true;
  }

  return { hits, poke, push };
}

/** Parametr 0…1 punktu odcinka AB najbliższego punktowi P (odcinek zerowy — jego początek). */
function segmentParameter(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const length2 = dx * dx + dy * dy;
  if (!(length2 > 0)) return 0;
  const t = ((px - ax) * dx + (py - ay) * dy) / length2;
  return t < 0 ? 0 : t > 1 ? 1 : t;
}

/**
 * Pasma bez tuszu — przerwa w rysunku wzdłuż osi (np. głowa odsunięta od tułowia) albo końce osi
 * wydłużonej do minimalnej długości — dostają zasięg wpisany liniowo między najbliższe pasma
 * z tuszem, a na końcach zasięg skrajnego pasma z tuszem: sylwetka jest ciągła. Bez tuszu
 * w ogóle sylwetką jest sam kręgosłup.
 * @param {Float64Array} low najmniejsze d w paśmie (Infinity — pasmo bez tuszu), poprawiane w miejscu
 * @param {Float64Array} high największe d w paśmie, poprawiane w miejscu
 */
function fillGaps(low, high) {
  const bins = low.length;
  let previous = -1;
  for (let b = 0; b <= bins; b += 1) {
    if (b < bins && low[b] === Infinity) continue;
    if (b === bins && previous < 0) {
      low.fill(0);
      high.fill(0);
      return;
    }
    for (let k = previous + 1; k < b; k += 1) {
      const from = previous < 0 ? b : previous;
      const to = b < bins ? b : previous;
      const f = to === from ? 0 : (k - from) / (to - from);
      low[k] = low[from] + (low[to] - low[from]) * f;
      high[k] = high[from] + (high[to] - high[from]) * f;
    }
    previous = b;
  }
}
