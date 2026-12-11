// Odkrywca (K-4, E6-02): stworek sam zwiedza scenę. Cykl: odpoczynek (wzrok wolny — zerknięcia
// i patrzenie za ruchem jak w spoczynku) → rozglądanie się (spojrzenie na jedno–dwa miejsca, do
// których mógłby pójść) → marsz do ostatniego z nich → odpoczynek.
// Idzie wspólnym chodem stworka (animation/walk.js, E6-03): ster ruchomej kotwicy (D-20) z rytmem
// kroków, kołysaniem i hamowaniem przed celem, w granicach sceny z odstępem od brzegu. Tu jest tylko
// to, dokąd i kiedy iść.
// Odruchy wygrywają (K-4): szturchnięcie przesuwające dodaje kotwicy prędkość, której ster się nie
// spodziewał — odkrywca puszcza wtedy ster (nie kasuje ślizgu), czeka, aż stworek stanie, i zaczyna
// od nowa: odpoczynek, rozglądanie się, nowy cel. Scena za mała na wyprawę (stworek wypełnia ją
// całą) — odkrywca tylko odpoczywa i patrzy po swojemu.
// Bez alokacji w kroku (§4.4), bez DOM (D-16); parametry w grupie explorer, chód w grupie walk (§4.5).

import { createWalk } from '../walk.js';

// Stany odkrywcy.
const REST = 0; // odpoczynek, wzrok wolny
const SCOUT = 1; // rozglądanie się: spojrzenie na możliwy cel
const WALK = 2; // marsz do celu
const DRIFT = 3; // ślizg z obcej siły (szturchnięcie): ster puszczony, czekanie na zatrzymanie

/** @type {import('../behavior-manager.js').Behavior} */
export const EXPLORER = Object.freeze({
  name: 'explorer',
  create(body, config) {
    const { chain, axis, anchor } = body;
    const settings = config.explorer;
    const unit = axis.length;
    const walk = createWalk(body, config, settings.speedAxes);
    const { range } = walk;

    let state = REST;
    let timer = 0; // czas do końca odpoczynku, spojrzenia albo czekania (s)
    let looks = 0; // spojrzenia rozglądania, które jeszcze zostały
    let walked = 0; // czas bieżącego marszu (s)
    let tripLimit = 0; // bezpiecznik marszu (s)

    /** Losuje cel wyprawy (walk.aim); false — scena za ciasna na wyprawę. */
    function pickTarget() {
      walk.measure();
      const { lowX, highX, lowY, highY } = range;
      const fromX = anchor.offsetX();
      const fromY = anchor.offsetY();
      const minTrip = settings.minTripAxes * unit;
      const maxTrip = settings.maxTripAxes * unit;
      let best = 0;
      let bestX = 0;
      let bestY = 0;
      for (let i = 0; i < settings.targetTries; i += 1) {
        let x = lowX + body.random() * (highX - lowX);
        let y = lowY + body.random() * (highY - lowY);
        let distance = Math.hypot(x - fromX, y - fromY);
        // Za daleko: cel na tej samej linii, bliżej (stworek idzie w tę stronę, ale krócej).
        if (distance > maxTrip) {
          x = clamp(fromX + ((x - fromX) * maxTrip) / distance, lowX, highX);
          y = clamp(fromY + ((y - fromY) * maxTrip) / distance, lowY, highY);
          distance = Math.hypot(x - fromX, y - fromY);
        }
        if (distance >= minTrip) {
          walk.aim(x, y);
          return true;
        }
        if (distance > best) {
          best = distance;
          bestX = x;
          bestY = y;
        }
      }
      if (best < settings.tightTripAxes * unit) return false;
      walk.aim(bestX, bestY);
      return true;
    }

    function randomBetween(low, high) {
      return low + body.random() * (high - low);
    }

    function rest(duration) {
      state = REST;
      timer = duration;
      walk.release();
      body.lookAhead();
    }

    function scout() {
      // Scena za ciasna: stworek dalej odpoczywa i spróbuje znowu po kolejnym odpoczynku.
      if (!pickTarget()) {
        rest(randomBetween(settings.restMinS, settings.restMaxS));
        return;
      }
      state = SCOUT;
      looks = Math.floor(body.random() * settings.scoutMaxLooks);
      timer = randomBetween(settings.scoutMinHoldS, settings.scoutMaxHoldS);
      lookAtTarget();
    }

    function drift() {
      state = DRIFT;
      timer = config.walk.driftMaxS;
      walk.release();
      body.lookAhead();
    }

    function startWalk() {
      state = WALK;
      walked = 0;
      walk.start();
      const distance = Math.hypot(walk.targetX() - anchor.offsetX(), walk.targetY() - anchor.offsetY());
      tripLimit = (settings.tripTimeFactor * distance) / walk.speed + settings.tripTimeExtraS;
    }

    /** Spojrzenie na cel: tam, gdzie będzie głowa (węzeł 0), gdy kotwica do niego dojdzie. */
    function lookAtTarget() {
      body.lookAt(
        chain.positions[0] + walk.targetX() - anchor.offsetX(),
        chain.positions[1] + walk.targetY() - anchor.offsetY(),
      );
    }

    function march(dt, weight) {
      const distance = walk.approach();
      walked += dt;
      if (distance <= walk.arrive || walked > tripLimit) {
        rest(randomBetween(settings.restMinS, settings.restMaxS));
        return;
      }
      walk.drive(dt, weight);
      lookAtTarget();
    }

    const self = {
      sway: 1,
      breath: 1,
      girth: null,
      enter() {
        walk.start();
        rest(settings.firstRestS);
        self.sway = walk.level();
      },
      update(dt, weight) {
        if (!(dt > 0)) return;
        // Obca zmiana prędkości kotwicy od poprzedniego kroku: szturchnięcie, odbicie od brzegu albo
        // przycięcie do mniejszej sceny. Ster ustępuje, zamiast kasować ślizg.
        if (walk.yielded()) drift();
        timer -= dt;
        if (state === REST) {
          if (timer <= 0) scout();
        } else if (state === SCOUT) {
          if (timer > 0) {
            lookAtTarget();
          } else if (looks > 0) {
            looks -= 1;
            // Nowe spojrzenie; w ciasnej scenie, gdy nie ma innego miejsca, zostaje poprzednie.
            pickTarget();
            timer = randomBetween(settings.scoutMinHoldS, settings.scoutMaxHoldS);
            lookAtTarget();
          } else if (anchor.moving()) {
            // Stworek jeszcze sunie (szturchnięty w czasie rozglądania się): najpierw niech stanie.
            drift();
          } else {
            startWalk();
          }
        } else if (state === DRIFT) {
          if (!anchor.moving() || timer <= 0) rest(randomBetween(settings.restMinS, settings.restMaxS));
        }
        if (state === WALK) march(dt, weight);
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

function clamp(value, low, high) {
  return value < low ? low : value > high ? high : value;
}
