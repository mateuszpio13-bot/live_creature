// Menedżer zachowań stworka (kontrakt K-4, E6-01). Naraz wybrany jest jeden tryb — host przełącza go
// przyciskami (E6-05) — a nowy tryb dodaje się bez zmian w silniku: plik w behaviors/ i wpis
// w rejestrze. Tryb dostaje kontekst ciała (body): łańcuch kręgosłupa, ruchomą kotwicę (ślizg po
// scenie, D-20), wzrok i wejścia z zewnątrz. Ruch spoczynkowy wycisza swoimi poziomami
// falowania i oddechu, a kształt zmienia własnym mnożnikiem grubości ciała. Pokrętła rig-a pisze
// tylko menedżer.
// Wejścia (K-4 wersja 2, E6-03) to kanały z nazwą: punkt wskazany kursorem lub palcem ('point'),
// później np. takt muzyki (E8-04). Menedżer nie zna ich znaczenia — trzyma ostatnią wartość każdego
// kanału (zamrożoną kopię kilku liczb), a czyta ją tryb, który kanał rozumie. Nowe wejście to więc
// nowa nazwa kanału, bez zmiany tego kontraktu.
// Priorytety to warstwy, nie liczby. Najwyżej stoją odruchy ciała: impuls szturchnięcia dochodzi
// do prędkości ponad siły trybu, limity geometrii rig nakłada po każdym kroku fizyki, a mrugnięcie
// odruchowe mają oczy. Pod nimi jest tryb, a na dole tło życia (falowanie, oddech, zerknięcia) —
// tryb może je wyciszyć, a jego lookAt wygrywa z zerknięciami.
// Przejście trwa config.behaviors.blendS: pokrętła płyną od migawki z chwili przełączenia do poziomów
// nowego trybu z wagą wygładzoną (smoothstep — zerowa prędkość na końcach). Migawka, a nie poziomy
// poprzedniego trybu: przełączenie w połowie przejścia zaczyna od tego, co ciało ma teraz, więc
// przy dowolnie szybkim klikaniu pokrętła są ciągłe; poziomy zmieniane w każdym kroku zamierają
// w migawce — puls grubości staje, ale poza nie skacze. Siły liczy tylko wybrany tryb, skalując je tą
// samą wagą; poprzedni po exit() już nie działa, a ciało oddają mu łagodnie sprężyny — położenia
// są ciągłe, więc poza nie skacze.
// Błąd w trybie nie zatrzymuje animacji. Wyjątek albo wartość nieskończona wpisana do łańcucha
// w enter, update czy exit to błąd trybu: łańcuch wraca do stanu sprzed tego wywołania, błąd trafia
// do dziennika, a stworek — do spoczynku (idle). Tryb, który nie wszedł, nie dostaje exit. Wyjątek
// w create trybu innego niż idle (rysunek nietypowy dla trybu) też nie blokuje ożywienia: nazwa
// zostaje znana, a wybór tego trybu kończy się w spoczynku, jak nieudane wejście. Kontekst ciała
// jest zamrożony w głąb: tryb pisze tylko położenia i prędkości węzłów, ślizg kotwicy i wzrok.
// Zmianę wybranego trybu — także powrót do spoczynku po błędzie — oddaje takeChange (K-3 wersja 4,
// E6-05): panel hosta i stan u gościa pokazują tryb z silnika, a nie ten, który kliknięto. Ogłasza ją
// wołający, po kroku, więc słuchacz nie działa w środku kroku fizyki ani nie przełącza trybu w trakcie.
// Bez DOM (D-16), bez alokacji w kroku (§4.4): tryby powstają raz, przy tworzeniu stworka.

import { logger } from '../../utils/logger.js';
import { CREATURE_CONFIG } from '../creature-config.js';

// Nazwa trybu: identyfikator jak rola kreski w K-1 (D-03) — trafi do protokołu (E6-06). Tak samo
// nazywa się kanały wejść.
const NAME = /^[a-z][a-z0-9-]*$/;
// Wartość wejścia: najwyżej tyle pól o nazwach jak zwykłe identyfikatory (bez __proto__ i pustych
// kluczy). Kanał niesie kilka liczb (punkt, faza taktu), nie dowolne dane.
const INPUT_FIELDS = 8;
const FIELD = /^[a-z][a-zA-Z0-9]*$/;

