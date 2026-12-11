// Ślad ciała stworka (E6-07, D-21): środek kręgosłupa w ostatnich narysowanych klatkach. Gość szturcha
// stworka w lustrze, które pokazuje go z opóźnieniem bufora i sieci (render/pose-buffer.js), a stworek
// w marszu czy w ślizgu przechodzi w tym czasie kawałek drogi. Punkt szturchnięcia przesunięty o drogę
// środka ciała od chwili pozy, którą gość widział, trafia w to miejsce ciała, które gość dotknął —
// zamiast w puste miejsce, z którego stworek już odszedł. Środek ciała, a nie kotwica: gość widzi ciało,
// które dogania kotwicę z opóźnieniem (ruszanie, ślizg po szturchnięciu).

/**
 * @param {number} capacity najwięcej zapamiętanych klatek — starsze wypadają
 * @returns {{
 *   record: (time: number, nodes: ArrayLike<number>) => void,
 *   shiftSince: (time: number) => { x: number, y: number },
 * }} record — klatka: jej czas (ms, zegar strony) i węzły kręgosłupa [x0, y0, …]; shiftSince — droga środka
 *   ciała od chwili `time` do ostatniej klatki (chwila starsza niż ślad — od najstarszej klatki, nowsza niż
 *   ostatnia albo nieskończona — zero)
 */
export function createBodyTrail(capacity) {
  if (!Number.isInteger(capacity) || capacity < 2) throw new TypeError('Ślad ciała potrzebuje co najmniej 2 klatek.');
  const times = new Float64Array(capacity);
  const xs = new Float64Array(capacity);
  const ys = new Float64Array(capacity);
  let first = 0; // indeks najstarszej klatki w pierścieniu
  let size = 0;
  const slot = (k) => (first + k) % capacity;

  return {
    record(time, nodes) {
      let sumX = 0;
      let sumY = 0;
      for (let i = 0; i < nodes.length; i += 2) {
        sumX += nodes[i];
        sumY += nodes[i + 1];
      }
      const count = nodes.length / 2;
      const x = sumX / count;
      const y = sumY / count;
      // Wartość nieskończona w łańcuchu (naprawiana przez rig) nie może zepsuć przesunięć kolejnych szturchnięć.
      if (!Number.isFinite(time) || !Number.isFinite(x) || !Number.isFinite(y)) return;
      // Czas klatek tylko rośnie; gdyby jednak się cofnął, ślad zaczyna się od nowa — wyszukiwanie w nim
      // wymaga kolejności.
      if (size > 0 && time < times[slot(size - 1)]) size = 0;
      let k;
      if (size > 0 && time === times[slot(size - 1)]) {
        k = slot(size - 1);
      } else if (size < capacity) {
        k = slot(size);
        size += 1;
      } else {
        k = first;
        first = (first + 1) % capacity;
      }
      times[k] = time;
      xs[k] = x;
      ys[k] = y;
    },

    shiftSince(time) {
      if (size === 0 || !Number.isFinite(time)) return { x: 0, y: 0 };
      const last = slot(size - 1);
      if (time >= times[last]) return { x: 0, y: 0 };
      let fromX = xs[first];
      let fromY = ys[first];
      if (time > times[first]) {
        // Ostatnia klatka nie później niż `time` (wyszukiwanie połówkowe), a między nią i następną — liniowo.
        let low = 0;
        let high = size - 1;
        while (high - low > 1) {
          const mid = (low + high) >> 1;
          if (times[slot(mid)] <= time) low = mid;
          else high = mid;
        }
        const a = slot(low);
        const b = slot(high);
        const f = (time - times[a]) / (times[b] - times[a]);
        fromX = xs[a] + (xs[b] - xs[a]) * f;
        fromY = ys[a] + (ys[b] - ys[a]) * f;
      }
      return { x: xs[last] - fromX, y: ys[last] - fromY };
    },
  };
}
