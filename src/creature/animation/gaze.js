// Wzrok stworka (E5-07): dokąd patrzą oczy. Stan to jeden wektor w kole jednostkowym, w układzie
// rysunku (x w prawo, y w dół): (0, 0) — na wprost, długość 1 — pełne wychylenie źrenicy. Oczy
// (blinking.js) zamieniają go na przesunięcie źrenicy albo narysowanego oka.
// Źródła spojrzenia, od najważniejszego:
//   1. wskazany punkt (zachowania z E6, np. kursor hosta) — oczy patrzą na niego, póki jest;
//   2. ruch głowy — przy szybszym ruchu oczy zwracają się tam, dokąd głowa leci;
//   3. zerknięcia w spoczynku — co losowy czas spojrzenie ucieka w losową stronę, chwilę tam
//      zostaje i wraca na wprost; bez nich nieruchome oczy wyglądają jak namalowane.
// Spojrzenie nie skacze do celu, tylko dogania go w ułamku sekundy (szybko jak sakada, ale gładko),
// niezależnie od częstotliwości klatek. Źródło losowości jest wstrzykiwane (testy deterministyczne).
// Czysta logika bez DOM (D-16), bez alokacji w kroku (§4.4); wartości parametrów są
// w creature-config.js (§4.5).

/**
 * @param {{ responseS: number, glanceMinGapS: number, glanceMaxGapS: number, glanceMinReach: number,
 *   glanceMinHoldS: number, glanceMaxHoldS: number, followMinSpeedAxes: number,
 *   followFullSpeedAxes: number, targetReachAxes: number }} options parametry z config.gaze
 * @param {{ random?: () => number }} [sources] źródło losowości zerknięć
 * @returns {{
 *   x: number,
 *   y: number,
 *   update: (dt: number, motionX: number, motionY: number, hasTarget: boolean, targetX: number, targetY: number) => void,
 * }} x, y — bieżące spojrzenie (nadpisywane w miejscu); update — krok o dt sekund: motion to prędkość
 *   głowy w długościach osi na sekundę, target — położenie wskazanego punktu względem oczu
 *   w długościach osi (brane pod uwagę, gdy hasTarget)
 */
export function createGaze(options, { random = Math.random } = {}) {
  const { responseS, glanceMinGapS, glanceMaxGapS, glanceMinReach, glanceMinHoldS, glanceMaxHoldS } = options;
  const { followMinSpeedAxes, followFullSpeedAxes, targetReachAxes } = options;

  const nextGap = () => glanceMinGapS + random() * (glanceMaxGapS - glanceMinGapS);
  let clock = 0;
  let glanceX = 0;
  let glanceY = 0;
  let glancing = false;
  let nextChange = nextGap(); // chwila następnego zerknięcia albo końca bieżącego

  const gaze = {
    x: 0,
    y: 0,
    update(dt, motionX, motionY, hasTarget, targetX, targetY) {
      clock += dt;
      // Zerknięcia płyną swoim rytmem także wtedy, gdy ważniejsze źródło je przesłania.
      if (clock >= nextChange) {
        if (glancing) {
          glancing = false;
          glanceX = 0;
          glanceY = 0;
          nextChange = clock + nextGap();
        } else {
          glancing = true;
          const angle = 2 * Math.PI * random();
          const reach = glanceMinReach + random() * (1 - glanceMinReach);
          glanceX = Math.cos(angle) * reach;
          glanceY = Math.sin(angle) * reach;
          nextChange = clock + glanceMinHoldS + random() * (glanceMaxHoldS - glanceMinHoldS);
        }
      }

      let wantX = glanceX;
      let wantY = glanceY;
      if (hasTarget) {
        // Punkt dalej niż targetReachAxes daje pełne wychylenie; bliższy — proporcjonalne.
        wantX = targetX / targetReachAxes;
        wantY = targetY / targetReachAxes;
      } else {
        const speed = Math.hypot(motionX, motionY);
        if (speed > followMinSpeedAxes) {
          // Od progu do pełnej prędkości wzrok płynnie przechodzi z zerknięcia na kierunek ruchu.
          const pull = Math.min(1, (speed - followMinSpeedAxes) / (followFullSpeedAxes - followMinSpeedAxes));
          wantX += ((motionX / speed) - wantX) * pull;
          wantY += ((motionY / speed) - wantY) * pull;
        }
      }
      // Wejście z wartością nieskończoną albo NaN (błędny cel albo prędkość) nie może wejść do
      // stanu — zostałoby w nim na zawsze, bo spojrzenie dogania cel krokami.
      if (!Number.isFinite(wantX) || !Number.isFinite(wantY)) {
        wantX = glanceX;
        wantY = glanceY;
      }
      const want = Math.hypot(wantX, wantY);
      if (want > 1) {
        wantX /= want;
        wantY /= want;
      }

      // Doganianie celu: wykładniczo, więc wynik nie zależy od podziału czasu na klatki.
      const follow = 1 - Math.exp(-dt / responseS);
      gaze.x += (wantX - gaze.x) * follow;
      gaze.y += (wantY - gaze.y) * follow;
    },
  };
  return gaze;
}
