// Chód stworka (E6-03, wydzielony z odkrywcy z E6-02): wspólny dla trybów, które prowadzą stworka po
// scenie — odkrywcy i podążania. Tryb wybiera cel, czyli przesunięcie ruchomej kotwicy (D-20), a chód
// dochodzi do niego w każdym trybie tak samo: tryb nie przestawia ciała, tylko w każdym kroku dodaje
// kotwicy małe kopnięcie, a ciało dogania ją na sprężynach — galaretowate wychylenie przy ruszaniu
// i hamowaniu daje fizyka. Marsz ma rytm kroków: prędkość pulsuje, a ciało kołysze się lekko
// w poprzek kierunku marszu, w tempie życia stworka (tempo.js: mały drepcze, duży kroczy). Przed celem
// stworek hamuje tak, że rozpędu starcza dokładnie do celu, więc nie przestrzeliwuje. Tryb może też
// zatrzymać stworka od razu (halt): ster kasuje ślizg z pełnym przyspieszeniem, a ciało na sprężynach
// przechyla się do przodu jak przy wyhamowaniu w miejscu.
// Cel leży w zakresie kotwicy (anchor.limits — widoczna scena z zapasem od brzegu) z odstępem od
// granic i jest przycinany w każdym kroku do bieżących granic: zmiana rozmiaru sceny nie zostawi celu
// za ścianą, a stworek nie uderza w brzeg.
// Odruchy wygrywają (K-4): szturchnięcie, odbicie od brzegu albo przycięcie do mniejszej sceny dają
// kotwicy prędkość, której ster się nie spodziewał — yielded() mówi o tym trybowi, a tryb puszcza
// wtedy ster, zamiast kasować ślizg. Po dojściu ster może pilnować swobodnego wygasania ślizgu
// (coast): obca siła w tym czasie też wyjdzie w yielded(), a własny wybieg nie wstrzymuje kolejnego
// marszu. Falowanie przycicha z prędkością stworka: w marszu rytm kroków czyta się wyraźniej (level).
// Moduł ma stan jednego stworka i jednego trybu — każdy tryb tworzy własny chód (createWalk w create).
// Bez alokacji w kroku (§4.4), bez DOM (D-16); parametry w grupie walk, prędkość w grupie trybu (§4.5).

import { lifeTempo } from './tempo.js';

const TAU = 2 * Math.PI;

/**
 * @param {import('./behavior-manager.js').BehaviorBody} body kontekst ciała trybu (K-4): łańcuch,
 *   oś, kotwica
 * @param {typeof import('../creature-config.js').CREATURE_CONFIG} config grupa walk, tarcie kotwicy
 *   (anchor.friction) i tempo życia (grupa idle)
 * @param {number} speedAxes średnia prędkość marszu trybu w osiach na sekundę
 * @returns {{
 *   range: { readonly lowX: number, readonly highX: number, readonly lowY: number, readonly highY: number },
 *   speed: number,
 *   arrive: number,
 *   measure: () => void,
 *   aim: (x: number, y: number) => void,
 *   targetX: () => number,
 *   targetY: () => number,
 *   approach: () => number,
 *   start: () => void,
 *   drive: (dt: number, weight: number) => void,
 *   halt: (dt: number) => void,
 *   coast: (dt: number) => void,
 *   release: () => void,
 *   yielded: () => boolean,
 *   level: () => number,
 * }} range — zakres celów z ostatniego measure (zamrożony widok); speed i arrive — prędkość marszu
 *   i odległość dojścia w jednostkach rysunku; measure — zakres z bieżących granic kotwicy: z odstępem
 *   od nich, bez granic — wolny zakres wokół rysunku; aim — nowy cel (przesunięcie kotwicy);
 *   targetX/targetY — cel po ostatnim przycięciu; approach — przycina cel do bieżącego zakresu
 *   i zwraca odległość kotwicy od niego (≤ arrive: stworek doszedł, nie wołaj drive); start —
 *   początek marszu: rytm od początku kroku; drive — krok marszu do celu z ostatniego approach,
 *   z wagą przejścia trybu (K-4); halt — krok nagłego zatrzymania: ster kasuje ślizg
 *   z przyspieszeniem accelAxes (wołaj, póki kotwica sunie); coast — po dojściu: ster pilnuje
 *   swobodnego wygasania ślizgu;
 *   release — ster puszczony bez pilnowania; yielded — czy od kroku drive/coast kotwica dostała obcą
 *   prędkość (raz na krok, na początku update); level — poziom falowania dla bieżącej prędkości
 */
