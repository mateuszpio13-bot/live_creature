// Podążanie (K-4, E6-03): stworek idzie za punktem wskazanym kursorem albo palcem — wejście 'point'
// (K-3 input: { x, y } w jednostkach rysunku). Idzie wspólnym chodem stworka (animation/walk.js)
// i staje, gdy punkt jest reachAxes od środka jego osi: kursor zostaje przy końcu ciała, nie
// w środku stworka. Rusza znowu, gdy punkt odejdzie dalej o startAxes, więc drobne ruchy ręki nie
// każą mu dreptać w miejscu. Dopóki jest wejście, oczy patrzą na punkt (lookAt, E5-07).
// Gdy wejście znika (kursor zszedł ze sceny, palec się podniósł), stworek dochodzi do ostatniego
// punktu i stoi ze wzrokiem wolnym — stuknięcie znaczy „chodź tu”. Punkt poza zasięgiem kotwicy
// (za brzegiem jej zakresu): stworek idzie, ile może, i stamtąd patrzy. Punkt, który podszedł
// bliżej niż reachAxes w czasie marszu: stworek staje od razu, zamiast sunąć dalej samym tarciem.
// Odruchy wygrywają (K-4): obca siła (szturchnięcie, odbicie od brzegu) w marszu, w wybiegu po
// dojściu albo na postoju — ster puszczony, czekanie, aż stworek stanie; potem znowu za punktem.
// Tak samo po wejściu w tryb, gdy stworek jeszcze sunie. Własny wybieg po dojściu nie czeka:
// punkt, który odszedł, rusza stworka od razu.
// Bez alokacji w kroku (§4.4), bez DOM (D-16); parametry w grupie follower, chód w grupie walk (§4.5).

import { createWalk } from '../walk.js';

// Stany podążania.
const STAND = 0; // stoi (albo kończy własny wybieg po dojściu)
const WALK = 1; // idzie do punktu — bieżącego albo ostatniego wskazanego
const DRIFT = 2; // ślizg z obcej siły: ster puszczony, czekanie na zatrzymanie

/** @type {import('../behavior-manager.js').Behavior} */
export const FOLLOWER = Object.freeze({
  name: 'follower',
  create(body, config) {
    const { axis, anchor } = body;
    const settings = config.follower;
    const unit = axis.length;
    const walk = createWalk(body, config, settings.speedAxes);
    const reach = settings.reachAxes * unit;
    const restart = (settings.reachAxes + settings.startAxes) * unit;
    // Środek osi z rysunku: ten punkt stworka idzie do wskazanego miejsca (przesunięty o kotwicę).
    const midX = (axis.headX + axis.tailX) / 2;
    const midY = (axis.headY + axis.tailY) / 2;

    let state = STAND;
    let timer = 0; // czas czekania na zatrzymanie (s)
    let pointX = 0; // bieżący albo ostatni wskazany punkt (jednostki rysunku)
    let pointY = 0;
    let watching = false; // wzrok na punkcie (lookAt), a nie wolny
    let coasting = false; // na postoju kotwica sunie własnym wybiegiem po dojściu, nie obcą siłą

    /** Odległość punktu od środka osi stworka w jego bieżącym miejscu. */
    function gap() {
      return Math.hypot(pointX - midX - anchor.offsetX(), pointY - midY - anchor.offsetY());
    }

    /**
     * Cel kotwicy: środek osi staje reach przed punktem, na linii od stworka do punktu. False, gdy
     * punkt jest bliżej niż reach — celu wtedy nie ma.
     */
    function aim() {
      const dx = pointX - midX - anchor.offsetX();
      const dy = pointY - midY - anchor.offsetY();
      const distance = Math.hypot(dx, dy);
      if (distance <= reach) return false;
      const share = (distance - reach) / distance;
      walk.aim(anchor.offsetX() + dx * share, anchor.offsetY() + dy * share);
      return true;
    }

    /**
     * Postój. Ślizg, który trwa w chwili zatrzymania, jest własny: wybieg po dojściu albo — po
     * bezpieczniku czekania — ślizg, którego stworek nie doczekał się końca.
     */
    function stand() {
      state = STAND;
      walk.release();
      coasting = anchor.moving();
    }

    function drift() {
      state = DRIFT;
      timer = config.walk.driftMaxS;
      walk.release();
      coasting = false;
      body.lookAhead();
      watching = false;
    }

    const self = {
      sway: 1,
      breath: 1,
      girth: null,
      enter() {
        walk.start();
        watching = false;
        // Stworek jeszcze sunie (szturchnięty albo w marszu poprzedniego trybu)? Ten ślizg nie jest
        // własnym wybiegiem, więc pierwszy krok postoju każe mu najpierw zgasnąć.
        coasting = false;
        state = STAND;
        self.sway = walk.level();
      },
      update(dt, weight) {
        if (!(dt > 0)) return;
        // Obca zmiana prędkości kotwicy od poprzedniego kroku: ster ustępuje, zamiast kasować ślizg.
        if (walk.yielded()) drift();
        const point = body.input('point');
        const live = point !== null && Number.isFinite(point.x) && Number.isFinite(point.y);
        if (live) {
          pointX = point.x;
          pointY = point.y;
        }
        if (state === DRIFT) {
          timer -= dt;
          if (!anchor.moving() || timer <= 0) stand();
        } else if (state === STAND) {
          // Ślizg, który nie jest własnym wybiegiem: szturchnięcie na postoju — niech zgaśnie.
          if (!anchor.moving()) coasting = false;
          else if (!coasting) drift();
        }
        // Rusza, gdy punkt odszedł dalej niż reach + start i jest dokąd iść (punkt za brzegiem
        // zakresu, do którego stworek już doszedł, nie każe mu ruszać co krok).
        if (state === STAND && live && gap() > restart) {
          aim();
          if (walk.approach() > walk.arrive) {
            state = WALK;
            coasting = false;
            walk.start();
          }
        }
        if (state === WALK) {
          // Cel w każdym kroku z bieżącego punktu albo — bez wejścia — z ostatniego wskazanego.
          if (aim()) {
            if (walk.approach() <= walk.arrive) stand();
            else walk.drive(dt, weight);
          } else if (anchor.moving()) {
            // Punkt podszedł bliżej niż reach: stworek staje od razu, z przyspieszeniem steru
            // (droga ok. v²/(2·accel)). Hamulec dojścia (v²/(2·brake)) albo sam ślizg (v/μ) niosłyby
            // go kilka razy dalej — przez punkt.
            walk.halt(dt);
          } else stand();
        }
        // Po dojściu stworek kończy wybieg sam, ale ster go pilnuje: szturchnięcie w tym czasie to
        // obca siła, a własny wybieg nie wstrzymuje kolejnego marszu.
        if (state === STAND && coasting) walk.coast(dt);
        if (state !== DRIFT) {
          if (live || state === WALK) {
            body.lookAt(pointX, pointY);
            watching = true;
          } else if (watching) {
            body.lookAhead();
            watching = false;
          }
        }
        // Falowanie przycicha z prędkością stworka: w marszu rytm kroków czyta się wyraźniej.
        self.sway = walk.level();
      },
      exit() {
        walk.release();
      },
    };

    return self;
  },
});
