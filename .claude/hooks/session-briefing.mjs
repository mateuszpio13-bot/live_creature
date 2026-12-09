// Hook SessionStart projektu Live Creature — buduje briefing okna rozmowy z planu.
//
// Po co: jedno okno rozmowy realizuje jeden etap projektu i ma zaczynać ze
// znajomością zasad, stanu i zadań tego etapu, ale bez wczytywania całego
// planu. Skrypt wycina z plan_pracy_live_creature.md sekcję 0, sekcję
// aktywnego etapu i mapę numerów wierszy, a sam dolicza to, czego nie warto
// utrzymywać ręcznie: postęp etapu, pierwsze niezrobione zadanie, zalecany
// model i moc oraz podsumowanie poprzedniego etapu.
//
// Dlaczego pilnujemy rozmiaru: Claude Code przyjmuje z hooka najwyżej 10 000
// znaków kontekstu, a nadmiar zastępuje podglądem pierwszych 2 000. Dlatego
// skrypt sam skraca mniej ważne części, zamiast pozwolić na ślepe ucięcie.
//
// Skrypt tylko czyta pliki w folderze projektu. Niczego nie zapisuje, nie
// uruchamia innych programów i nie łączy się z siecią.
//
// Użycie (z folderu projektu):
//   node .claude/hooks/session-briefing.mjs                    JSON dla Claude Code (tak woła go hook)
//   node .claude/hooks/session-briefing.mjs --podglad          tekst briefingu
//   node .claude/hooks/session-briefing.mjs --podglad --etap 3 to samo, jakby aktywny był etap 3
//   node .claude/hooks/session-briefing.mjs --podglad --model claude-opus-5-5   z udawanym modelem rozmowy
//   node .claude/hooks/session-briefing.mjs --sprawdz          kontrola planu: spójność, zwięzłość, limit

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Ścieżki liczymy od położenia skryptu, nie od bieżącego katalogu: hook może
// zostać uruchomiony z innego miejsca niż korzeń projektu.
const PROJECT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PLAN_NAME = 'plan_pracy_live_creature.md';
const PLAN_PATH = join(PROJECT_DIR, PLAN_NAME);

const HARD_LIMIT = 10000; // limit Claude Code na kontekst z jednego hooka
const BUDGET = 9600; // celujemy niżej, żeby różnica w liczeniu znaków nie skończyła się ucięciem
const DRIFT_RESERVE = 350; // miejsce na ostrzeżenie o plikach nowszych niż plan
const SUMMARY_LIMIT = 300; // podsumowanie etapu ma być krótkie; dłuższe to już dziennik
const PLAN_LINE_LIMIT = 750; // powyżej tego plan zaczyna puchnąć od dopisków
const MARK_START = '<!-- BRIEFING:START';
const MARK_END = '<!-- BRIEFING:END';
// .cache to pliki robocze narzędzi (profil przeglądarki: tysiące plików) — nie są stanem projektu.
const SKIPPED_DIRS = new Set(['.git', '.claude', '.cache', 'node_modules']);
const DRIFT_TOLERANCE_MS = 60_000;
const MAX_VISITED_FILES = 5000; // bezpiecznik: hook ma być szybki także w rozrośniętym projekcie
const STDIN_TIMEOUT_MS = 500; // nie czekamy dłużej na dane wejściowe hooka
// Rodziny rozpoznawane w identyfikatorze modelu rozmowy (do porównania).
const MODEL_FAMILIES = ['fable', 'opus', 'sonnet', 'haiku'];
// Co wolno wpisać w wierszu „Model i moc” — decyzja D-19 użytkownika: opus do
// budowy, fable do kreatywnego podejścia, moc nie niższa niż high. Zmiana tej
// decyzji to zmiana tych dwóch list.
const ALLOWED_MODELS = ['opus', 'fable'];
const ALLOWED_EFFORTS = ['high', 'xhigh', 'max'];
const STAGE_STATUSES = ['TODO', 'IN PROGRESS', 'BLOCKED', 'DONE'];