export function createWalk(body, config, speedAxes) {
  const { chain, axis, anchor } = body;
  const { limits } = anchor;
  const settings = config.walk;
  const unit = axis.length;
  // Tarcie kotwicy: ster przewiduje, ile prędkości zostanie po kroku ślizgu (physics/anchor.js).
  const friction = config.anchor.friction;
  const tempo = lifeTempo(unit, config.idle);
  const speed = speedAxes * unit;
  const accel = settings.accelAxes * unit;
  const brake = settings.brakeAxes * unit;
  const swingAccel = settings.swingAxes * unit;
  const arrive = settings.arriveAxes * unit;
  const yieldSpeed = settings.yieldSpeedAxes * unit;
  const free = settings.freeRangeAxes * unit;
  const inset = settings.edgeInsetAxes * unit;

  // Zakres celów: granice kotwicy z odstępem (bez granic — wolny zakres wokół rysunku).
  let lowX = 0;
  let highX = 0;
  let lowY = 0;
  let highY = 0;
  let targetX = 0; // cel: przesunięcie kotwicy (jednostki rysunku)
  let targetY = 0;
  // Droga do celu z ostatniego approach — w tę stronę kopie drive.
  let toX = 0;
  let toY = 0;
  let distance = 0;
  let phase = 0; // faza kroku 0…1
  // Przewidywana prędkość kotwicy po kroku, w którym ster ją kopnął albo pilnował wybiegu; inna
  // w następnym kroku znaczy obcą siłę.
  let steering = false;
  let expectX = 0;
  let expectY = 0;

  const range = Object.freeze({
    get lowX() {
      return lowX;
    },
    get highX() {
      return highX;
    },
    get lowY() {
      return lowY;
    },
    get highY() {
      return highY;
    },
  });

  function measure() {
    const startX = Number.isFinite(limits.lowX) ? limits.lowX : -free;
    const endX = Number.isFinite(limits.highX) ? limits.highX : free;
    const startY = Number.isFinite(limits.lowY) ? limits.lowY : -free;
    const endY = Number.isFinite(limits.highY) ? limits.highY : free;
    // Zakres węższy niż dwa odstępy zwęża się do swojego środka.
    if (endX - startX >= 2 * inset) {
      lowX = startX + inset;
      highX = endX - inset;
    } else {
      lowX = (startX + endX) / 2;
      highX = lowX;
    }
    if (endY - startY >= 2 * inset) {
      lowY = startY + inset;
      highY = endY - inset;
    } else {
      lowY = (startY + endY) / 2;
      highY = lowY;
    }
  }

  /**
   * Kopnięcie, po którym kotwica po kroku ślizgu (tarcie 1/(1+μ·dt)) ma prędkość (wantX, wantY),
   * w granicach przyspieszenia steru; (vx, vy) — prędkość kotwicy przed kopnięciem.
   */
  function steer(wantX, wantY, vx, vy, dt) {
    const keep = 1 + friction * dt;
    let kickX = wantX * keep - vx;
    let kickY = wantY * keep - vy;
    const size = Math.hypot(kickX, kickY);
    const most = accel * dt;
    if (size > most) {
      kickX *= most / size;
      kickY *= most / size;
    }
    anchor.kick(kickX, kickY);
    steering = true;
    expectX = (vx + kickX) / keep;
    expectY = (vy + kickY) / keep;
  }

  return {
    range,
    speed,
    arrive,
    measure,
    aim(x, y) {
      targetX = x;
      targetY = y;
    },
    targetX: () => targetX,
    targetY: () => targetY,
    approach() {
      // Granice mogły się zmienić (rozmiar sceny): cel zostaje w bieżącym zakresie.
      measure();
      targetX = clamp(targetX, lowX, highX);
      targetY = clamp(targetY, lowY, highY);
      toX = targetX - anchor.offsetX();
      toY = targetY - anchor.offsetY();
      distance = Math.hypot(toX, toY);
      return distance;
    },
    start() {
      phase = 0;
      steering = false;
    },
    drive(dt, weight) {
      phase = (phase + (dt * tempo) / settings.strideS) % 1;
      // Prędkość marszu: rytm kroków, hamowanie przed celem i — tuż przy nim — tyle, ile tarcie
      // wygasi dokładnie na pozostałej drodze, więc puszczony ster nie przestrzeli celu.
      const rhythm = 1 - settings.strideDepth * Math.cos(TAU * phase);
      const want = weight * Math.min(speed * rhythm, Math.sqrt(2 * brake * distance), friction * distance);
      const dirX = toX / distance;
      const dirY = toY / distance;
      const vx = anchor.velocityX();
      const vy = anchor.velocityY();
      steer(dirX * want, dirY * want, vx, vy, dt);
      // Kołysanie w poprzek kierunku marszu, w rytmie kroków, tym mocniejsze, im szybciej stworek
      // idzie: całe ciało dostaje to samo przyspieszenie (siła proporcjonalna do masy), a sprężyny
      // oddają je każdemu węzłowi po swojemu — lekki ogon żywiej niż ciężki tułów.
      const pace = Math.min(1, Math.hypot(vx, vy) / speed);
      const swing = weight * swingAccel * pace * Math.sin(TAU * phase) * dt;
      const velocities = chain.velocities;
      for (let i = 0; i < chain.count; i += 1) {
        velocities[2 * i] -= dirY * swing;
        velocities[2 * i + 1] += dirX * swing;
      }
    },
    halt(dt) {
      // Prędkość docelowa zero: kopnięcie przeciw ślizgowi, ostatnie zeruje go dokładnie.
      steer(0, 0, anchor.velocityX(), anchor.velocityY(), dt);
    },
    coast(dt) {
      // Swobodny ślizg gaśnie samym tarciem (physics/anchor.js); próg zatrzymania kotwicy
      // (stopSpeedAxes) jest niższy niż yieldSpeedAxes, więc samo zatrzymanie nie wygląda na obcą siłę.
      const keep = 1 + friction * dt;
      steering = true;
      expectX = anchor.velocityX() / keep;
      expectY = anchor.velocityY() / keep;
    },
    release() {
      steering = false;
    },
    yielded() {
      if (!steering) return false;
      steering = false;
      return Math.hypot(anchor.velocityX() - expectX, anchor.velocityY() - expectY) > yieldSpeed;
    },
    level() {
      const pace = Math.min(1, Math.hypot(anchor.velocityX(), anchor.velocityY()) / speed);
      return 1 - (1 - settings.walkSway) * pace;
    },
  };
}

function clamp(value, low, high) {
  return value < low ? low : value > high ? high : value;
}