/**
 * Kontekst ciała, wspólny dla wszystkich trybów stworka (K-4). Łańcuch to widok bez pozy
 * spoczynkowej (pisze ją tylko kotwica) i bez kroku fizyki; masy i oś to zamrożone kopie.
 * @typedef {{
 *   chain: { readonly count: number, readonly positions: Float64Array, readonly velocities: Float64Array },
 *   masses: ReadonlyArray<number>,
 *   axis: import('../creature-parser.js').CreatureDescription['axis'],
 *   anchor: ReturnType<typeof import('../rig.js').createRig>['anchor'],
 *   time: () => number,
 *   random: () => number,
 *   lookAt: (x: number, y: number) => void,
 *   lookAhead: () => void,
 *   input: (name: string) => Readonly<Record<string, number>> | null,
 * }} BehaviorBody
 * input — ostatnia wartość kanału wejścia (zamrożona kopia) albo null, gdy wejścia nie ma.
 */

/**
 * Egzemplarz trybu — stan jednego stworka. Poziomy menedżer czyta po wejściu i po każdym kroku.
 * @typedef {{
 *   sway: number,
 *   breath: number,
 *   girth: Float64Array | null,
 *   enter: () => void,
 *   update: (dt: number, weight: number) => void,
 *   exit: () => void,
 * }} BehaviorInstance
 */

/**
 * Definicja trybu w rejestrze.
 * @typedef {{
 *   name: string,
 *   create: (body: BehaviorBody, config: typeof CREATURE_CONFIG) => BehaviorInstance,
 * }} Behavior
 */

/**
 * @param {{
 *   rig: ReturnType<typeof import('../rig.js').createRig>,
 *   eyes: { lookAt: (x: number, y: number) => void, lookAhead: () => void },
 *   description: import('../creature-parser.js').CreatureDescription,
 *   behaviors: ReadonlyArray<Behavior>,
 *   config?: typeof CREATURE_CONFIG,
 *   random?: () => number,
 *   log?: { error: (context: string, detail: unknown) => unknown },
 * }} options rig i oczy stworka; behaviors — rejestr trybów (z trybem 'idle'); random — źródło
 *   losowości trybów (w testach deterministyczne); log — dziennik błędów trybów
 * @returns {{
 *   step: (dt: number) => void,
 *   select: (name: string) => boolean,
 *   current: () => string,
 *   takeChange: () => string | null,
 *   input: (name: string, value: Readonly<Record<string, number>> | null) => boolean,
 * }} step — krok zachowań przed każdym krokiem fizyki (rig.update); select — wybiera tryb: false
 *   dla nieznanej nazwy (bez zmian), true dla znanej — także gdy tryb już trwa albo jego wejście
 *   się nie udało (błąd w dzienniku, stworek w spoczynku); current — nazwa wybranego trybu;
 *   takeChange — nazwa wybranego trybu, jeśli różni się od oddanej poprzednio (na starcie — idle),
 *   inaczej null: zmiana z select i powrót do spoczynku po błędzie w kroku, każda oddana raz;
 *   input — nowa wartość kanału wejścia: zwykły obiekt z 1–8 polami liczbowymi (skończonymi) albo
 *   null — wejścia już nie ma; false (kanał bez zmian) dla błędnej nazwy albo wartości
 */