function parsePlan(text) {
  const lines = text.split(/\r?\n/);
  const problems = [];

  // Nagłówki zbieramy poza blokami kodu: drzewo katalogów w planie zawiera
  // znaki '#', które bez tego wyglądałyby jak nagłówki.
  const headings = [];
  let inFence = false;
  lines.forEach((line, index) => {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      return;
    }
    if (inFence) return;
    const match = /^(#{2,3})\s+(.+?)\s*$/.exec(line);
    if (match) headings.push({ level: match[1].length, title: match[2], line: index, end: index });
  });

  // Sekcja kończy się przed następnym nagłówkiem tego samego lub wyższego
  // poziomu; końcowe puste wiersze i linie poziome nie należą do treści.
  headings.forEach((heading, index) => {
    const next = headings.slice(index + 1).find((other) => other.level <= heading.level);
    let end = (next ? next.line : lines.length) - 1;
    while (end > heading.line && /^(\s*|-{3,}\s*)$/.test(lines[end])) end -= 1;
    heading.end = end;
  });

  const startIndex = lines.findIndex((line) => line.trim().startsWith(MARK_START));
  const endIndex = lines.findIndex((line) => line.trim().startsWith(MARK_END));
  let core = '';
  if (startIndex === -1 || endIndex <= startIndex) {
    problems.push('brak znaczników BRIEFING:START / BRIEFING:END wokół sekcji 0');
  } else {
    core = lines.slice(startIndex + 1, endIndex).join('\n').trim();
  }

  // Jedyne pole stanu, które musi być utrzymywane ręcznie: numer aktywnego
  // etapu. Postęp wynika z pól wyboru zadań, więc nie ma osobnego wpisu,
  // który mógłby się z nimi rozjechać.
  const stageCell = /^\|\s*Aktywny etap\s*\|\s*(.*?)\s*\|\s*$/m.exec(core);
  const stageMatch = /^\d+/.exec(stageCell ? stageCell[1] : '');
  const activeStage = stageMatch ? Number(stageMatch[0]) : null;
  if (activeStage === null) problems.push('w „Stanie bieżącym” brak liczby w wierszu „Aktywny etap”');

  const stages = new Map();
  const models = new Map();
  for (const heading of headings) {
    const match = heading.level === 3 ? /^Etap\s+(\d+)\b/.exec(heading.title) : null;
    if (!match) continue;
    const number = Number(match[1]);
    stages.set(number, heading);
    const modelLine = lines.slice(heading.line, heading.end + 1).find((line) => /^\*\*Model i moc:\*\*/.test(line));
    const modelMatch = /^\*\*Model i moc:\*\*\s*([a-z]+)\s*·\s*([a-z]+)/i.exec(modelLine ?? '');
    if (modelMatch) models.set(number, { model: modelMatch[1].toLowerCase(), effort: modelMatch[2].toLowerCase() });
  }

  const tasks = [];
  lines.forEach((line, index) => {
    const match = /^\s*-\s+\[([ xX])\]\s+\*\*(E(\d+)-\d+)\s*([^*]*)\*\*/.exec(line);
    if (match) {
      tasks.push({ id: match[2], stage: Number(match[3]), title: match[4].trim(), done: match[1] !== ' ', line: index });
    }
  });

  // Tabela statusów: | N. Nazwa etapu | STATUS | podsumowanie |. To jedyna
  // „pamięć” o zakończonych etapach, dlatego jej zwięzłość pilnuje --sprawdz.
  const statuses = new Map();
  const statusHeading = headings.find((heading) => heading.level === 3 && /Status etapów/i.test(heading.title));
  if (statusHeading) {
    for (const line of lines.slice(statusHeading.line, statusHeading.end + 1)) {
      const match = /^\|\s*(\d+)\.\s*([^|]*?)\s*\|\s*([^|]*?)\s*\|\s*(.*?)\s*\|\s*$/.exec(line);
      if (match) statuses.set(Number(match[1]), { name: match[2], status: match[3], summary: match[4] });
    }
  } else {
    problems.push('brak podsekcji „Status etapów”');
  }

  return { lines, headings, core, activeStage, stages, models, tasks, statuses, problems };
}

