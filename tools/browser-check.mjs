// Test strony w prawdziwej przeglądarce bez okna: Edge (wbudowany w Windows) sterowany protokołem
// DevTools z samego Node — bez instalowania czegokolwiek (D-07, D-09). Zbiera błędy konsoli, wyjątki
// i nieudane żądania, wykrywa poziome przepełnienie strony i nachodzące na siebie elementy, robi zrzuty
// ekranu w rozmiarach telefonu i komputera. Emulacja nie zastępuje prawdziwego telefonu (§6.3):
// nie odda dotyku, gestów ani sieci.
//
// Użycie (z folderu projektu):
//   node tools/browser-check.mjs                        strony domyślne na serwerze lokalnym (startuje go sam)
//   node tools/browser-check.mjs --url https://…/       te same strony pod innym adresem folderu aplikacji
//   node tools/browser-check.mjs --scenario plik.json   własne kroki (format niżej)
//   --browser ścieżka                                   inna przeglądarka z rodziny Chromium
// Zrzuty (tylko z ostatniego przebiegu) i profil przeglądarki: .cache/browser-check/, poza repozytorium.
// Wynik i kod wyjścia: PASS 0 · FAIL 1 (wykryto problem) · BLOCKED 2 (test się nie odbył).
//
// Scenariusz (JSON): { "block": ["*wzorzec*"], "signaling": false, "prelude": "kod JS", "steps": [ { "label": "…", "viewport": {…}, "goto": "./?room=K7QM",
//   "wait": 300, "pointer": {…} albo [{…}, …], "eval": "wyrażenie JS", "checkOverflow": true,
//   "separate": [".a", ".b"], "shot": "nazwa" } ] }
// Kolejność w kroku: viewport → goto → wait → pointer → pinch → eval → przepełnienie i nachodzenie → zrzut.
// "pointer": { "type": "mouse" | "touch" | "hover", "target": ".selektor", "path": [[0.2, 0.3], [0.8, 0.5]], "steps": 8, "holdMs": 0 } —
//   przeciągnięcie prawdziwym wejściem przeglądarki (przechwycenie wskaźnika i touch-action działają jak
//   na urządzeniu, inaczej niż przy zdarzeniach z eval). Punkty to ułamki prostokąta elementu: [0, 0] to
//   lewy górny róg, wartości spoza 0…1 wychodzą poza element. Jeden punkt to stuknięcie; "steps" to liczba
//   ruchów na odcinek ścieżki; "holdMs" — przytrzymanie w miejscu przed ruchem (np. długie dotknięcie);
//   "moveMs" — przerwa przed każdym kolejnym ruchem (np. 20: ruch co klatkę, jak ręką). Bez niej ruchy
//   przychodzą naraz, a przeglądarka łączy je w jedno zdarzenie na klatkę — strona widzi tylko ostatni.
//   "hover" — sam ruch myszy bez wciśniętego przycisku (najechanie): kursor zostaje w ostatnim punkcie,
//   a punkt spoza 0…1 wyprowadza go z elementu (pointerleave).
//   "frame": "iframe[name=g1]" — element leży w ramce z tej samej domeny (np. gość na stronie hosta):
//   "target" szuka się w jej dokumencie, a punkty przelicza na współrzędne strony.
//   "eval" może sprawdzić wynik: wyjątek w nim jest problemem (FAIL).
// "pinch": { "target": ".selektor", "scale": 2, "startPx": 80 } — rozsunięcie dwóch palców (zdarzenia dotyku,
//   jak na telefonie; touch-action działa) od startPx po obu stronach środka elementu do startPx × scale;
//   "frame" jak w "pointer". Powiększenie strony widać potem w eval jako visualViewport.scale.
//   Uwaga: po geście dwoma palcami Edge bez okna nie przekazuje już dotyku stronom wczytanym później
//   (zdarzenia nie docierają, a następny gest powiększa ponad miarę). Kroki z "pinch" dawaj więc na koniec
//   scenariusza, na jednej wczytanej stronie, a w eval sprawdzaj, że oba palce do niej dotarły.
// "separate": selektory widocznych elementów, z których żadne dwa nie mogą na siebie nachodzić.
// "prelude": kod wykonywany na każdej wczytanej stronie przed jej skryptami — pomocnicze funkcje dla "eval".
// viewport: { "width": 412, "height": 915, "dpr": 2.625, "mobile": true } albo nazwa z VIEWPORTS.
// "goto" jest względne wobec adresu aplikacji; "block" blokuje pasujące adresy (test braku pliku lub biblioteki).
// Celowo zablokowane żądania nie są problemem — problemem jest dopiero to, jak strona na nie zareaguje.
// Serwer sygnalizacji PeerJS (APP_CONFIG.network.signaling) jest domyślnie zablokowany (HTTP i WebSocket):
// test układu nie może zależeć od cudzej usługi ani zakładać na niej pokoi. Scenariusz sieciowy włącza go przez
// "signaling": true — wtedy łączy się naprawdę i jego wynik zależy od internetu.

