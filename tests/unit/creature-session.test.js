import { test } from 'node:test';
import assert from 'node:assert/strict';
import { APP_CONFIG } from '../../src/config/app-config.js';
import { createGuestCreatureSession, createHostCreatureSession } from '../../src/network/creature-session.js';
import { createMessageDecoder, encodeMessage } from '../../src/network/protocol.js';

const { poseIntervalMs } = APP_CONFIG.network;
const GUEST_ID = 'k3x9q2m7a1b4';

// Rysunki, szkielet i poza, które przechodzą przez koder K-2 (oko — kreska 1 każdej migawki).
const DRAWING = {
  version: 1,
  width: 1000,
  height: 1833.3,
  strokes: [
    { id: 1, points: [120, 300, 135.5, 310], lineWidth: 6.5 },
    { id: 2, points: [400, 200], lineWidth: 12 },
  ],
};
const SECOND_DRAWING = {
  version: 1,
  width: 1000,
  height: 1000,
  strokes: [
    { id: 5, points: [100, 100, 200, 200], lineWidth: 9.5 },
    { id: 6, points: [300, 300], lineWidth: 12 },
  ],
};
const SKELETON = {
  spine: [500, 200, 500, 450, 500, 700, 500, 950],
  eyes: [{ strokeIndex: 1, s: 0.05, d: -100, radius: 6, pupils: [], inner: 0, pupilRadius: 0 }],
};
const POSE = {
  spine: [512.3, 210.1, 505, 455.5, 498.2, 702, 490.1, 951.4],
  girth: [1, 1.0523, 0.9871, 1],
  open: 0.35,
  look: [0.6, -0.8],
  frame: [-216.7, 0, 1433.3, 1833.3],
};
const BEHAVIORS = ['idle', 'explorer', 'follower', 'party'];

// Zegar ręczny (Clock sesji stworka): czas stoi, dopóki test go nie przesunie. advance(ms) — takty `every`
// po kolei, każdy w swojej chwili; frame(ms) — czas o ms dalej i klatka: prośby `nextFrame` sprzed niej dostają
// jej czas, a prośby z jej wnętrza czekają na następną (jak requestAnimationFrame).
function createFakeClock() {
  let now = 0;
  const timers = new Set();
  let frames = [];
  const clock = {
    every(ms, callback) {
      const timer = { ms, next: now + ms, callback };
      timers.add(timer);
      return () => timers.delete(timer);
    },
    nextFrame(callback) {
      const request = { callback, cancelled: false };
      frames.push(request);
      return () => {
        request.cancelled = true;
      };
    },
    get timers() {
      return timers.size;
    },
    get waitingFrames() {
      return frames.filter((request) => !request.cancelled).length;
    },
    advance(ms) {
      const end = now + ms;
      for (;;) {
        let due = null;
        for (const timer of timers) if (timer.next <= end && (!due || timer.next < due.next)) due = timer;
        if (!due) break;
        now = due.next;
        due.next += due.ms;
        due.callback();
      }
      now = end;
    },
    frame(ms = 16) {
      clock.advance(ms);
      const due = frames;
      frames = [];
      for (const request of due) if (!request.cancelled) request.callback(now);
    },
  };
  return clock;
}