function stageInfo(plan, number) {
  const heading = plan.stages.get(number) ?? null;
  const tasks = plan.tasks.filter((task) => task.stage === number);
  return {
    number,
    heading,
    title: heading ? heading.title.replace(/^Etap\s+\d+\s*[—–-]\s*/, '') : null,
    tasks,
    done: tasks.filter((task) => task.done).length,
    next: tasks.find((task) => !task.done) ?? null,
    model: plan.models.get(number) ?? null,
  };
}

// Porównujemy rodzinę modelu, nie pełny identyfikator: plan mówi „opus”,
// a Claude Code podaje np. „claude-opus-5-5”. Gdy identyfikator nie zawiera
// żadnej znanej rodziny, niczego nie twierdzimy.
function compareModel(recommended, sessionModel) {
  if (!recommended || !sessionModel) return 'unknown';
  const id = String(sessionModel).toLowerCase();
  const family = MODEL_FAMILIES.find((name) => id.includes(name));
  if (!family) return 'unknown';
  return family === recommended.model ? 'match' : 'mismatch';
}

function formatDate(timestampMs) {
  const date = new Date(timestampMs);
  const pad = (value) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

// Blok wyliczany przy każdym starcie — nikt go nie utrzymuje ręcznie.
function sessionBlock(plan, stageNumber, sessionModel) {
  const stage = stageInfo(plan, stageNumber);
  const name = stage.title ? ` — ${stage.title}` : '';
  const progress = stage.tasks.length ? `zadania ${stage.done}/${stage.tasks.length}` : 'brak zadań';
  const next = stage.next
    ? `pierwsze niezrobione: ${stage.next.id} ${stage.next.title}`
    : 'wszystkie zadania odhaczone — zamknij etap według listy „Koniec etapu”';
  const rows = ['## To okno rozmowy', `- Etap ${stageNumber}${name} · ${progress} · ${next}.`];

  if (stage.model) {
    const recommended = `${stage.model.model} · ${stage.model.effort}`;
    const verdict = compareModel(stage.model, sessionModel);
    if (verdict === 'match') {
      rows.push(`- Zalecany model i moc: ${recommended}. Model tej rozmowy (${sessionModel}) jest zgodny; mocy hook nie widzi.`);
    } else if (verdict === 'mismatch') {
      rows.push(`- Zalecany model i moc: ${recommended}. Model tej rozmowy to ${sessionModel} — inny niż zalecany; powiedz o tym użytkownikowi, zanim zaczniesz.`);
    } else {
      rows.push(`- Zalecany model i moc: ${recommended}. Hook nie zna modelu tej rozmowy — sprawdź go sam i przy różnicy powiedz o tym użytkownikowi, zanim zaczniesz.`);
    }
  }

  const previous = plan.statuses.get(stageNumber - 1);
  if (previous && previous.summary) {
    rows.push(`- Poprzedni etap (${stageNumber - 1}): ${previous.status} — ${previous.summary}`);
  }
  return rows.join('\n');
}

// Mapa pozwala asystentowi przeczytać dokładnie potrzebny fragment planu
// (Read z offset/limit) zamiast całego pliku.
function buildMap(plan) {
  const range = (heading) => `${heading.line + 1}–${heading.end + 1}`;
  const sections = plan.headings
    .filter((heading) => heading.level === 2)
    .map((heading) => `${heading.title.replace(/^(\d+)\.\s*/, '§$1 ')} ${range(heading)}`);
  const subsections = plan.headings
    .filter((heading) => heading.level === 3 && /^[1-9]\d*\.\d+\s/.test(heading.title))
    .map((heading) => `${heading.title.split(/\s+/)[0]} ${range(heading)}`);
  const stages = [...plan.stages.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([number, heading]) => `E${number} ${range(heading)}`);
  return [
    `## Mapa planu — numery wierszy w ${PLAN_NAME}`,
    'Czytaj punktowo (Read z offset/limit), nie cały plik.',
    `Sekcje: ${sections.join(' · ')}`,
    `Podsekcje: ${subsections.join(' · ')}`,
    `Etapy: ${stages.join(' · ')}`,
  ].join('\n');
}

// Trzy warianty sekcji etapu, od pełnego do samego odsyłacza. Skracamy etap,
// a nie sekcję 0, bo zasady i stan są ważniejsze niż szczegóły zadań, które
// da się doczytać z pliku.
function stageVariants(plan, stageNumber) {
  const heading = plan.stages.get(stageNumber);
  if (!heading) {
    return [`## Aktywny etap\n\nW planie nie ma sekcji „### Etap ${stageNumber}” — popraw „Stan bieżący” albo nagłówek etapu.`];
  }
  const sectionLines = plan.lines.slice(heading.line, heading.end + 1);
  const range = `wiersze ${heading.line + 1}–${heading.end + 1} planu`;
  const titlesOnly = sectionLines
    .filter((line, index) => index === 0 || /^\s*-\s+\[[ xX]\]/.test(line))
    .map((line) => line.replace(/^(\s*-\s+\[[ xX]\]\s+\*\*[^*]+\*\*).*$/, '$1'));
  return [
    `## Aktywny etap (${range})\n\n${sectionLines.join('\n')}`,
    `## Aktywny etap — tylko lista zadań; przed pracą przeczytaj pełną sekcję (${range})\n\n${titlesOnly.join('\n')}`,
    `## Aktywny etap\n\nSekcja etapu nie zmieściła się w briefingu — przed pracą przeczytaj ${range}.`,
  ];
}

// Zwraca tekst briefingu i poziom skrócenia: 0 = pełny, 1 = etap jako lista
// zadań, 2 = etap jako odsyłacz, 3 = ucięta sekcja 0.
function compose(plan, stageNumber, planMtime, driftNote, sessionModel) {
  const header = [
    '# LIVE CREATURE — BRIEFING SESJI',
    `Zbudowany automatycznie z pliku ${PLAN_NAME} — jedynego źródła prawdy o projekcie (ostatnia zmiana planu: ${formatDate(planMtime)}). Jeśli w rozmowie jest starszy briefing, obowiązuje ten.`,
  ].join('\n');
  const session = sessionBlock(plan, stageNumber, sessionModel);
  const map = buildMap(plan);
  const variants = stageVariants(plan, stageNumber);
  const assemble = (core, stageBlock) =>
    [header, driftNote, session, core, stageBlock, map].filter(Boolean).join('\n\n');

  for (let level = 0; level < variants.length; level += 1) {
    const text = assemble(plan.core, variants[level]);
    if (text.length <= BUDGET) return { text, level };
  }

  // Ostateczność: sama sekcja 0 przekracza budżet. Ucinamy ją jawnie, bo
  // ciche ucięcie przez Claude Code zostawiłoby tylko 2 000 znaków bez mapy.
  const lastVariant = variants[variants.length - 1];
  const notice = '\n\n[UCIĘTO: sekcja 0 planu przekracza limit briefingu — skróć ją; pełna treść jest w pliku.]';
  const room = Math.max(0, BUDGET - assemble('', lastVariant).length - notice.length - 2);
  return { text: assemble(plan.core.slice(0, room) + notice, lastVariant), level: 3 };
}

// Pliki zmienione po ostatnim zapisie planu sygnalizują, że stan opisany
// w planie mógł się zestarzeć (np. ktoś poprawił kod ręcznie między rozmowami).
function filesNewerThanPlan(planMtime) {
  const newer = [];
  let visited = 0;
  const walk = (directory) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (visited >= MAX_VISITED_FILES) return;
      // Dowiązań nie śledzimy, żeby nie wyjść poza folder projektu.
      if (entry.isSymbolicLink() || SKIPPED_DIRS.has(entry.name)) continue;
      const fullPath = join(directory, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile() && fullPath !== PLAN_PATH) {
        visited += 1;
        if (statSync(fullPath).mtimeMs > planMtime + DRIFT_TOLERANCE_MS) {
          newer.push(relative(PROJECT_DIR, fullPath).replaceAll('\\', '/'));
        }
      }
    }
  };
  walk(PROJECT_DIR);
  return newer;
}

