// Poza stworka dla lustra u gościa (E6-06, D-02, K-3 wersja 5): to, co silnik hosta oddaje kilkanaście
// razy na sekundę, a lustro gościa rysuje — węzły kręgosłupa, grubość ciała w węzłach, otwarcie powiek,
// spojrzenie i kadr (widoczna scena hosta w jednostkach rysunku), z czasem klatki hosta. Zwykły obiekt
// z tablicami liczb, gotowy do JSON (K-2), zaokrąglony do precyzji, której oko nie odróżni: wiadomość
// ma wtedy ok. 300 bajtów zamiast ponad 700. Czysta logika bez DOM (D-16).

// Precyzja: współrzędne jak w K-1 (0,1 jednostki rysunku), grubość do 0,0001 — mnoży odsunięcie tuszu
// od osi, do kilkuset jednostek, więc 0,001 przesuwałoby brzeg tuszu o ćwierć jednostki — powieki
// i wzrok do 0,001, czas do 0,1 ms.
const COORDINATE = 10;
const GIRTH = 10_000;
const FRACTION = 1000;
const TIME = 10;
const round = (value, scale) => Math.round(value * scale) / scale;

/**
 * @typedef {{ time: number, spine: number[], girth: number[], open: number, look: number[], frame: number[] }} Pose
 *   time — chwila klatki hosta w ms (jego zegar strony, performance.now); spine — węzły kręgosłupa
 *   [x0, y0, …] od głowy w jednostkach rysunku; girth — grubość ciała w każdym węźle (mnożnik odsunięcia
 *   tuszu od osi, 1 — jak w rysunku); open — otwarcie powiek 0…1 (wspólne dla oczu); look — spojrzenie
 *   [x, y], wektor w kole jednostkowym (gaze.js); frame — kadr [x, y, szerokość, wysokość]: widoczna
 *   scena hosta w jednostkach rysunku
 */

/**
 * Poza do wysłania (host): nowy obiekt z zaokrąglonymi liczbami.
 * @param {{ time: number, nodes: ArrayLike<number>, widths: ArrayLike<number>, open: number, lookX: number,
 *   lookY: number, frame: { x: number, y: number, width: number, height: number } }} state
 * @returns {Pose}
 */
export function capturePose({ time, nodes, widths, open, lookX, lookY, frame }) {
  return {
    time: round(time, TIME),
    spine: Array.from(nodes, (value) => round(value, COORDINATE)),
    girth: Array.from(widths, (value) => round(value, GIRTH)),
    open: round(open, FRACTION),
    look: [round(lookX, FRACTION), round(lookY, FRACTION)],
    frame: [
      round(frame.x, COORDINATE),
      round(frame.y, COORDINATE),
      round(frame.width, COORDINATE),
      round(frame.height, COORDINATE),
    ],
  };
}

/** Tablica `length` skończonych liczb w [low, high]. Pętla po indeksach: dziura w tablicy też jest błędem. */
function numbers(value, length, low, high) {
  if (!Array.isArray(value) || value.length !== length) return false;
  for (let i = 0; i < length; i += 1) {
    const item = value[i];
    if (!(typeof item === 'number' && item >= low && item <= high)) return false;
  }
  return true;
}

/**
 * Czy wartość to poza dla stworka o `count` węzłach (lustro, D-02). Dane z sieci sprawdzane przed
 * rysowaniem: wartość nieskończona zatrułaby pozę, a zła długość pomieszałaby węzły.
 * @param {unknown} pose
 * @param {number} count liczba węzłów kręgosłupa lustra (ze szkieletu hosta)
 * @returns {pose is Pose}
 */
export function isPose(pose, count) {
  if (typeof pose !== 'object' || pose === null) return false;
  const { time, spine, girth, open, look, frame } = pose;
  return (
    Number.isFinite(time) &&
    numbers(spine, 2 * count, -Number.MAX_VALUE, Number.MAX_VALUE) &&
    numbers(girth, count, Number.MIN_VALUE, Number.MAX_VALUE) &&
    typeof open === 'number' &&
    open >= 0 &&
    open <= 1 &&
    numbers(look, 2, -1, 1) &&
    numbers(frame, 4, -Number.MAX_VALUE, Number.MAX_VALUE) &&
    frame[2] > 0 &&
    frame[3] > 0
  );
}