// Atrapa sieci: sesja hosta i połączenie gościa z tym API network.js, którego używa sesja stworka — `state`,
// `subscribe`, `send`, `sendLatest`. Wiadomość przechodzi przez prawdziwy koder K-2 (rzuca jak w sesji)
// i dekoder drugiej strony (nowy na każde połączenie), a ramki czekają w drodze do deliver() — kanał jest
// uporządkowany. Połączenie (connect) to u hosta stan i powitanie — także ponowne tego samego gościa, gdy stan
// zostaje `connected` — a u gościa stan; ramki starego łącza giną. Zerwanie (cut) gubi ramki w drodze.
// `clogged` — łącze tej strony nie nadąża: sendLatest odmawia, send działa. `sent` — wiadomości wysłane
// przez stronę (bez koperty), w kolejności.
function createFakeNetwork() {
  let linked = false;
  const sides = {};
  const createSide = (name, state, sender) => {
    const listeners = new Set();
    const side = {
      state,
      clogged: false,
      sent: [],
      inbox: [],
      decoder: createMessageDecoder({ sender }),
      subscribe(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      send(message) {
        if (!linked) return false;
        const frames = encodeMessage({ ...message, guestId: GUEST_ID });
        side.sent.push(message);
        sides[name === 'host' ? 'guest' : 'host'].inbox.push(...frames);
        return true;
      },
      sendLatest(message) {
        return !side.clogged && side.send(message);
      },
      emit(event) {
        for (const listener of [...listeners]) listener(event);
      },
      setState(next) {
        if (side.state === next) return;
        side.state = next;
        side.emit({ type: 'state', state: next, error: null, roomCode: 'K7QM' });
      },
      // Ramka, której dekoder nie przyjmie, to błąd sesji stworka: wysłała coś spoza K-2.
      drain() {
        while (side.inbox.length > 0) {
          const result = side.decoder.decode(side.inbox.shift());
          if (result.status === 'message') side.emit({ type: 'message', message: result.message });
          else if (result.status !== 'pending') throw new Error(`${name}: dekoder odrzucił ramkę — ${JSON.stringify(result)}`);
        }
      },
      newLink() {
        side.inbox.length = 0;
        side.decoder = createMessageDecoder({ sender });
      },
    };
    return side;
  };
  sides.host = createSide('host', 'waiting', 'guest');
  sides.guest = createSide('guest', 'idle', 'host');
  return {
    host: sides.host,
    guest: sides.guest,
    connect() {
      linked = true;
      sides.host.newLink();
      sides.guest.newLink();
      sides.host.setState('connected');
      sides.host.emit({ type: 'welcome', guestId: GUEST_ID });
      sides.guest.setState('connected');
    },
    cut() {
      linked = false;
      sides.host.inbox.length = 0;
      sides.guest.inbox.length = 0;
      sides.host.setState('waiting');
      sides.guest.setState('reconnecting');
    },
    /** Doręcza wszystko, co jest w drodze — także odpowiedzi wysłane w trakcie. */
    deliver() {
      while (sides.host.inbox.length > 0 || sides.guest.inbox.length > 0) {
        sides.guest.drain();
        sides.host.drain();
      }
    },
    /** Surowa wiadomość hosta albo gościa w drodze — jak wysłana z pominięciem sesji stworka (`guestSend` w steering.json). */
    fromHost(message) {
      sides.guest.inbox.push(...encodeMessage({ ...message, guestId: GUEST_ID }));
    },
    fromGuest(message) {
      sides.host.inbox.push(...encodeMessage({ ...message, guestId: GUEST_ID }));
    },
  };
}

// Atrapa stworka hosta (uchwyt K-3) z zapisem poleceń: zmiana trybu ogłaszana zdarzeniem od razu w setBehavior,
// a ten sam tryb i tryb, który nie wszedł (`refuse`), zmianą nie są; poza z czasem `time` ustawianym przez test
// (`brokenPose` — poza, której koder K-2 nie przyjmie); punkt ekranu → jednostki rysunku: połowa pikseli,
// a poza sceną (x < 0) — null.
function createFakeCreature(snapshot, refuse) {
  const listeners = new Set();
  const creature = {
    snapshot,
    calls: [],
    current: 'idle',
    time: 1000,
    brokenPose: false,
    running: false,
    destroyed: false,
    skeleton: () => structuredClone(SKELETON),
    pose: () => ({ time: creature.time, ...structuredClone(POSE), ...(creature.brokenPose ? { girth: [1] } : {}) }),
    behavior: () => creature.current,
    setBehavior(name) {
      creature.calls.push(['setBehavior', name]);
      if (creature.destroyed || !BEHAVIORS.includes(name) || refuse.includes(name) || name === creature.current) return;
      creature.current = name;
      for (const listener of [...listeners]) listener(Object.freeze({ type: 'behavior', name }));
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start() {
      if (!creature.destroyed) creature.running = true;
    },
    destroy() {
      creature.destroyed = true;
      creature.running = false;
      listeners.clear();
    },
    clientToDrawing: (x, y) => (creature.destroyed || x < 0 ? null : { x: x / 2, y: y / 2 }),
    poke(...args) {
      creature.calls.push(['poke', ...args]);
      return true;
    },
    input(name, value) {
      creature.calls.push(['input', name, value]);
      return true;
    },
  };
  return creature;
}

// Atrapa lustra (uchwyt K-3 u gościa): pozy w kolejności dostaw; punkt i stuknięcie — ćwierć pikseli, dopiero
// po pierwszej pozie (wcześniej lustro nie ma kadru), poza lustrem (x < 0) — null; stuknięcie z chwilą ostatniej pozy.
function createFakeMirror(drawing, skeleton) {
  const mirror = {
    drawing,
    skeleton,
    poses: [],
    running: false,
    destroyed: false,
    push(pose) {
      if (mirror.destroyed) return false;
      mirror.poses.push(pose);
      return true;
    },
    start() {
      if (!mirror.destroyed) mirror.running = true;
    },
    stop() {
      mirror.running = false;
    },
    isRunning: () => mirror.running,
    destroy() {
      mirror.destroyed = true;
      mirror.running = false;
    },
    clientToDrawing: (x, y) => (mirror.destroyed || mirror.poses.length === 0 || x < 0 ? null : { x: x / 4, y: y / 4 }),
    pokeTarget(x, y) {
      const point = mirror.clientToDrawing(x, y);
      return point && { ...point, reach: 9, seenAt: mirror.poses.at(-1).time };
    },
  };
  return mirror;
}

// Atrapa widoku gościa jak guest-ui.js: pokazanie i schowanie lustra zgłasza synchronicznie (setMirrorShown),
// tylko przy zmianie, a lustro w trakcie kreski (`busy`) czeka na jej koniec. `calls` — showCreature i showSheet,
// `controls` — kolejne stery od hosta.
function createFakeGuestView() {
  const view = {
    session: null,
    shown: false,
    waiting: false,
    busy: false,
    behavior: null,
    controls: [],
    calls: [],
    get control() {
      return view.controls.at(-1) ?? false;
    },
    setShown(shown) {
      view.waiting = false;
      if (shown === view.shown) return;
      view.shown = shown;
      view.session.setMirrorShown(shown);
    },
    showCreature() {
      view.calls.push('showCreature');
      if (view.busy) view.waiting = true;
      else view.setShown(true);
    },
    showSheet() {
      view.calls.push('showSheet');
      view.setShown(false);
    },
    showBehavior(name) {
      view.behavior = name;
    },
    showControl(granted) {
      view.controls.push(granted);
    },
    /** Koniec kreski gościa: lustro, które czekało, pokazuje się teraz. */
    finishStroke() {
      view.busy = false;
      if (view.waiting) view.setShown(true);
    },
    /** „Rysuj dalej”. */
    drawAgain() {
      view.setShown(false);
    },
  };
  return view;
}

// Host i gość z sesjami stworka na jednej atrapie sieci i jednym zegarze. `refuse` — tryby, które nie wejdą
// na kolejnych stworkach; `failCreature`, `failMirror` — błąd, którym fabryka odrzuci następny rysunek.
function setup() {
  const ctx = { refuse: [], failCreature: null, failMirror: null, creatures: [], mirrors: [] };
  ctx.clock = createFakeClock();
  ctx.net = createFakeNetwork();
  ctx.hostView = { behaviors: [], controls: [] };
  ctx.host = createHostCreatureSession({
    createCreature(snapshot) {
      if (ctx.failCreature) throw ctx.failCreature;
      const creature = createFakeCreature(snapshot, ctx.refuse);
      ctx.creatures.push(creature);
      return creature;
    },
    clock: ctx.clock,
    showBehavior: (name) => ctx.hostView.behaviors.push(name),
    showControl: (control) => ctx.hostView.controls.push(control),
  });
  ctx.detachHost = ctx.host.attach(ctx.net.host);
  ctx.guestView = createFakeGuestView();
  ctx.guest = createGuestCreatureSession({
    createMirror(drawing, skeleton) {
      if (ctx.failMirror) throw ctx.failMirror;
      const mirror = createFakeMirror(drawing, skeleton);
      ctx.mirrors.push(mirror);
      return mirror;
    },
    clock: ctx.clock,
    showCreature: () => ctx.guestView.showCreature(),
    showSheet: () => ctx.guestView.showSheet(),
    showBehavior: (name) => ctx.guestView.showBehavior(name),
    showControl: (granted) => ctx.guestView.showControl(granted),
  });
  ctx.guestView.session = ctx.guest;
  ctx.detachGuest = ctx.guest.attach(ctx.net.guest);
  return ctx;
}

// Scena z życiem: gość przyjęty, stworek z OŻYW (numer 1), u gościa widoczne lustro z pierwszą pozą (czas 1000).
function live(ctx) {
  ctx.net.connect();
  ctx.host.animate(DRAWING);
  ctx.clock.advance(poseIntervalMs);
  ctx.net.deliver();
  return ctx;
}

// Stery u gościa: host je oddał, a gość już o tym wie.
function steer(ctx) {
  ctx.host.grantControl(true);
  ctx.net.deliver();
  return ctx;
}

const ofType = (messages, type) => messages.filter((message) => message.type === type);
const inputs = (creature) => creature.calls.filter(([name]) => name === 'input');

test('host bez gościa: OŻYW uruchamia stworka w spoczynku i pokazuje tryb, a do sieci nic nie idzie', () => {
  const ctx = setup();
  assert.equal(ctx.host.animate(DRAWING), true);
  const [creature] = ctx.creatures;
  assert.equal(creature.snapshot, DRAWING);
  assert.equal(creature.running, true);
  assert.deepEqual(creature.calls, [['setBehavior', 'idle']]);
  assert.deepEqual(ctx.hostView.behaviors, ['idle']);
  ctx.clock.advance(10 * poseIntervalMs);
  assert.deepEqual(ctx.net.host.sent, []);
  assert.deepEqual(ctx.hostView.controls, []);
});

test('przyjęty gość dostaje stan stworka przez koder K-2: bez stworka — kartka, po OŻYW — lustro z migawką i szkieletem hosta', () => {
  const ctx = setup();
  ctx.net.connect();
  ctx.net.deliver();
  assert.deepEqual(ctx.net.host.sent, [{ type: 'creature', alive: false }]);
  assert.deepEqual(ctx.guestView.calls, ['showSheet']);
  assert.equal(ctx.mirrors.length, 0);

  ctx.host.animate(DRAWING);
  ctx.net.deliver();
  assert.deepEqual(ctx.net.host.sent.at(-1), {
    type: 'creature',
    alive: true,
    number: 1,
    behavior: 'idle',
    drawing: DRAWING,
    skeleton: SKELETON,
  });
  const [mirror] = ctx.mirrors;
  assert.deepEqual(mirror.drawing, DRAWING);
  assert.deepEqual(mirror.skeleton, SKELETON);
  assert.deepEqual(ctx.guestView.calls, ['showSheet', 'showCreature']);
  assert.equal(ctx.guestView.shown, true);
  assert.equal(ctx.guestView.behavior, 'idle');
  assert.equal(mirror.running, true);
});

test('zmiana trybu idzie samym trybem; kolejne OŻYW: nowy numer, tryb przechodzi na nowego stworka, stary znika ze słuchaczem', () => {
  const ctx = live(setup());
  const [first] = ctx.creatures;
  ctx.host.requestBehavior('party');
  assert.deepEqual(first.calls.at(-1), ['setBehavior', 'party']);
  assert.deepEqual(ctx.hostView.behaviors, ['idle', 'party']);
  assert.deepEqual(ctx.net.host.sent.at(-1), { type: 'creature', alive: true, number: 1, behavior: 'party' });

  assert.equal(ctx.host.animate(SECOND_DRAWING), true);
  const second = ctx.creatures[1];
  assert.equal(first.destroyed, true);
  assert.deepEqual(second.calls, [['setBehavior', 'party']]);
  assert.equal(second.running, true);
  assert.deepEqual(ctx.hostView.behaviors, ['idle', 'party', 'party']);
  assert.deepEqual(ctx.net.host.sent.at(-1), {
    type: 'creature',
    alive: true,
    number: 2,
    behavior: 'party',
    drawing: SECOND_DRAWING,
    skeleton: SKELETON,
  });
  // Stary stworek nie zmienia już panelu ani stanu u gościa.
  const sent = ctx.net.host.sent.length;
  first.setBehavior('explorer');
  assert.equal(ctx.net.host.sent.length, sent);
  assert.equal(ctx.hostView.behaviors.at(-1), 'party');

  ctx.net.deliver();
  assert.equal(ctx.mirrors.length, 2);
  assert.equal(ctx.mirrors[0].destroyed, true);
  assert.deepEqual(ctx.mirrors[1].drawing, SECOND_DRAWING);
  assert.equal(ctx.mirrors[1].running, true);
  assert.equal(ctx.guestView.behavior, 'party');
});

test('tryb, który nie wszedł na nowym rysunku, nie zostaje: panel i gość dostają spoczynek z odczytu silnika', () => {
  const ctx = live(setup());
  ctx.host.requestBehavior('party');
  ctx.refuse.push('party');
  ctx.host.animate(SECOND_DRAWING);
  assert.equal(ctx.creatures[1].current, 'idle');
  assert.equal(ctx.hostView.behaviors.at(-1), 'idle');
  assert.equal(ctx.net.host.sent.at(-1).behavior, 'idle');
  // Pamiętany jest tryb, w którym stworek naprawdę jest: kolejne OŻYW startuje w spoczynku.
  ctx.refuse.length = 0;
  ctx.host.animate(DRAWING);
  assert.deepEqual(ctx.creatures[2].calls, [['setBehavior', 'idle']]);
  ctx.net.deliver();
  assert.equal(ctx.guestView.behavior, 'idle');
});

test('silnik odrzuca rysunek: zostaje dotychczasowy stworek, błąd trafia do dziennika, a gość nic nie dostaje', (t) => {
  const errors = t.mock.method(console, 'error', () => {});
  const ctx = live(setup());
  const sent = ctx.net.host.sent.length;
  ctx.failCreature = new TypeError('Atrapa silnika odrzuca rysunek (test sesji stworka).');
  assert.equal(ctx.host.animate(SECOND_DRAWING), false);
  assert.equal(ctx.creatures.length, 1);
  assert.equal(ctx.creatures[0].destroyed, false);
  assert.equal(ctx.creatures[0].running, true);
  assert.equal(ctx.net.host.sent.length, sent);
  assert.equal(errors.mock.callCount(), 1);
  assert.match(errors.mock.calls[0].arguments[0], /^\[creature\] Atrapa silnika odrzuca rysunek/);
  // Numer rośnie tylko z udanym OŻYW.
  ctx.failCreature = null;
  ctx.host.animate(SECOND_DRAWING);
  assert.equal(ctx.net.host.sent.at(-1).number, 2);
});

test('pozy co poseIntervalMs: tylko przy gościu i tylko nowe; zatkane łącze gubi pozę, a następny takt wysyła świeższą', () => {
  const ctx = setup();
  ctx.host.animate(DRAWING);
  const [creature] = ctx.creatures;
  const poses = () => ofType(ctx.net.host.sent, 'pose');
  ctx.clock.advance(3 * poseIntervalMs);
  assert.deepEqual(poses(), []);

  ctx.net.connect();
  ctx.clock.advance(poseIntervalMs);
  assert.deepEqual(poses(), [{ type: 'pose', number: 1, time: 1000, ...POSE }]);
  // Stworek, który nie rysuje klatek (karta hosta w tle), oddaje wciąż tę samą pozę.
  ctx.clock.advance(3 * poseIntervalMs);
  assert.equal(poses().length, 1);

  creature.time = 1066;
  ctx.net.host.clogged = true;
  ctx.clock.advance(poseIntervalMs);
  assert.equal(poses().length, 1);
  creature.time = 1132;
  ctx.net.host.clogged = false;
  ctx.clock.advance(poseIntervalMs);
  assert.deepEqual(poses().map((pose) => pose.time), [1000, 1132]);

  ctx.net.deliver();
  assert.deepEqual(ctx.mirrors[0].poses.map((pose) => pose.time), [1000, 1132]);
});

test('poza, której koder K-2 nie przyjmie, nie zatrzymuje sesji: wpis w dzienniku, a następna dobra poza idzie', (t) => {
  const errors = t.mock.method(console, 'error', () => {});
  const ctx = live(setup());
  const [creature] = ctx.creatures;
  creature.brokenPose = true;
  creature.time = 1066;
  ctx.clock.advance(poseIntervalMs);
  assert.equal(errors.mock.callCount(), 1);
  assert.match(errors.mock.calls[0].arguments[0], /^\[network\] Nieprawidłowa wiadomość pose/);
  creature.brokenPose = false;
  creature.time = 1132;
  ctx.clock.advance(poseIntervalMs);
  ctx.net.deliver();
  assert.deepEqual(ctx.mirrors[0].poses.map((pose) => pose.time), [1000, 1132]);
});

test('ponowne powitanie tego samego gościa: pełny stan od nowa, stery u hosta bez wiadomości, a ta sama poza jeszcze raz', () => {
  const ctx = live(setup());
  const [creature] = ctx.creatures;
  ctx.host.grantControl(true);
  ctx.net.connect(); // ten sam gość wita się znowu (odświeżenie): stan hosta zostaje `connected`
  const { sent } = ctx.net.host;
  assert.deepEqual(sent.at(-1), {
    type: 'creature',
    alive: true,
    number: 1,
    behavior: 'idle',
    drawing: DRAWING,
    skeleton: SKELETON,
  });
  // Odebrania sterów host nie wysyła: gość po powitaniu sam zaczyna bez nich (K-2).
  assert.deepEqual(ofType(sent, 'control'), [{ type: 'control', granted: true }]);
  assert.deepEqual(ctx.hostView.controls.at(-1), { available: true, granted: false });
  assert.deepEqual(inputs(creature), [
    ['input', 'point', null],
    ['input', 'point', null],
  ]);
  ctx.clock.advance(poseIntervalMs);
  assert.deepEqual(ofType(sent, 'pose').map((pose) => pose.time), [1000, 1000]);
});

test('stery: oddać można tylko połączonemu gościowi, a każda zmiana wysyła control i kasuje punkt', () => {
  const ctx = setup();
  ctx.host.animate(DRAWING);
  const [creature] = ctx.creatures;
  ctx.host.grantControl(true);
  assert.deepEqual(ctx.hostView.controls, []); // bez gościa — nic, nawet przełącznik
  assert.deepEqual(inputs(creature), []);

  ctx.net.connect();
  assert.deepEqual(ctx.hostView.controls.at(-1), { available: true, granted: false });
  ctx.host.grantControl(true);
  assert.deepEqual(ctx.hostView.controls.at(-1), { available: true, granted: true });
  ctx.host.grantControl(true); // bez zmiany: przełącznik dostaje stan, a gość — nic
  ctx.host.grantControl(false);
  assert.deepEqual(ctx.hostView.controls.at(-1), { available: true, granted: false });
  assert.deepEqual(ofType(ctx.net.host.sent, 'control'), [
    { type: 'control', granted: true },
    { type: 'control', granted: false },
  ]);
  assert.deepEqual(inputs(creature), [
    ['input', 'point', null],
    ['input', 'point', null],
  ]);
  ctx.net.deliver();
  assert.deepEqual(ctx.guestView.controls, [true, false]);
});

test('host bez sterów u gościa steruje panelem, stuknięciem i kursorem; przy sterach u gościa — niczym', () => {
  const ctx = live(setup());
  const [creature] = ctx.creatures;
  creature.calls.length = 0;
  ctx.host.requestBehavior('explorer');
  ctx.host.poke(100, 40, 'push');
  ctx.host.poke(-1, 40, 'spring'); // poza sceną: punktu nie ma, szturchnięcia też
  ctx.host.point(30, 60);
  ctx.host.point(-5, 60); // punkt, którego scena nie przeliczy, kasuje wejście
  ctx.host.pointGone();
  assert.deepEqual(creature.calls, [
    ['setBehavior', 'explorer'],
    ['poke', 50, 20, 'push'],
    ['input', 'point', { x: 15, y: 30 }],
    ['input', 'point', null],
    ['input', 'point', null],
  ]);

  ctx.host.grantControl(true);
  creature.calls.length = 0;
  ctx.host.requestBehavior('party');
  ctx.host.poke(100, 40, 'push');
  ctx.host.point(30, 60);
  ctx.host.pointGone();
  assert.deepEqual(creature.calls, []);
});

test('polecenia gościa przez koder K-2 tylko przy sterach: tryb, szturchnięcie z zasięgiem i chwilą pozy; spóźnione po odebraniu sterów przepadają', () => {
  const ctx = live(setup());
  const [creature] = ctx.creatures;
  creature.calls.length = 0;
  // Bez sterów gość niczego nie wysyła, a surowe polecenia (jak `guestSend` w steering.json) host pomija.
  ctx.guest.requestBehavior('party');
  ctx.guest.poke(40, 80, 'push');
  assert.deepEqual(ctx.net.guest.sent, []);
  ctx.net.fromGuest({ type: 'behavior-request', name: 'party' });
  ctx.net.fromGuest({ type: 'poke', x: 10, y: 20, mode: 'push', reach: 9, seenAt: 1000 });
  ctx.net.fromGuest({ type: 'point', x: 10, y: 20 });
  ctx.net.deliver();
  assert.deepEqual(creature.calls, []);

  steer(ctx);
  assert.equal(ctx.guestView.control, true);
  creature.calls.length = 0;
  ctx.guest.requestBehavior('party');
  ctx.guest.poke(40, 80, 'spring');
  ctx.net.deliver();
  assert.deepEqual(ctx.net.guest.sent, [
    { type: 'behavior-request', name: 'party' },
    { type: 'poke', x: 10, y: 20, mode: 'spring', reach: 9, seenAt: 1000 },
  ]);
  assert.deepEqual(creature.calls, [
    ['setBehavior', 'party'],
    ['poke', 10, 20, 'spring', { reach: 9, seenAt: 1000 }],
  ]);
  assert.equal(ctx.guestView.behavior, 'party'); // tryb przyszedł od hosta

  // Stuknięcie jest w drodze, gdy host odbiera stery: przepada.
  ctx.guest.poke(40, 80, 'push');
  ctx.host.grantControl(false);
  creature.calls.length = 0;
  ctx.net.deliver();
  assert.deepEqual(creature.calls, []);
  assert.equal(ctx.guestView.control, false);
});

test('zerwanie przy sterach u gościa: stery wracają do hosta bez wiadomości, punkt gościa przepada, a po powitaniu gość zaczyna bez sterów', () => {
  const ctx = steer(live(setup()));
  const [creature] = ctx.creatures;
  ctx.guest.point(40, 80);
  ctx.clock.frame();
  ctx.net.deliver();
  assert.deepEqual(creature.calls.at(-1), ['input', 'point', { x: 10, y: 20 }]);

  ctx.net.cut();
  assert.deepEqual(creature.calls.at(-1), ['input', 'point', null]);
  assert.deepEqual(ctx.hostView.controls.at(-1), { available: false, granted: false });
  assert.equal(ctx.guestView.control, false);
  assert.deepEqual(ofType(ctx.net.host.sent, 'control'), [{ type: 'control', granted: true }]);

  ctx.net.connect();
  ctx.net.deliver();
  assert.deepEqual(ctx.hostView.controls.at(-1), { available: true, granted: false });
  assert.equal(ctx.guestView.control, false);
  ctx.guest.point(40, 80);
  ctx.clock.frame(100);
  assert.equal(ofType(ctx.net.guest.sent, 'point').length, 1);
});

test('pełny stan: nowy numer pokazuje stworka, ten sam (powitanie po zerwaniu) tylko odbudowuje lustro i zostawia gościa przy kartce', () => {
  const ctx = live(setup());
  const [first] = ctx.mirrors;
  ctx.guestView.drawAgain();
  assert.equal(first.running, false);

  ctx.net.cut();
  ctx.net.connect();
  ctx.net.deliver();
  const [, rebuilt] = ctx.mirrors;
  assert.equal(first.destroyed, true);
  assert.deepEqual(rebuilt.drawing, DRAWING);
  assert.equal(ctx.guestView.shown, false);
  assert.equal(rebuilt.running, false);
  assert.deepEqual(ctx.guestView.calls, ['showSheet', 'showCreature']);

  ctx.host.animate(SECOND_DRAWING);
  ctx.net.deliver();
  const [, , next] = ctx.mirrors;
  assert.equal(rebuilt.destroyed, true);
  assert.deepEqual(next.drawing, SECOND_DRAWING);
  assert.equal(ctx.guestView.shown, true);
  assert.equal(next.running, true);
});

test('OŻYW w trakcie kreski gościa: lustro czeka na koniec kreski i dopiero wtedy rusza jego pętla', () => {
  const ctx = setup();
  ctx.net.connect();
  ctx.guestView.busy = true;
  ctx.host.animate(DRAWING);
  ctx.net.deliver();
  const [mirror] = ctx.mirrors;
  assert.equal(ctx.guestView.shown, false);
  assert.equal(mirror.running, false);
  ctx.guestView.finishStroke();
  assert.equal(ctx.guestView.shown, true);
  assert.equal(mirror.running, true);
});

test('bez stworka u hosta i przy lustrze, którego nie da się zbudować, gość wraca do kartki; następny pełny stan buduje lustro', (t) => {
  const errors = t.mock.method(console, 'error', () => {});
  const ctx = live(setup());
  const [mirror] = ctx.mirrors;
  ctx.net.fromHost({ type: 'creature', alive: false }); // np. odświeżona strona hosta bez stworka
  ctx.net.deliver();
  assert.equal(mirror.destroyed, true);
  assert.equal(ctx.guestView.shown, false);

  ctx.failMirror = new TypeError('Atrapa lustra: szkielet nie pasuje do migawki (test sesji stworka).');
  ctx.host.animate(SECOND_DRAWING);
  ctx.net.deliver();
  assert.equal(ctx.mirrors.length, 1);
  assert.equal(ctx.guestView.shown, false);
  assert.equal(errors.mock.callCount(), 1);
  assert.match(errors.mock.calls[0].arguments[0], /^\[creature\] Atrapa lustra/);

  ctx.failMirror = null;
  ctx.net.connect();
  ctx.net.deliver();
  assert.equal(ctx.mirrors.length, 2);
  assert.equal(ctx.guestView.shown, true);
  assert.equal(ctx.mirrors[1].running, true);
});

test('pozy trafiają tylko do lustra stworka o ich numerze, a tryb — tylko z numerem stworka w lustrze', () => {
  const ctx = live(setup());
  const [mirror] = ctx.mirrors;
  ctx.net.fromHost({ type: 'pose', number: 7, time: 5000, ...POSE });
  ctx.net.fromHost({ type: 'creature', alive: true, number: 7, behavior: 'party' });
  ctx.net.deliver();
  assert.deepEqual(mirror.poses.map((pose) => pose.time), [1000]);
  assert.equal(ctx.guestView.behavior, 'idle');

  ctx.host.requestBehavior('explorer');
  ctx.creatures[0].time = 1066;
  ctx.clock.advance(poseIntervalMs);
  ctx.net.deliver();
  assert.equal(ctx.guestView.behavior, 'explorer');
  assert.deepEqual(mirror.poses.map((pose) => pose.time), [1000, 1066]);
});

test('pętla lustra działa tylko przy widocznym lustrze i połączeniu: zerwanie ją zatrzymuje, powitanie wznawia', () => {
  const ctx = live(setup());
  const [mirror] = ctx.mirrors;
  assert.equal(mirror.running, true);
  ctx.net.cut();
  assert.equal(mirror.running, false);
  assert.equal(mirror.destroyed, false); // lustro zamiera na ostatniej klatce
  assert.equal(ctx.guestView.shown, true);

  ctx.net.connect();
  assert.equal(mirror.running, true);
  ctx.net.deliver();
  const [, rebuilt] = ctx.mirrors;
  assert.equal(rebuilt.running, true);
  ctx.guestView.drawAgain();
  assert.equal(rebuilt.running, false);
});

test('stery od hosta: przyciski u gościa; oddane przy kartce wracają gościa do lustra tego samego stworka', () => {
  const ctx = setup();
  ctx.net.connect();
  steer(ctx);
  assert.deepEqual(ctx.guestView.controls, [true]);
  assert.deepEqual(ctx.guestView.calls, ['showSheet']); // bez lustra nie ma czego pokazać

  ctx.host.animate(DRAWING);
  ctx.net.deliver();
  assert.equal(ctx.guestView.shown, true);
  ctx.guestView.drawAgain();
  ctx.host.grantControl(false);
  ctx.host.grantControl(true);
  ctx.net.deliver();
  assert.deepEqual(ctx.guestView.controls, [true, false, true]);
  assert.equal(ctx.guestView.shown, true);
  assert.equal(ctx.mirrors.length, 1);
  assert.equal(ctx.mirrors[0].running, true);
});

test('pompa punktu: najwyżej jeden punkt na poseIntervalMs, przeliczony przez lustro w chwili wysyłki', () => {
  const ctx = steer(live(setup()));
  const points = () => ofType(ctx.net.guest.sent, 'point');
  ctx.guest.point(40, 80);
  assert.deepEqual(points(), []); // czeka na klatkę
  assert.equal(ctx.clock.waitingFrames, 1);
  ctx.clock.frame();
  assert.deepEqual(points(), [{ type: 'point', x: 10, y: 20 }]);
  assert.equal(ctx.clock.waitingFrames, 0);

  ctx.guest.point(60, 80);
  ctx.guest.point(80, 80); // w tym samym odstępie: jedna klatka, punkt podmieniony
  assert.equal(ctx.clock.waitingFrames, 1);
  for (let i = 0; i < 4; i += 1) ctx.clock.frame(); // 64 ms od wysyłki
  assert.equal(points().length, 1);
  ctx.clock.frame(); // 80 ms
  assert.deepEqual(points(), [
    { type: 'point', x: 10, y: 20 },
    { type: 'point', x: 20, y: 20 },
  ]);
  assert.equal(ctx.clock.waitingFrames, 0);
});

test('zatkane łącze: punkt czeka na następną klatkę i nowszy go zastępuje; lustro bez pozy nie przeliczy punktu — przepada', () => {
  const ctx = steer(live(setup()));
  const points = () => ofType(ctx.net.guest.sent, 'point');
  ctx.net.guest.clogged = true;
  ctx.guest.point(40, 80);
  ctx.clock.frame();
  ctx.clock.frame();
  assert.deepEqual(points(), []);
  assert.equal(ctx.clock.waitingFrames, 1); // ponawia co klatkę, póki jest połączenie
  ctx.guest.point(48, 80);
  ctx.net.guest.clogged = false;
  ctx.clock.frame();
  assert.deepEqual(points(), [{ type: 'point', x: 12, y: 20 }]);

  ctx.host.animate(SECOND_DRAWING); // nowe lustro, jeszcze bez pozy; stery zostają u gościa
  ctx.net.deliver();
  ctx.guest.point(40, 80);
  ctx.clock.frame(100);
  assert.equal(points().length, 1);
  assert.equal(ctx.clock.waitingFrames, 0);
});

test('zejście palca: czekający punkt idzie zwykłym send także przy zatkanym łączu, potem punkt bez współrzędnych', () => {
  const ctx = steer(live(setup()));
  const [creature] = ctx.creatures;
  const points = () => ofType(ctx.net.guest.sent, 'point');
  ctx.guest.pointGone();
  assert.deepEqual(points(), []); // host nie ma punktu gościa — nie ma czego kasować

  ctx.net.guest.clogged = true;
  ctx.guest.point(40, 80); // stuknięcie: punkt czeka na klatkę
  ctx.guest.pointGone();
  assert.deepEqual(points(), [{ type: 'point', x: 10, y: 20 }, { type: 'point' }]);
  assert.equal(ctx.clock.waitingFrames, 0);
  creature.calls.length = 0;
  ctx.net.deliver();
  assert.deepEqual(creature.calls, [
    ['input', 'point', { x: 10, y: 20 }],
    ['input', 'point', null],
  ]);
});

test('„Rysuj dalej” kończy wskazywanie, a odebrane stery kasują czekający punkt bez wiadomości', () => {
  const ctx = steer(live(setup()));
  const points = () => ofType(ctx.net.guest.sent, 'point');
  ctx.guest.point(40, 80);
  ctx.clock.frame();
  ctx.guestView.drawAgain(); // lustra nie widać, więc palec nic już nie wskazuje
  assert.deepEqual(points(), [{ type: 'point', x: 10, y: 20 }, { type: 'point' }]);

  ctx.host.animate(SECOND_DRAWING); // nowy stworek wraca gościa do lustra, stery zostają
  ctx.clock.advance(poseIntervalMs);
  ctx.net.deliver();
  assert.equal(ctx.guestView.shown, true);
  ctx.guest.point(40, 80);
  ctx.host.grantControl(false);
  ctx.net.deliver();
  ctx.clock.frame(100);
  assert.equal(points().length, 2);
  assert.equal(ctx.clock.waitingFrames, 0);
});

test('bez sterów gość niczego nie wysyła: tryb, stuknięcie, palec i zejście palca', () => {
  const ctx = live(setup());
  ctx.guest.requestBehavior('party');
  ctx.guest.poke(40, 80, 'push');
  ctx.guest.point(40, 80);
  ctx.clock.frame(100);
  ctx.guest.pointGone();
  assert.deepEqual(ctx.net.guest.sent, []);
  assert.equal(ctx.clock.waitingFrames, 0);
});

test('host podpina nową sesję w miejsce poprzedniej; odpięcie sesji z gościem przy sterach oddaje je hostowi', () => {
  const ctx = setup();
  const other = createFakeNetwork();
  const detachOther = ctx.host.attach(other.host);
  ctx.net.connect(); // poprzednia sesja: już niesłuchana
  assert.deepEqual(ctx.net.host.sent, []);
  assert.deepEqual(ctx.hostView.controls, []);
  ctx.detachHost(); // stare odpięcie po podpięciu nowej sesji: nic

  other.connect();
  assert.deepEqual(other.host.sent, [{ type: 'creature', alive: false }]);
  ctx.host.grantControl(true);
  assert.deepEqual(ctx.hostView.controls.at(-1), { available: true, granted: true });
  detachOther();
  assert.deepEqual(ctx.hostView.controls.at(-1), { available: false, granted: false });
  other.connect();
  assert.equal(other.host.sent.length, 2); // stan i stery — nic po odpięciu
});

test('gość: odpięte połączenie to brak połączenia — stery znikają, pętla lustra staje, polecenia nigdzie nie idą', () => {
  const ctx = steer(live(setup()));
  ctx.detachGuest();
  assert.equal(ctx.guestView.control, false);
  assert.equal(ctx.mirrors[0].running, false);
  ctx.guest.requestBehavior('party');
  ctx.guest.point(40, 80);
  ctx.clock.frame(100);
  assert.deepEqual(ctx.net.guest.sent, []);
  ctx.net.cut();
  ctx.net.connect();
  assert.equal(ctx.mirrors[0].running, false);
});

test('destroy: host kończy takt póz, niszczy stworka i odpina sesję; gość niszczy lustro i odwołuje klatkę; potem metody są puste', () => {
  const ctx = steer(live(setup()));
  ctx.guest.point(40, 80); // klatka pompy czeka
  const [creature] = ctx.creatures;
  const [mirror] = ctx.mirrors;
  ctx.host.destroy();
  ctx.guest.destroy();
  assert.equal(creature.destroyed, true);
  assert.equal(mirror.destroyed, true);
  assert.equal(ctx.clock.timers, 0);
  assert.equal(ctx.clock.waitingFrames, 0);

  const counts = () => [
    ctx.net.host.sent.length,
    ctx.net.guest.sent.length,
    ctx.hostView.behaviors.length,
    ctx.hostView.controls.length,
    ctx.guestView.controls.length,
    ctx.guestView.calls.length,
    ctx.creatures.length,
    ctx.mirrors.length,
  ];
  const before = counts();
  assert.equal(ctx.host.animate(DRAWING), false);
  ctx.host.attach(ctx.net.host);
  ctx.host.grantControl(false);
  ctx.host.requestBehavior('party');
  ctx.host.poke(10, 10, 'push');
  ctx.host.point(10, 10);
  ctx.host.pointGone();
  ctx.guest.attach(ctx.net.guest);
  ctx.guest.setMirrorShown(true);
  ctx.guest.requestBehavior('party');
  ctx.guest.poke(40, 80, 'push');
  ctx.guest.point(40, 80);
  ctx.guest.pointGone();
  ctx.net.cut();
  ctx.net.connect();
  ctx.net.deliver();
  ctx.clock.frame(1000);
  assert.deepEqual(counts(), before);
  assert.equal(ctx.clock.waitingFrames, 0);
  ctx.host.destroy();
  ctx.guest.destroy();
});