function loadPlan() {
  const planMtime = statSync(PLAN_PATH).mtimeMs;
  const plan = parsePlan(readFileSync(PLAN_PATH, 'utf8').replace(/^﻿/, ''));
  return { plan, planMtime };
}

function build(stageOverride, sessionModel) {
  const { plan, planMtime } = loadPlan();
  const stageNumber = stageOverride ?? plan.activeStage ?? 0;
  const newer = filesNewerThanPlan(planMtime);
  const shown = newer.slice(0, 6).join(', ');
  const rest = newer.length > 6 ? ` (+${newer.length - 6} innych)` : '';
  const driftNote = newer.length
    ? `> UWAGA: pliki zmienione po ostatniej aktualizacji planu — opisany niżej stan może być nieaktualny, zweryfikuj go przed pracą: ${shown}${rest}.`
    : '';
  const { text, level } = compose(plan, stageNumber, planMtime, driftNote, sessionModel);
  return { plan, stageNumber, newer, text, level, sessionModel };
}

// Jedno zdanie dla użytkownika na starcie okna: który etap, ile zrobione,
// jaki model i moc ustawić. Reszta tylko wtedy, gdy coś wymaga uwagi.
function summarize({ plan, stageNumber, newer, level, sessionModel }) {
  const stage = stageInfo(plan, stageNumber);
  const parts = [`Live Creature · etap ${stageNumber}${stage.title ? ` — ${stage.title}` : ''}`];
  parts.push(`zadania ${stage.done}/${stage.tasks.length}`);
  if (stage.model) parts.push(`zalecane: ${stage.model.model} · ${stage.model.effort}`);
  let message = `${parts.join(' · ')}.`;
  if (compareModel(stage.model, sessionModel) === 'mismatch') {
    message += ` To okno działa na ${sessionModel} — przełącz model, jeśli chcesz trzymać się zalecenia.`;
  }
  const notes = [...plan.problems];
  if (level === 1) notes.push('sekcja etapu skrócona do listy zadań');
  if (level === 2) notes.push('sekcja etapu pominięta, został odsyłacz');
  if (level === 3) notes.push('sekcja 0 ucięta — skróć ją w planie');
  if (newer.length) notes.push(`pliki nowsze niż plan: ${newer.length}`);
  if (notes.length) message += ` Uwagi: ${notes.join('; ')}.`;
  // Na końcu zawsze to samo: czym użytkownik zaczyna pracę w tym oknie.
  return `${message} Start: wklej polecenie START ETAPU (plan, §8.2).`;
}

