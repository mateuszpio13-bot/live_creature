// Bufor póz lustra (E6-06, D-02). Pozy z silnika hosta przychodzą kilkanaście razy na sekundę, z nierównym
// opóźnieniem sieci, a gość rysuje w każdej klatce ekranu. Bufor odtwarza je z opóźnieniem — o delayMs
// za najszybszą dostawą — i interpoluje między sąsiednimi pozami, więc ruch jest równy mimo rozrzutu
// dostaw. Czas pozy to chwila klatki hosta (jego zegar strony); zegary obu stron mają inny początek, więc
// bufor mierzy ich przesunięcie: najmniejszą różnicę „przyjście − czas pozy” z ostatnich clockWindowMs —
// opóźnienie sieci tylko dokłada, więc minimum to najszybsza droga. Zmiana przesunięcia dochodzi płynnie
// (najwyżej clockSlew szybciej albo wolniej), a ponad resyncMs przeskakuje od razu. Gdy najnowsza poza
// już minęła (dostawa spóźniona — telefon na Wi-Fi miewa skoki po kilkaset ms — albo pozy przestały
// przychodzić), odtwarzanie staje na niej, bez zgadywania dalszego ruchu, a przesunięcie rośnie o brak:
// po dostawie ruch rusza z miejsca, w którym stanął, i dogania zegar krokiem clockSlew, zamiast przeskoczyć
// o całą lukę. Luka ponad resyncMs kończy się przejściem do bieżącej chwili. Zegar hosta cofnięty o ponad
// resyncMs (nowa strona hosta) zaczyna bufor od nowa.
// Czysta logika bez DOM (D-16): czas przyjścia i klatki podaje wołający; pozy siedzą w pierścieniu
// przydzielonym raz, a odczyt w klatce niczego nie tworzy (§4.4).

/**
 * @typedef {{ time: number, nodes: Float64Array, widths: Float64Array, open: number, lookX: number,
 *   lookY: number, frameX: number, frameY: number, frameWidth: number, frameHeight: number }} Sample
 *   poza w postaci do rysowania: węzły [x0, y0, …], grubość w węzłach, powieki, spojrzenie i kadr
 */

/** @param {number} count */
function createSample(count) {
  return {
    time: 0,
    nodes: new Float64Array(2 * count),
    widths: new Float64Array(count),
    open: 1,
    lookX: 0,
    lookY: 0,
    frameX: 0,
    frameY: 0,
    frameWidth: 1,
    frameHeight: 1,
  };
}

/**
 * @param {{ count: number, delayMs: number, clockWindowMs: number, clockSlew: number, resyncMs: number,
 *   capacity: number }} options liczba węzłów pozy i parametry z config.mirror
 * @returns {{
 *   push: (pose: import('../pose.js').Pose, arrivedAt: number) => boolean,
 *   sample: (now: number) => Sample | null,
 *   clear: () => void,
 *   size: () => number,
 * }} push — poza sprawdzona przez isPose (pose.js) i chwila jej przyjścia; false — nie nowsza niż
 *   najnowsza w buforze (powtórzona); sample — poza na chwilę now (ten sam zegar co arrivedAt), pisana
 *   zawsze w ten sam obiekt; null — bufor pusty albo poza bez zmian od poprzedniego odczytu (lustro nie
 *   musi przerysowywać); clear — od nowa; size — liczba póz w buforze
 */