export function createBehaviorManager({
  rig,
  eyes,
  description,
  behaviors,
  config = CREATURE_CONFIG,
  random = Math.random,
  log = logger,
}) {
  const { chain, controls } = rig;
  const { count } = chain;
  const { minScale, maxScale } = config.squashStretch;
  // Szybkość przejścia (ułamek na sekundę); czas przejścia zero albo błędny — przełączenie od razu.
  const rate = config.behaviors.blendS > 0 ? 1 / config.behaviors.blendS : Infinity;

  // Wejścia z zewnątrz: nazwa kanału → zamrożona kopia ostatniej wartości. Pisze tylko menedżer
  // (input), tryby czytają przez body.input — w kroku bez alokacji.
  const inputs = new Map();

  /** @type {BehaviorBody} */
  const body = Object.freeze({
    chain: Object.freeze({ count, positions: chain.positions, velocities: chain.velocities }),
    // Kopie, bo te same tablice czyta fizyka rig-a.
    masses: Object.freeze(Array.from(description.spineMasses)),
    axis: Object.freeze({ ...description.axis }),
    anchor: rig.anchor,
    time: rig.time,
    random,
    lookAt: eyes.lookAt,
    lookAhead: eyes.lookAhead,
    input: (name) => inputs.get(name) ?? null,
  });

  // Pokrętła w trzech stanach: poziomy wybranego trybu (live, po sprawdzeniu), migawka z chwili
  // przełączenia (from) i ostatnio oddane rig-owi (shown). Na starcie wszystko to spoczynek.
  let liveSway = 1;
  let liveBreath = 1;
  const liveGirth = new Float64Array(count).fill(1);
  let fromSway = 1;
  let fromBreath = 1;
  const fromGirth = new Float64Array(count).fill(1);
  let shownSway = 1;
  let shownBreath = 1;
  const shownGirth = new Float64Array(count).fill(1);

  /** Poziomy trybu: falowanie i oddech w 0…1, grubość w widełkach squash & stretch; NaN i brak dają 1. */
  function read(instance) {
    liveSway = within(instance.sway, 0, 1);
    liveBreath = within(instance.breath, 0, 1);
    const own = instance.girth;
    for (let i = 0; i < count; i += 1) liveGirth[i] = own ? within(own[i], minScale, maxScale) : 1;
  }

  function report(mode, error) {
    log.error(`behavior:${mode.name}`, error);
  }

  // Łańcuch sprzed wywołania trybu (bufory na całe życie stworka): po błędzie trybu wraca do niego,
  // zamiast nieść wartości nieskończone do fizyki — tam stworek zamarzałby, a tryb trwał dalej.
  const savedPositions = new Float64Array(count * 2);
  const savedVelocities = new Float64Array(count * 2);
  function save() {
    savedPositions.set(chain.positions);
    savedVelocities.set(chain.velocities);
  }
  function restore() {
    chain.positions.set(savedPositions);
    chain.velocities.set(savedVelocities);
  }
  /** Wartość nieskończona, której przed wywołaniem trybu nie było, to błąd trybu. */
  function verify() {
    const { positions, velocities } = chain;
    for (let i = 0; i < savedPositions.length; i += 1) {
      const spoiled =
        (!Number.isFinite(positions[i]) && Number.isFinite(savedPositions[i])) ||
        (!Number.isFinite(velocities[i]) && Number.isFinite(savedVelocities[i]));
      if (spoiled) throw new RangeError('Tryb wpisał do łańcucha wartość nieskończoną (K-4).');
    }
  }

  /** Wejście w tryb; po błędzie false — wpis w dzienniku, łańcuch sprzed wejścia. */
  function enter(mode) {
    save();
    try {
      mode.instance.enter();
      verify();
      read(mode.instance);
      return true;
    } catch (error) {
      restore();
      report(mode, error);
      return false;
    }
  }

  /** Wyjście z trybu; błąd — wpis w dzienniku i łańcuch sprzed wyjścia, przełączenie trwa dalej. */
  function leave(mode) {
    save();
    try {
      mode.instance.exit();
      verify();
    } catch (error) {
      restore();
      report(mode, error);
    }
  }

  // Tryby powstają raz: przełączanie niczego nie alokuje, a błąd definicji (błąd programisty)
  // wychodzi od razu, przy tworzeniu stworka, a nie w środku animacji.
  if (!Array.isArray(behaviors)) throw new TypeError('Menedżer zachowań potrzebuje listy trybów (K-4).');
  const byName = new Map();
  for (const definition of behaviors) {
    const name = definition?.name;
    if (typeof name !== 'string' || !NAME.test(name) || byName.has(name) || typeof definition.create !== 'function') {
      throw new TypeError(`Błędna definicja zachowania „${String(name)}” (K-4).`);
    }
    let instance;
    try {
      instance = definition.create(body, config);
    } catch (error) {
      // Bez idle stworek nie ma spoczynku, więc ten błąd wychodzi. Inny tryb mógł zawieść na
      // nietypowym rysunku — OŻYW działa dalej, a wejście w ten tryb powtarza błąd (dziennik, idle).
      if (name === 'idle') throw error;
      report({ name }, error);
      instance = broken(error);
    }
    const complete =
      typeof instance?.enter === 'function' &&
      typeof instance.update === 'function' &&
      typeof instance.exit === 'function';
    if (!complete) throw new TypeError(`Zachowanie „${name}” nie ma enter, update i exit (K-4).`);
    byName.set(name, { name, instance });
  }
  const idle = byName.get('idle');
  if (idle === undefined) throw new TypeError('Menedżer zachowań potrzebuje trybu „idle” (K-4).');

  // Stworek zaczyna w spoczynku, bez przejścia.
  let selected = idle;
  let progress = 1;
  enter(idle);
  // Tryb ostatnio oddany przez takeChange. Porównanie z wybranym, a nie licznik zmian: tryb
  // przełączony tam i z powrotem między odczytami nie jest zmianą, a nieudane wejście (stworek
  // zostaje w spoczynku) — też nie.
  let announced = idle.name;

  function takeChange() {
    if (selected.name === announced) return null;
    announced = selected.name;
    return announced;
  }

  function select(name) {
    const next = byName.get(name);
    if (next === undefined) return false;
    if (next === selected) return true;
    const previous = selected;
    selected = next;
    // Przejście od tego, co ciało ma teraz — także w połowie poprzedniego przejścia.
    fromSway = shownSway;
    fromBreath = shownBreath;
    fromGirth.set(shownGirth);
    progress = 0;
    leave(previous);
    // Wzrok wraca do stworka dopiero po wyjściu: poprzedni tryb mógł go trzymać na punkcie, także
    // w exit(). Nowy ustawia swój w enter().
    eyes.lookAhead();
    // Tryb, który nie wszedł, nie dostaje exit: stworek wraca do spoczynku od tej samej migawki,
    // ze wzrokiem zwolnionym ponownie (nieudane wejście mogło go już ustawić).
    if (!enter(next) && next !== idle) {
      selected = idle;
      eyes.lookAhead();
      enter(idle);
    }
    return true;
  }

  function step(dt) {
    if (dt > 0) progress = Math.min(1, progress + dt * rate);
    // Siły wybranego trybu, skalowane wagą przejścia. Błąd — łańcuch sprzed kroku, dziennik i powrót
    // do spoczynku (od migawki bieżących pokręteł, więc bez skoku).
    const active = selected;
    save();
    try {
      active.instance.update(dt, eased(progress));
      verify();
      read(active.instance);
    } catch (error) {
      restore();
      report(active, error);
      if (active !== idle) select('idle');
    }
    // Pokrętła: migawka · (1 − w) + poziomy · w — na końcach przejścia dokładnie jedno albo drugie,
    // więc w ustalonym spoczynku rig dostaje dokładnie 1 i porusza się jak bez menedżera.
    const weight = eased(progress);
    const keep = 1 - weight;
    shownSway = fromSway * keep + liveSway * weight;
    shownBreath = fromBreath * keep + liveBreath * weight;
    for (let i = 0; i < count; i += 1) shownGirth[i] = fromGirth[i] * keep + liveGirth[i] * weight;
    controls.sway = shownSway;
    controls.breath = shownBreath;
    controls.girth.set(shownGirth);
  }

  return {
    step,
    select,
    current: () => selected.name,
    takeChange,
    input(name, value) {
      if (typeof name !== 'string' || !NAME.test(name)) return false;
      if (value === null) {
        inputs.delete(name);
        return true;
      }
      // Błędna wartość (np. NaN z przeliczenia punktu) nie kasuje poprzedniej — kanał bez zmian.
      const copy = inputValue(value);
      if (copy === null) return false;
      inputs.set(name, copy);
      return true;
    },
  };
}