import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './dev-server.mjs';
import { APP_CONFIG } from '../src/config/app-config.js';

const PROJECT_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const WORK_DIR = join(PROJECT_ROOT, '.cache', 'browser-check');
const PROFILE_DIR = join(WORK_DIR, 'profile');
const PORT_FILE = join(PROFILE_DIR, 'DevToolsActivePort');
const SHOTS_DIR = join(WORK_DIR, 'shots');

const BROWSER_CANDIDATES = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
];
const FLAGS = ['--url', '--scenario', '--browser'];
const START_TIMEOUT_MS = 15_000;
const CLOSE_TIMEOUT_MS = 5_000;
const COMMAND_TIMEOUT_MS = 15_000;
const LOAD_TIMEOUT_MS = 10_000;
const POLL_MS = 100;
const DEFAULT_WAIT_MS = 300;
const AFTER_EVAL_MS = 150; // czas na odmalowanie po kliknięciu wykonanym w eval
const AFTER_POINTER_MS = 150; // czas na odmalowanie po przeciągnięciu
const POINTER_STEPS = 8; // ruchy na odcinek ścieżki przeciągnięcia, gdy scenariusz nie poda "steps"
const FRAME_MS = 16; // odstęp między ruchami palców w geście dwoma palcami (klatka ekranu 60 Hz)
const EXIT_FAIL = 1;
const EXIT_BLOCKED = 2;

// Widoczna część ekranu (bez pasków systemu i paska adresu Chrome), a nie pełny ekran: przy pełnym
// 915×412 test przegapił OŻYW nachodzący na panel, który wyszedł na prawdziwym telefonie w poziomie.
// Telefon to popularny mały Android (ekran 360×800) — co mieści się na nim, mieści się i na większych;
// komputer to okno przeglądarki na laptopie 1366×768.
const VIEWPORTS = Object.freeze({
  phone: { width: 360, height: 680, dpr: 3, mobile: true },
  'phone-landscape': { width: 760, height: 290, dpr: 3, mobile: true },
  desktop: { width: 1366, height: 650, dpr: 1, mobile: false },
});

// Strony domyślne. Host nie ma własnego adresu, więc jego widok otwiera kliknięcie na ekranie
// startowym — gdy zmieni się ten ekran, popraw tu selektor.
const DEFAULT_PAGES = [
  { name: 'start', path: './' },
  {
    name: 'host',
    path: './',
    action: "document.querySelector('.start__create').click()",
    separate: ['.host__panel', '.host__actions'],
  },
  // Przy zablokowanej sygnalizacji gość pokazuje komunikat o błędzie połączenia — dzięki temu test
  // sprawdza też, że komunikat mieści się obok kartki i narzędzi.
  { name: 'guest', path: './?room=K7QM', separate: ['.guest__bar', '.guest__notice', '.guest__sheet', '.guest__tools'] },
];
// Serwer sygnalizacji, blokowany, gdy scenariusz nie ma "signaling": true — na dwa sposoby, bo blokada
// DevTools (Network.setBlockedURLs) nie obejmuje WebSocketu, przez który host rejestruje pokój:
// żądania HTTP odcina blokada DevTools (wtedy wiadomo, że to celowe), a resztę — nieznany adres w DNS.
const SIGNALING_PATTERN = `*${APP_CONFIG.network.signaling.host}*`;
const SIGNALING_DNS_BLOCK = `--host-resolver-rules=MAP ${APP_CONFIG.network.signaling.host} ~NOTFOUND`;

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