// Claude Code podaje na wejściu hooka JSON (m.in. model rozmowy). Czytamy go
// z limitem czasu: gdyby wejście nie zostało zamknięte, hook i tak ma oddać
// briefing, tylko bez porównania modelu.
function readHookInput() {
  return new Promise((resolvePromise) => {
    const stdin = process.stdin;
    if (stdin.isTTY) {
      resolvePromise(null);
      return;
    }
    let raw = '';
    let settled = false;
    let timer = null;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      stdin.removeAllListeners('data');
      stdin.removeAllListeners('end');
      stdin.removeAllListeners('error');
      stdin.pause();
      try {
        // Potok Windows PowerShell dokleja na początku BOM (U+FEFF), którego JSON.parse nie przyjmuje.
        resolvePromise(JSON.parse(raw.replace(/^﻿/, '')));
      } catch {
        resolvePromise(null);
      }
    };
    timer = setTimeout(finish, STDIN_TIMEOUT_MS);
    stdin.setEncoding('utf8');
    stdin.on('data', (chunk) => {
      raw += chunk;
    });
    stdin.on('end', finish);
    stdin.on('error', finish);
  });
}

// Model rozmowy może przyjść jako napis albo jako obiekt (np. { id, display_name });
// bierzemy pierwszy napis, jaki jest. Brak modelu to nie błąd — briefing każe wtedy sprawdzić go ręcznie.
function sessionModelFrom(input) {
  const model = input?.model;
  if (typeof model === 'string') return model;
  if (model && typeof model === 'object') {
    if (typeof model.id === 'string') return model.id;
    if (typeof model.display_name === 'string') return model.display_name;
  }
  return undefined;
}