/**
 * Zamrożona kopia wartości wejścia — wołający może dalej zmieniać swój obiekt — albo null dla
 * wartości błędnej: innej niż zwykły obiekt (nie tablica) z 1…INPUT_FIELDS polami o nazwach FIELD
 * i skończonych wartościach liczbowych.
 */
function inputValue(value) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const keys = Object.keys(value);
  if (keys.length === 0 || keys.length > INPUT_FIELDS) return null;
  const copy = {};
  for (const key of keys) {
    const field = value[key];
    if (!FIELD.test(key) || typeof field !== 'number' || !Number.isFinite(field)) return null;
    copy[key] = field;
  }
  return Object.freeze(copy);
}

/** Gładkie przejście 0→1 z zerową prędkością na końcach (smoothstep). */
function eased(x) {
  return x * x * (3 - 2 * x);
}

/**
 * Wartość w widełkach [low, high]; NaN i brak (null, undefined, nie liczba — błąd w trybie) dają
 * 1 — poziom domyślny. Samo porównanie wpuszczało null jako 0: falowanie gasło całkiem.
 */
function within(value, low, high) {
  if (typeof value !== 'number') return 1;
  if (value >= low) return value <= high ? value : high;
  return value < low ? low : 1;
}

/** Egzemplarz trybu, którego create zawiodło: każde wejście powtarza błąd, więc wybór kończy się w idle. */
function broken(error) {
  return {
    sway: 1,
    breath: 1,
    girth: null,
    enter() {
      throw error;
    },
    update() {},
    exit() {},
  };
}