export function createPoseBuffer({ count, delayMs, clockWindowMs, clockSlew, resyncMs, capacity }) {
  // Pozy w pierścieniu: najstarsza pod `first`, `size` kolejnych.
  const records = Array.from({ length: capacity }, () => createSample(count));
  let first = 0;
  let size = 0;
  const at = (index) => records[(first + index) % capacity];

  // Próbki zegara w osobnym pierścieniu: chwila przyjścia i różnica „przyjście − czas pozy”. Odtworzone
  // pozy wypadają z bufora, a próbki zostają przez całe okno.
  const arrivals = new Float64Array(capacity);
  const differences = new Float64Array(capacity);
  let clockFirst = 0;
  let clockSize = 0;
  let target = NaN; // najmniejsza różnica w oknie
  let offset = NaN; // przesunięcie, z którym bufor odtwarza (dochodzi do target)
  let lastNow = NaN;

  // Ostatni oddany wynik: pozy, między którymi leżał, i ułamek — ten sam znaczy „bez zmian”.
  const out = createSample(count);
  let shownFrom = NaN;
  let shownTo = NaN;
  let shownFraction = NaN;

  function clear() {
    first = 0;
    size = 0;
    clockFirst = 0;
    clockSize = 0;
    target = NaN;
    offset = NaN;
    lastNow = NaN;
    shownFrom = NaN;
    shownTo = NaN;
    shownFraction = NaN;
  }

  /** Najmniejsza różnica zegarów z próbek nie starszych niż okno od `now`. */
  function fastest(now) {
    let best = Infinity;
    for (let i = 0; i < clockSize; i += 1) {
      const k = (clockFirst + i) % capacity;
      if (arrivals[k] >= now - clockWindowMs && differences[k] < best) best = differences[k];
    }
    return best;
  }

  function push(pose, arrivedAt) {
    if (size > 0) {
      const newest = at(size - 1).time;
      if (pose.time <= newest) {
        // Powtórzona albo spóźniona poza — z wyjątkiem zegara cofniętego daleko: to nowa strona hosta.
        if (pose.time >= newest - resyncMs) return false;
        clear();
      }
    }
    // Pełny bufor oddaje najstarszą pozę — odtwarzanie i tak jest daleko za nią.
    if (size === capacity) {
      first = (first + 1) % capacity;
      size -= 1;
    }
    const record = at(size);
    size += 1;
    record.time = pose.time;
    record.nodes.set(pose.spine);
    record.widths.set(pose.girth);
    record.open = pose.open;
    record.lookX = pose.look[0];
    record.lookY = pose.look[1];
    record.frameX = pose.frame[0];
    record.frameY = pose.frame[1];
    record.frameWidth = pose.frame[2];
    record.frameHeight = pose.frame[3];

    if (clockSize === capacity) {
      clockFirst = (clockFirst + 1) % capacity;
      clockSize -= 1;
    }
    const k = (clockFirst + clockSize) % capacity;
    arrivals[k] = arrivedAt;
    differences[k] = arrivedAt - pose.time;
    clockSize += 1;
    target = fastest(arrivedAt);
    if (!Number.isFinite(offset) || Math.abs(target - offset) > resyncMs) offset = target;
    return true;
  }

  function sample(now) {
    if (size === 0) return null;
    // Przesunięcie dochodzi do najszybszej drogi płynnie: chwila odtwarzania biegnie najwyżej o clockSlew
    // szybciej albo wolniej niż zegar gościa.
    if (offset !== target && Number.isFinite(lastNow)) {
      const step = clockSlew * Math.max(0, now - lastNow);
      offset += Math.max(-step, Math.min(step, target - offset));
    }
    lastNow = now;
    let playback = now - offset - delayMs;
    // Niedobór: najnowsza poza już minęła — odtwarzanie staje na niej, a przesunięcie rośnie o brak.
    const newest = at(size - 1).time;
    if (playback > newest) {
      offset += playback - newest;
      playback = newest;
    }

    // Ostatnia poza nie późniejsza niż chwila odtwarzania; przed najstarszą — najstarsza.
    let index = 0;
    while (index + 1 < size && at(index + 1).time <= playback) index += 1;
    // Starszych już nie trzeba: chwila odtwarzania nie cofa się (poza przeskokiem zegara, który i tak
    // pokazuje wtedy najstarszą zachowaną).
    if (index > 0) {
      first = (first + index) % capacity;
      size -= index;
    }
    const from = at(0);
    const to = size > 1 ? at(1) : from;
    const fraction = to === from || playback <= from.time ? 0 : (playback - from.time) / (to.time - from.time);
    if (from.time === shownFrom && to.time === shownTo && fraction === shownFraction) return null;
    shownFrom = from.time;
    shownTo = to.time;
    shownFraction = fraction;

    // Interpolacja liniowa między sąsiednimi pozami; kadr skokiem — z pozy, która już nastała.
    out.time = from.time + (to.time - from.time) * fraction;
    for (let i = 0; i < out.nodes.length; i += 1) out.nodes[i] = from.nodes[i] + (to.nodes[i] - from.nodes[i]) * fraction;
    for (let i = 0; i < out.widths.length; i += 1) out.widths[i] = from.widths[i] + (to.widths[i] - from.widths[i]) * fraction;
    out.open = from.open + (to.open - from.open) * fraction;
    out.lookX = from.lookX + (to.lookX - from.lookX) * fraction;
    out.lookY = from.lookY + (to.lookY - from.lookY) * fraction;
    out.frameX = from.frameX;
    out.frameY = from.frameY;
    out.frameWidth = from.frameWidth;
    out.frameHeight = from.frameHeight;
    return out;
  }

  return { push, sample, clear, size: () => size };
}