// Sprawdza warunek co POLL_MS aż do skutku albo limitu czasu; zwraca, czy się doczekał.
async function waitFor(check, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (await check()) return true;
    if (Date.now() >= deadline) return false;
    await sleep(POLL_MS);
  }
}

function parseArgs(argv) {
  const args = {};
  for (let index = 0; index < argv.length; index += 2) {
    const [flag, value] = [argv[index], argv[index + 1]];
    if (!FLAGS.includes(flag)) throw new Error(`nieznany argument „${flag}” (dostępne: ${FLAGS.join(', ')})`);
    if (value === undefined || value.startsWith('--')) throw new Error(`po ${flag} brakuje wartości`);
    args[flag.slice(2)] = value;
  }
  return args;
}

function defaultScenario() {
  const steps = [];
  for (const page of DEFAULT_PAGES) {
    for (const viewport of Object.keys(VIEWPORTS)) {
      steps.push({
        label: `${page.name} @ ${viewport}`,
        viewport,
        goto: page.path,
        eval: page.action,
        checkOverflow: true,
        separate: page.separate,
        shot: `${page.name}-${viewport}`,
      });
    }
  }
  return { steps };
}

function loadScenario(path) {
  if (!path) return defaultScenario();
  const scenario = JSON.parse(readFileSync(path, 'utf8'));
  if (!Array.isArray(scenario.steps)) throw new Error(`scenariusz ${path} nie ma listy „steps”`);
  return scenario;
}

// Adres folderu aplikacji musi kończyć się ukośnikiem — inaczej „./?room=…” wskazałoby folder wyżej.
function appUrl(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`niepoprawny adres --url: ${raw}`);
  }
  if (!url.pathname.endsWith('/')) url.pathname += '/';
  return url.href;
}

function findBrowser(override) {
  const path = override ?? BROWSER_CANDIDATES.find((candidate) => existsSync(candidate));
  if (!path || !existsSync(path)) {
    throw new Error('nie znaleziono Edge ani Chrome — podaj ścieżkę: --browser "C:/…/msedge.exe"');
  }
  return path;
}

// Plik zapisuje przeglądarka: w pierwszym wierszu port, w drugim ścieżka celu — bez drugiego wiersza
// plik nie jest jeszcze kompletny.
function readPortFile() {
  try {
    const [port, path] = readFileSync(PORT_FILE, 'utf8').split(/\r?\n/);
    return path && Number(port) > 0 ? Number(port) : null;
  } catch {
    return null; // pliku jeszcze nie ma albo przeglądarka właśnie go zapisuje
  }
}

async function devtoolsVersion(port) {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(2_000) });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

