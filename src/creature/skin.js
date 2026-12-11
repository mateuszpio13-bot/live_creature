// Skóra stworka (E6-06): rysunek przypięty do kręgosłupa (D-13) i jego deformacja. Każdy punkt kreski
// ma przypięcie (s, d) z parsera — położenie wzdłuż osi i odsunięcie w poprzek — a w pozie leży na
// gładkiej krzywej Hermite'a (Catmulla-Roma) przez węzły kręgosłupa, odsunięty w poprzek o d wzdłuż
// ciągłej normalnej (E5-02), razy grubość ciała w tym miejscu. Na prostym, spoczynkowym kręgosłupie
// krzywa jest dokładnie prostą, a przy grubości 1 poza odtwarza rysunek co do punktu.
// Skóra nie zna fizyki: węzły i grubość pisze jej właściciel — rig u hosta (stan fizyki, squash &
// stretch, oddech i mnożnik trybu) albo lustro u gościa (poza z silnika hosta, D-02) — więc obie strony
// deformują rysunek tą samą funkcją. Bez DOM (D-16), bez alokacji w klatce: zdeformowane kreski są
// pisane w miejsce prealokowanych tablic (§4.4).

/**
 * @param {{
 *   spine: ReadonlyArray<number>,
 *   axis: { dirX: number, dirY: number },
 *   strokes: ReadonlyArray<{ id: number, lineWidth: number, points: ReadonlyArray<number>, pins: ReadonlyArray<number> }>,
 * }} description opis postaci (parser): węzły spoczynkowe kręgosłupa [x0, y0, …] od głowy — ich liczba
 *   to liczba węzłów skóry — kierunek osi (zapasowa styczna) i kreski z przypięciami [s0, d0, …]
 * @returns {{
 *   nodes: Float64Array,
 *   widths: Float64Array,
 *   strokes: Array<{ id: number, lineWidth: number, points: Float64Array }>,
 *   pose: () => void,
 *   locate: (s: number, d: number, target: { x: number, y: number, dirX?: number, dirY?: number }) => void,
 * }} nodes — węzły [x0, y0, …], z których liczy się poza (na starcie spoczynkowe), i widths — grubość
 *   ciała w każdym węźle, mnożnik odsunięcia w poprzek (na starcie 1): pisze je właściciel przed pose
 *   i locate; strokes — zdeformowane kreski w kolejności rysowania (points aktualizuje pose(), kształt
 *   jak w drawStrokes: { points, lineWidth } bez danych fizyki); locate — punkt (s, d) na bieżącej pozie
 *   i jednostkowa styczna kręgosłupa w tym miejscu (dirX, dirY — kierunek głowa→ogon), pisane do target
 */
export function createSkin({ spine, axis, strokes: described }) {
  const count = spine.length / 2;
  const segments = count - 1;
  const nodes = Float64Array.from(spine);
  const widths = new Float64Array(count).fill(1);

  // Prywatne przypięcia obok publicznych kresek: renderer dostaje dokładnie kształt, który
  // rysuje drawStrokes ({ points, lineWidth }), bez danych fizyki.
  const pinned = described.map(({ pins }) => pins);
  const strokes = described.map(({ id, lineWidth, points }) => ({
    id,
    lineWidth,
    points: Float64Array.from(points),
  }));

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
    const p = nodes;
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
    const p = nodes;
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
      tx = axis.dirX;
      ty = axis.dirY;
    }
    // Odsunięcie w poprzek osi razy grubość ciała w tym miejscu (squash & stretch i oddychanie),
    // liniowo między węzłami; w chwili ożywienia skala to dokładnie 1, więc pierwsza poza
    // odtwarza rysunek co do punktu.
    const across = d * (widths[j] + (widths[j + 1] - widths[j]) * f);
    placedX = cx - ty * across;
    placedY = cy + tx * across;
    placedDirX = tx;
    placedDirY = ty;
  }

  /** Przelicza zdeformowane punkty kresek z bieżących węzłów i grubości (raz na klatkę). */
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
   * Punkt (s, d) na bieżącej pozie (np. środek oka) pisany do target — bez alokacji. Razem
   * z położeniem zapisuje jednostkową styczną kręgosłupa w tym miejscu (dirX, dirY — kierunek
   * głowa→ogon): po niej widać, jak ta część ciała jest teraz obrócona (E5-07: powieki obracają
   * się razem z głową).
   * @param {number} s położenie wzdłuż osi 0…1
   * @param {number} d odsunięcie w poprzek
   * @param {{ x: number, y: number, dirX?: number, dirY?: number }} target
   */
  function locate(s, d, target) {
    placePoint(s, d);
    target.x = placedX;
    target.y = placedY;
    target.dirX = placedDirX;
    target.dirY = placedDirY;
  }

  return { nodes, widths, strokes, pose, locate };
}