function emitForClaude(context, message) {
  const payload = {
    systemMessage: message,
    hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: context },
  };
  // Na wyjściu tylko ASCII (polskie litery jako \uXXXX): strona kodowa konsoli
  // Windows nie ma wtedy czego zepsuć po drodze do Claude Code.
  const json = JSON.stringify(payload).replace(
    /[\u007f-￿]/g,
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
  // Kończymy jawnie po opróżnieniu wyjścia: otwarte wejście nie może
  // przytrzymać procesu do limitu czasu hooka.
  process.stdout.write(json, () => process.exit(0));
}

function check() {
  const { plan, planMtime } = loadPlan();
  const errors = plan.problems.map((problem) => `${problem[0].toUpperCase()}${problem.slice(1)}.`);
  const warnings = [];
  const stageNumbers = [...plan.stages.keys()].sort((a, b) => a - b);

  if (plan.activeStage !== null && !plan.stages.has(plan.activeStage)) {
    errors.push(`Aktywny etap ${plan.activeStage} nie ma sekcji „### Etap ${plan.activeStage}”.`);
  }

  // Sekcja 0 może kazać użyć agenta projektu (np. audyt na koniec etapu). Brak jego pliku
  // wyszedłby dopiero przy zamykaniu etapu — tu wychodzi od razu.
  for (const [, agent] of plan.core.matchAll(/agent `([a-z0-9-]+)`/g)) {
    if (!existsSync(join(PROJECT_DIR, '.claude', 'agents', `${agent}.md`))) {
      errors.push(`Sekcja 0 odwołuje się do agenta „${agent}”, a nie ma pliku .claude/agents/${agent}.md.`);
    }
  }

  const ids = plan.tasks.map((task) => task.id);
  const duplicates = [...new Set(ids.filter((id, index) => ids.indexOf(id) !== index))];
  if (duplicates.length) errors.push(`Powtórzone identyfikatory zadań: ${duplicates.join(', ')}.`);

  const rows = [];
  for (const number of stageNumbers) {
    const stage = stageInfo(plan, number);
    const status = plan.statuses.get(number);

    if (!stage.model) {
      errors.push(`Etap ${number}: brak wiersza „**Model i moc:** model · moc”.`);
    } else {
      if (!ALLOWED_MODELS.includes(stage.model.model)) {
        errors.push(`Etap ${number}: model „${stage.model.model}” jest poza decyzją D-19 (dozwolone: ${ALLOWED_MODELS.join(', ')}).`);
      }
      if (!ALLOWED_EFFORTS.includes(stage.model.effort)) {
        errors.push(`Etap ${number}: moc „${stage.model.effort}” jest poza decyzją D-19 (dozwolone: ${ALLOWED_EFFORTS.join(', ')}).`);
      }
    }

    if (!status) {
      errors.push(`Etap ${number}: brak wiersza w tabeli „Status etapów”.`);
    } else {
      if (!STAGE_STATUSES.includes(status.status)) {
        errors.push(`Etap ${number}: nieznany status „${status.status}” (dozwolone: ${STAGE_STATUSES.join(', ')}).`);
      }
      if (status.summary.length > SUMMARY_LIMIT) {
        errors.push(`Etap ${number}: podsumowanie ma ${status.summary.length} znaków, limit to ${SUMMARY_LIMIT} — skróć je do dwóch zdań.`);
      }
      if (number === plan.activeStage && status.status === 'DONE') {
        errors.push(`Etap ${number} ma status DONE, a nadal jest aktywny — ustaw „Aktywny etap” na następny.`);
      }
      if (plan.activeStage !== null && number < plan.activeStage && status.status !== 'DONE') {
        warnings.push(`Etap ${number} poprzedza aktywny, a ma status ${status.status}.`);
      }
    }

    if (number === plan.activeStage && stage.tasks.length && stage.done === stage.tasks.length) {
      warnings.push(`Wszystkie zadania etapu ${number} są odhaczone — zamknij etap według listy „Koniec etapu”.`);
    }

    // Rozmiar liczymy dla najdłuższego wariantu wiersza o modelu, żeby wynik
    // nie zależał od tego, w jakim oknie akurat uruchomiono kontrolę.
    const { text, level } = compose(plan, number, planMtime, '', 'claude-model-inny-niz-zalecany');
    const previous = plan.statuses.get(number - 1);
    const reserve = DRIFT_RESERVE + (number > 0 && !(previous && previous.summary) ? SUMMARY_LIMIT + 40 : 0);
    let verdict = 'OK';
    if (level > 0) {
      verdict = 'ZA DŁUGI';
      errors.push(`Briefing dla etapu ${number} nie mieści się w ${BUDGET} znakach — skróć sekcję 0 albo sekcję tego etapu.`);
    } else if (text.length + reserve > BUDGET) {
      verdict = 'OK, mało zapasu';
      warnings.push(`Etap ${number}: briefing ma ${text.length} znaków i mało zapasu do limitu.`);
    }
    const marker = number === plan.activeStage ? '>' : ' ';
    const model = stage.model ? `${stage.model.model} · ${stage.model.effort}` : 'brak';
    rows.push(
      `${marker} etap ${number}: ${String(text.length).padStart(5)} znaków · zadania ${stage.done}/${stage.tasks.length} · ${status ? status.status : 'brak statusu'} · ${model} — ${verdict}`,
    );
  }

  if (plan.lines.length > PLAN_LINE_LIMIT) {
    warnings.push(`Plan ma ${plan.lines.length} wierszy (próg ${PLAN_LINE_LIMIT}) — usuń dopiski, które nie są stanem ani ustaleniem.`);
  }

  const active = plan.activeStage !== null ? stageInfo(plan, plan.activeStage) : null;
  const nextLabel = active && active.next ? `${active.next.id} ${active.next.title}` : 'brak';
  console.log(`Plan: ${PLAN_NAME} (${plan.lines.length} wierszy, zmieniony ${formatDate(planMtime)})`);
  console.log(`Sekcja 0: ${plan.core.length} znaków · budżet briefingu: ${BUDGET} · limit Claude Code: ${HARD_LIMIT}`);
  console.log(`Aktywny etap: ${plan.activeStage ?? '?'} · pierwsze niezrobione zadanie: ${nextLabel}`);
  console.log('Etapy (> = aktywny):');
  rows.forEach((row) => console.log(row));
  warnings.forEach((warning) => console.log(`OSTRZEŻENIE: ${warning}`));
  errors.forEach((error) => console.log(`BŁĄD: ${error}`));
  console.log(errors.length ? `WYNIK: ${errors.length} błąd(ów) — popraw plan.` : 'WYNIK: plan spójny i zwięzły, briefing mieści się w limicie.');
  process.exitCode = errors.length ? 1 : 0;
}