// Port protokołu DevTools wybiera sama przeglądarka (0) i zapisuje go w pliku profilu — dzięki temu
// dwa testy czy inny program na stałym porcie niczego nie blokują. Na Windows msedge.exe potrafi
// przekazać start innemu procesowi i zakończyć się kodem 0, więc o starcie świadczy tylko ten plik.
async function launchBrowser(browserPath, extraArgs = []) {
  mkdirSync(PROFILE_DIR, { recursive: true });
  // Przeglądarka zostawiona przez przerwany test trzyma profil: nowa oddałaby jej start i od razu
  // się zakończyła. Najpierw więc ją zamykamy.
  const stalePort = readPortFile();
  if (stalePort) await closeBrowser(stalePort);
  rmSync(PORT_FILE, { force: true });

  const child = spawn(
    browserPath,
    [
      '--headless=new',
      '--remote-debugging-port=0',
      `--user-data-dir=${PROFILE_DIR}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      '--hide-scrollbars',
      '--mute-audio',
      ...extraArgs,
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  child.unref(); // Node nie czeka na przeglądarkę; zamyka ją closeBrowser
  let failure = null;
  child.once('error', (error) => {
    failure = error.message;
  });
  child.once('exit', (code) => {
    if (code) failure = `kod wyjścia ${code}`;
  });

  let port = null;
  const started = await waitFor(() => failure !== null || (port = readPortFile()) !== null, START_TIMEOUT_MS);
  if (port) return { child, port };
  if (child.exitCode === null) child.kill();
  throw new Error(`przeglądarka nie wystartowała (${started ? failure : `brak odpowiedzi w ${START_TIMEOUT_MS / 1000} s`})`);
}

// Zamyka przeglądarkę protokołem — razem z jej procesami pomocniczymi — i czeka, aż przestanie
// odpowiadać. Proces z spawn() nie musi nią być (launchBrowser), dlatego w ostateczności zabija
// właściwy proces po PID-zie, który podaje sama przeglądarka.
async function closeBrowser(port, child = null) {
  const version = await devtoolsVersion(port);
  if (version) {
    let browser = null;
    let pid = null;
    try {
      browser = await connect(version.webSocketDebuggerUrl);
      const { processInfo } = await browser.send('SystemInfo.getProcessInfo');
      pid = processInfo.find((info) => info.type === 'browser')?.id ?? null;
    } catch {
      // PID jest tylko zapasowy; bez niego zostaje zamknięcie protokołem
    }
    await browser?.send('Browser.close').catch(() => {}); // połączenie znika czasem przed odpowiedzią
    browser?.close();
    const closed = await waitFor(async () => (await devtoolsVersion(port)) === null, CLOSE_TIMEOUT_MS);
    if (!closed && pid) {
      try {
        process.kill(pid);
        console.warn('  Przeglądarka nie zamknęła się sama — zakończona siłą.');
      } catch {
        // zdążyła się zamknąć
      }
    }
  }
  if (child && child.exitCode === null && child.signalCode === null) child.kill();
}

// Minimalny klient protokołu DevTools: polecenie kończy się wynikiem albo błędem — także przy braku
// odpowiedzi i zerwanym połączeniu, więc test nigdy nie wisi.
async function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((done, fail) => {
    ws.addEventListener('open', done, { once: true });
    ws.addEventListener('error', () => fail(new Error(`brak połączenia z ${wsUrl}`)), { once: true });
  });
  let nextId = 0;
  const pending = new Map();
  const listeners = new Set();
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.id === undefined) {
      for (const listener of listeners) listener(message);
      return;
    }
    const call = pending.get(message.id);
    if (!call) return;
    pending.delete(message.id);
    clearTimeout(call.timer);
    if (message.error) call.fail(new Error(`${call.method}: ${message.error.message}`));
    else call.done(message.result);
  });
  ws.addEventListener('close', () => {
    for (const call of pending.values()) {
      clearTimeout(call.timer);
      call.fail(new Error(`${call.method}: połączenie z przeglądarką zamknięte`));
    }
    pending.clear();
  });
  return {
    send(method, params = {}) {
      if (ws.readyState !== WebSocket.OPEN) {
        return Promise.reject(new Error(`${method}: połączenie z przeglądarką zamknięte`));
      }
      const id = ++nextId;
      return new Promise((done, fail) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          fail(new Error(`${method}: brak odpowiedzi w ${COMMAND_TIMEOUT_MS / 1000} s`));
        }, COMMAND_TIMEOUT_MS);
        pending.set(id, { method, timer, done, fail });
        ws.send(JSON.stringify({ id, method, params }));
      });
    },
    onEvent: (listener) => listeners.add(listener),
    close: () => ws.close(),
  };
}

async function pageTarget(port) {
  let page;
  const found = await waitFor(async () => {
    const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    page = targets.find((target) => target.type === 'page');
    return page !== undefined;
  }, START_TIMEOUT_MS);
  if (!found) throw new Error('przeglądarka nie udostępniła karty');
  return page;
}

function describeArg(arg) {
  return arg.value ?? arg.description ?? arg.type;
}

// Wykonywana w przeglądarce (przekazana jako tekst, więc bez odwołań na zewnątrz): pary widocznych
// elementów z podanych selektorów, które nachodzą na siebie o więcej niż piksel.
function findOverlaps(selectors) {
  const boxes = selectors.flatMap((selector) =>
    [...document.querySelectorAll(selector)]
      .map((element) => ({ selector, rect: element.getBoundingClientRect() }))
      .filter(({ rect }) => rect.width > 0 && rect.height > 0),
  );
  const overlaps = [];
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      const [a, b] = [boxes[i].rect, boxes[j].rect];
      const width = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const height = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (width > 1 && height > 1) {
        overlaps.push(`${boxes[i].selector} i ${boxes[j].selector} (${Math.round(width)}×${Math.round(height)} px)`);
      }
    }
  }
  return overlaps;
}

async function runScenario(cdp, scenario, baseUrl) {
  const problems = [];
  const results = [];
  const requestUrls = new Map(); // zdarzenie nieudanego żądania nie podaje adresu, tylko jego numer
  let label = 'start';
  let loaded = false;

  cdp.onEvent(({ method, params }) => {
    switch (method) {
      case 'Runtime.consoleAPICalled':
        if (['error', 'warning', 'assert'].includes(params.type)) {
          problems.push(`[${label}] console.${params.type}: ${params.args.map(describeArg).join(' ')}`);
        }
        break;
      case 'Runtime.exceptionThrown':
        problems.push(`[${label}] wyjątek: ${params.exceptionDetails.exception?.description ?? params.exceptionDetails.text}`);
        break;
      case 'Log.entryAdded':
        // Błędy sieci zgłasza już Network.* — tu tylko reszta (np. ostrzeżenia przeglądarki).
        if (params.entry.source !== 'network' && ['error', 'warning'].includes(params.entry.level)) {
          problems.push(`[${label}] przeglądarka (${params.entry.source}): ${params.entry.text}`);
        }
        break;
      case 'Network.requestWillBeSent':
        requestUrls.set(params.requestId, params.request.url);
        break;
      case 'Network.responseReceived':
        if (params.response.status >= 400) problems.push(`[${label}] HTTP ${params.response.status}: ${params.response.url}`);
        break;
      case 'Network.loadingFailed': {
        // "inspector" to blokada z tego narzędzia (scenariusz "block" albo sygnalizacja) — zamierzona.
        if (params.canceled || params.blockedReason === 'inspector') break;
        const reason = [params.errorText, params.blockedReason && `zablokowane: ${params.blockedReason}`].filter(Boolean).join(', ');
        problems.push(`[${label}] nieudane żądanie (${params.type}) ${requestUrls.get(params.requestId) ?? '?'}: ${reason || 'bez opisu'}`);
        break;
      }
      case 'Page.loadEventFired':
        loaded = true;
        break;
    }
  });

  for (const domain of ['Runtime', 'Log', 'Page', 'Network']) await cdp.send(`${domain}.enable`);
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  const blocked = [...(scenario.block ?? []), ...(scenario.signaling === true ? [] : [SIGNALING_PATTERN])];
  if (blocked.length) await cdp.send('Network.setBlockedURLs', { urls: blocked });
  if (scenario.prelude) await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: scenario.prelude });

  const evaluate = async (expression) => {
    const { result, exceptionDetails } = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };

  // Prostokąt elementu w pikselach CSS strony. Element w ramce: jego prostokąt jest liczony od ramki,
  // więc dochodzi do niego położenie jej treści.
  const elementBox = async (frame, target) => {
    const box = await evaluate(
      `(() => { const f = ${frame ? `document.querySelector(${JSON.stringify(frame)})` : 'null'};` +
        ` const doc = ${frame ? 'f?.contentDocument' : 'document'}; if (!doc) return null;` +
        ` const r = doc.querySelector(${JSON.stringify(target)})?.getBoundingClientRect(); if (!r) return null;` +
        ' const o = f ? f.getBoundingClientRect() : null;' +
        ' const dx = o ? o.left + f.clientLeft : 0, dy = o ? o.top + f.clientTop : 0;' +
        ' return { x: dx + r.left, y: dy + r.top, w: r.width, h: r.height }; })()',
    );
    if (!box) throw new Error(`brak elementu „${target}”${frame ? ` w ramce „${frame}”` : ''}`);
    return box;
  };

  // Przeciągnięcie zdarzeniami wejścia protokołu DevTools: przeglądarka traktuje je jak ruch prawdziwej
  // myszy albo palca. Punkty ścieżki to ułamki prostokąta elementu docelowego, przeliczane na piksele CSS.
  const drag = async ({ type = 'mouse', frame, target, path, steps = POINTER_STEPS, holdMs = 0, moveMs = 0 }) => {
    if (!['mouse', 'touch', 'hover'].includes(type)) throw new Error(`nieznany rodzaj wskaźnika „${type}”`);
    if (!Array.isArray(path) || path.length === 0) throw new Error('przeciągnięcie bez ścieżki');
    const box = await elementBox(frame, target);
    const at = ([fx, fy]) => ({ x: box.x + fx * box.w, y: box.y + fy * box.h });
    const points = [at(path[0])];
    for (let i = 1; i < path.length; i += 1) {
      const [from, to] = [at(path[i - 1]), at(path[i])];
      for (let s = 1; s <= steps; s += 1) {
        points.push({ x: from.x + ((to.x - from.x) * s) / steps, y: from.y + ((to.y - from.y) * s) / steps });
      }
    }
    const last = points.at(-1);
    if (type === 'touch') {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [points[0]] });
      await sleep(holdMs);
      for (const point of points.slice(1)) {
        if (moveMs > 0) await sleep(moveMs);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [point] });
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else if (type === 'hover') {
      // Mysz bez wciśniętego przycisku: element widzi najechanie i ruch nad sobą, bez stuknięcia.
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...points[0] });
      await sleep(holdMs);
      for (const point of points.slice(1)) {
        if (moveMs > 0) await sleep(moveMs);
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point });
      }
    } else {
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...points[0] });
      await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...points[0], button: 'left', buttons: 1, clickCount: 1 });
      await sleep(holdMs);
      for (const point of points.slice(1)) {
        if (moveMs > 0) await sleep(moveMs);
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point, button: 'left', buttons: 1 });
      }
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...last, button: 'left', buttons: 0, clickCount: 1 });
    }
  };

  // Gest dwoma palcami: palce startują po obu stronach środka elementu (startPx od środka) i rozsuwają
  // się poziomo do startPx × scale. Zwykłe zdarzenia dotyku przechodzą przez rozpoznawanie gestów
  // i reguły touch-action tak jak na telefonie. Input.synthesizePinchGesture się nie nadaje: ze źródłem
  // „touch” Edge bez okna nie powiększa nawet zwykłej strony, a gestu z touchpada touch-action nie dotyczy.
  // Domyślny rozstaw jest duży, bo przy palcach bliżej siebie (próba: 60 → 120 px) przeglądarka gestu
  // nie rozpoznaje wcale i test niczego by nie sprawdził.
  const pinch = async ({ frame, target, scale = 2, startPx = 80, steps = POINTER_STEPS }) => {
    if (!(scale > 1)) throw new Error('gest dwoma palcami tylko rozsuwa (scale > 1)');
    const box = await elementBox(frame, target);
    const [cx, cy] = [box.x + box.w / 2, box.y + box.h / 2];
    const fingers = (spread) => [{ x: cx - spread, y: cy, id: 0 }, { x: cx + spread, y: cy, id: 1 }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: fingers(startPx) });
    for (let s = 1; s <= steps; s += 1) {
      // Odstęp jak między klatkami ekranu: bez niego ruchy mają ten sam czas i gest się nie rozpoznaje.
      await sleep(FRAME_MS);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: fingers(startPx * (1 + ((scale - 1) * s) / steps)) });
    }
    // Palce odrywają się po kolei (brak punktu w liście = palec podniesiony).
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: fingers(startPx * scale).slice(0, 1) });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };

  for (const [index, step] of scenario.steps.entries()) {
    label = step.label ?? step.shot ?? `krok ${index + 1}`;
    const problemsBefore = problems.length;
    if (step.viewport) {
      const viewport = typeof step.viewport === 'string' ? VIEWPORTS[step.viewport] : step.viewport;
      if (!viewport) throw new Error(`nieznany rozmiar „${step.viewport}”`);
      const landscape = viewport.width > viewport.height;
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: viewport.width,
        height: viewport.height,
        deviceScaleFactor: viewport.dpr ?? 1,
        mobile: Boolean(viewport.mobile),
        screenOrientation: { type: landscape ? 'landscapePrimary' : 'portraitPrimary', angle: landscape ? 90 : 0 },
      });
      // Przeglądarka przyjmuje 1–16 punktów dotyku, więc przy wyłączaniu liczby nie podajemy.
      await cdp.send('Emulation.setTouchEmulationEnabled', viewport.mobile ? { enabled: true, maxTouchPoints: 5 } : { enabled: false });
    }
    if (step.goto) {
      // Przez pustą stronę: przejście pod bieżący adres przeglądarka zamienia na odświeżenie, które
      // zachowuje stan historii (np. widok hosta), a "goto" ma zawsze dawać świeżo wczytaną stronę.
      for (const url of ['about:blank', new URL(step.goto, baseUrl).href]) {
        loaded = false;
        await cdp.send('Page.navigate', { url });
        if (!(await waitFor(() => loaded, LOAD_TIMEOUT_MS))) problems.push(`[${label}] ${url} nie załadowała się w ${LOAD_TIMEOUT_MS} ms`);
      }
    }
    await sleep(step.wait ?? DEFAULT_WAIT_MS);
    if (step.pointer) {
      try {
        for (const gesture of [step.pointer].flat()) await drag(gesture);
      } catch (error) {
        problems.push(`[${label}] przeciągnięcie: ${error.message.split('\n')[0]}`);
      }
      await sleep(AFTER_POINTER_MS);
    }
    if (step.pinch) {
      try {
        await pinch(step.pinch);
      } catch (error) {
        problems.push(`[${label}] gest dwoma palcami: ${error.message.split('\n')[0]}`);
      }
      await sleep(AFTER_POINTER_MS);
    }
    if (step.eval) {
      try {
        const value = await evaluate(step.eval);
        if (value !== undefined) results.push(`[${label}] ${typeof value === 'string' ? value : JSON.stringify(value)}`);
      } catch (error) {
        problems.push(`[${label}] błąd w eval: ${error.message.split('\n')[0]}`);
      }
      await sleep(AFTER_EVAL_MS);
    }
    if (step.checkOverflow) {
      const overflow = await evaluate(
        '(() => { const w = document.documentElement.scrollWidth; return w > innerWidth ? `${w} px przy oknie ${innerWidth} px` : ""; })()',
      );
      if (overflow) problems.push(`[${label}] strona szersza niż ekran: ${overflow}`);
    }
    if (step.separate?.length) {
      const overlaps = await evaluate(`(${findOverlaps})(${JSON.stringify(step.separate)})`);
      for (const overlap of overlaps) problems.push(`[${label}] nachodzą na siebie: ${overlap}`);
    }
    if (step.shot) {
      const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
      writeFileSync(join(SHOTS_DIR, `${String(step.shot).replace(/[^\w-]/g, '_')}.png`), Buffer.from(data, 'base64'));
    }
    const fresh = problems.length - problemsBefore;
    console.log(`  ${label} — ${fresh ? `PROBLEMY: ${fresh}` : 'OK'}`);
  }
  return { problems, results };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const scenario = loadScenario(args.scenario);
  const browserPath = findBrowser(args.browser);
  rmSync(SHOTS_DIR, { recursive: true, force: true }); // w folderze tylko zrzuty tego przebiegu
  mkdirSync(SHOTS_DIR, { recursive: true });

  let server = null;
  let browser = null;
  try {
    let baseUrl;
    if (args.url) {
      baseUrl = appUrl(args.url);
    } else {
      // Bez --url: własny serwer tylko dla tego komputera (127.0.0.1), na wolnym porcie.
      server = startServer(0, { host: '127.0.0.1', quiet: true });
      await new Promise((done, fail) => {
        server.once('listening', done);
        server.once('error', fail);
      });
      baseUrl = `http://127.0.0.1:${server.address().port}/`;
    }
    console.log(`Live Creature — test w przeglądarce (${basename(browserPath)}, ${baseUrl})`);
    browser = await launchBrowser(browserPath, scenario.signaling === true ? [] : [SIGNALING_DNS_BLOCK]);
    const cdp = await connect((await pageTarget(browser.port)).webSocketDebuggerUrl);
    try {
      return await runScenario(cdp, scenario, baseUrl);
    } finally {
      cdp.close();
    }
  } finally {
    if (browser) await closeBrowser(browser.port, browser.child);
    server?.closeAllConnections();
    server?.close();
  }
}

function report({ problems, results }) {
  if (results.length) {
    console.log('Wyniki eval:');
    results.forEach((line) => console.log(`  ${line}`));
  }
  console.log(`Zrzuty ekranu: ${relative(PROJECT_ROOT, SHOTS_DIR).replaceAll('\\', '/')}/`);
  if (problems.length) {
    console.log(`WYNIK: FAIL — problemy: ${problems.length}`);
    problems.forEach((problem) => console.log(`  ${problem}`));
    process.exitCode = EXIT_FAIL;
  } else {
    console.log('WYNIK: PASS — bez błędów konsoli, nieudanych żądań i przepełnień.');
  }
}

main().then(report, (error) => {
  console.error(`WYNIK: BLOCKED — test się nie odbył: ${error.message}`);
  process.exitCode = EXIT_BLOCKED;
});