const args = process.argv.slice(2);
const valueAfter = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
const stageArg = Number(valueAfter('--etap'));
const stageOverride = args.includes('--etap') && Number.isInteger(stageArg) ? stageArg : undefined;
const cliMode = args.includes('--sprawdz') || args.includes('--podglad');

try {
  if (args.includes('--sprawdz')) {
    check();
  } else if (args.includes('--podglad')) {
    const result = build(stageOverride, valueAfter('--model'));
    console.log(result.text);
    console.log(`\n--- komunikat dla użytkownika: ${summarize(result)}`);
    console.log(`--- rozmiar: ${result.text.length}/${HARD_LIMIT} znaków`);
  } else {
    const input = await readHookInput();
    const result = build(undefined, sessionModelFrom(input));
    emitForClaude(result.text, summarize(result));
  }
} catch (error) {
  const message = `Live Creature: nie udało się zbudować briefingu (${error.message}).`;
  if (cliMode) {
    console.error(message);
    process.exitCode = 1;
  } else {
    // W trybie hooka kończymy kodem 0 i mówimy wprost, co się stało: błąd
    // skryptu nie może zablokować rozmowy ani przejść niezauważony.
    emitForClaude(
      `${message}\nPrzeczytaj ręcznie sekcję 0 i sekcję aktywnego etapu w pliku ${PLAN_NAME}, a użytkownikowi powiedz, że hook wymaga naprawy.`,
      message,
    );
  }
}
