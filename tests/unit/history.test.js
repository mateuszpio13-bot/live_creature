import { test } from 'node:test';
import assert from 'node:assert/strict';
import { APP_CONFIG } from '../../src/config/app-config.js';
import { createHistory } from '../../src/drawing/history.js';
import { createDrawing, sheetFrame, validateSnapshot } from '../../src/drawing/strokes.js';

const { maxStrokes } = APP_CONFIG.drawing;

/**
 * Wygląd rysunku: kreski bez identyfikatorów i bez kolejności. Cofnięcie starcia przywraca kreski z nowymi
 * numerami i na końcu rysunku, a przy jednym kolorze ani numer, ani kolejność nie zmieniają obrazu.
 */
function picture(drawing) {
  return drawing.snapshot().strokes.map(({ id, ...stroke }) => JSON.stringify(stroke)).sort();
}

/** Kreska z punktów (jak z wejścia pióra). */
function draw(drawing, points, lineWidth = 9.5) {
  const id = drawing.beginStroke(points[0], points[1], { lineWidth });
  for (let i = 2; i < points.length; i += 2) drawing.addPoint(id, points[i], points[i + 1]);
  drawing.endStroke(id);
  return id;
}

/** Starcie: dotknięcie, ruchy po kolejnych punktach drogi i puszczenie. */
function erase(history, path) {
  history.eraseAlong([path[0], path[1], path[0], path[1]]);
  for (let i = 2; i < path.length; i += 2) history.eraseAlong([path[i - 2], path[i - 1], path[i], path[i + 1]]);
  history.endErase();
}

function setup() {
  const drawing = createDrawing();
  const history = createHistory(drawing, { radius: 40 });
  return { drawing, history };
}

test('„Cofnij” usuwa narysowane kreski od ostatniej; bez czynności nic nie robi', () => {
  const { drawing, history } = setup();
  assert.equal(history.canUndo, false);
  assert.equal(history.undo(), false);
  const first = draw(drawing, [100, 100, 300, 100]);
  draw(drawing, [100, 300, 300, 300]);
  assert.equal(history.canUndo, true);
  assert.equal(history.undo(), true);
  assert.deepEqual(drawing.strokes.map((stroke) => stroke.id), [first]);
  assert.equal(history.undo(), true);
  assert.equal(drawing.isEmpty, true);
  assert.equal(history.canUndo, false);
});

test('starcie od dotknięcia do puszczenia to jedna czynność; cofnięcie przywraca kreski sprzed starcia', () => {
  const { drawing, history } = setup();
  draw(drawing, [100, 100, 500, 100, 900, 100]);
  draw(drawing, [100, 400, 900, 400]);
  const before = picture(drawing);
  // Jedno pociągnięcie gumką w poprzek obu kresek, wieloma ruchami (kawałki z pierwszych ruchów tnie się dalej).
  erase(history, [500, 50, 500, 150, 520, 250, 500, 350, 500, 450, 540, 450]);
  assert.equal(drawing.strokes.length, 4, 'każda kreska rozcięta na dwa kawałki');
  assert.notDeepEqual(picture(drawing), before);
  history.undo();
  assert.deepEqual(picture(drawing), before, 'jedno „Cofnij” — całe starcie');
  history.undo();
  history.undo();
  assert.equal(drawing.isEmpty, true, 'potem kreski po kolei, także te przywrócone (z nowymi numerami)');
  assert.equal(history.canUndo, false);
});

test('cofanie kolejnych starć przywraca każdy wcześniejszy stan — także kawałki pocięte drugi raz', () => {
  const { drawing, history } = setup();
  draw(drawing, [0, 500, 1000, 500]);
  const drawn = picture(drawing);
  erase(history, [300, 500]);
  const afterFirst = picture(drawing);
  erase(history, [700, 500]); // tnie kawałek z pierwszego starcia
  erase(history, [0, 500, 1000, 500]); // ściera wszystko
  assert.equal(drawing.isEmpty, true);
  assert.equal(history.canUndo, true, 'pusta kartka po starciu — jest co cofnąć');
  history.undo();
  history.undo();
  assert.deepEqual(picture(drawing), afterFirst);
  history.undo();
  assert.deepEqual(picture(drawing), drawn);
  history.undo();
  assert.equal(drawing.isEmpty, true);
});

test('kreska przywrócona po cofnięciu starcia ma nowy numer — jej cofnięcie usuwa właściwą kreskę', () => {
  const { drawing, history } = setup();
  const keep = draw(drawing, [100, 900, 900, 900]);
  const target = draw(drawing, [100, 100, 900, 100]);
  erase(history, [500, 100]);
  history.undo(); // starcie
  assert.equal(drawing.getStroke(target), undefined, 'przywrócona kreska nie ma starego numeru');
  history.undo(); // rysowanie drugiej kreski — wskazuje teraz jej nowy numer
  assert.deepEqual(drawing.strokes.map((stroke) => stroke.id), [keep]);
});

test('losowe rysowanie, starcia i cofnięcia: każde „Cofnij” wraca dokładnie do stanu sprzed czynności', () => {
  const { drawing, history } = setup();
  drawing.setSheet(sheetFrame(360, 560));
  let seed = 3;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const walk = (steps, size) => {
    let [x, y] = [random() * drawing.width, random() * drawing.height];
    const path = [x, y];
    for (let i = 0; i < steps; i += 1) {
      [x, y] = [x + random() * size - size / 2, y + random() * size - size / 2];
      path.push(x, y);
    }
    return path;
  };
  const states = []; // wygląd przed każdą czynnością na stosie
  let undone = 0;
  let erasures = 0;
  for (let round = 0; round < 400; round += 1) {
    const roll = random();
    if (roll < 0.3 && history.canUndo) {
      history.undo();
      assert.deepEqual(picture(drawing), states.pop(), `runda ${round}: cofnięcie`);
      undone += 1;
    } else if (roll < 0.6 && !drawing.isEmpty) {
      const before = picture(drawing);
      erase(history, walk(1 + Math.floor(random() * 6), 120));
      if (JSON.stringify(picture(drawing)) !== JSON.stringify(before)) {
        states.push(before);
        erasures += 1;
      }
    } else {
      states.push(picture(drawing));
      draw(drawing, walk(Math.floor(random() * 20), 80), 3 + random() * 30);
    }
    assert.equal(history.canUndo, states.length > 0, `runda ${round}: canUndo`);
    assert.equal(validateSnapshot(drawing.snapshot()), null);
  }
  assert.ok(undone > 50 && erasures > 50, `cofnięć ${undone}, starć ${erasures}`);
  while (history.undo()) assert.deepEqual(picture(drawing), states.pop());
  assert.equal(drawing.isEmpty, true);
  assert.equal(states.length, 0);
});

test('promień gumki można podać dla każdego ruchu (mysz — mniejsza gumka)', () => {
  const { drawing, history } = setup(); // domyślnie 40
  draw(drawing, [0, 100, 1000, 100], 10);
  history.eraseAlong([500, 100, 500, 100], 20);
  history.endErase();
  // Końce kawałków w odległości promień + pół grubości od gumki: 20 + 5.
  assert.deepEqual(drawing.strokes.map((stroke) => stroke.points), [[0, 100, 475, 100], [525, 100, 1000, 100]]);
  history.eraseAlong([200, 100, 200, 100]);
  history.endErase();
  assert.deepEqual(drawing.strokes.map((stroke) => stroke.points).at(-2), [0, 100, 155, 100], 'bez podania — promień z createHistory');
});

test('starcie, które niczego nie dotknęło, nie jest czynnością', () => {
  const { drawing, history } = setup();
  const id = draw(drawing, [100, 100, 200, 100]);
  erase(history, [800, 800, 850, 850]);
  history.undo();
  assert.equal(drawing.getStroke(id), undefined, '„Cofnij” cofnęło rysowanie, a nie puste starcie');
});

test('cofnięcie w trakcie starcia kończy je — dalsze ruchy to nowa czynność', () => {
  const { drawing, history } = setup();
  draw(drawing, [0, 100, 1000, 100]);
  draw(drawing, [0, 500, 1000, 500]);
  history.eraseAlong([300, 100, 300, 100]);
  const cut = picture(drawing);
  history.eraseAlong([300, 100, 600, 100]);
  history.undo();
  assert.equal(drawing.strokes.length, 2, 'cofnięte całe dotychczasowe starcie');
  history.eraseAlong([600, 500, 600, 500]); // ten sam palec dalej, ale już nowa czynność
  history.endErase();
  history.undo();
  assert.equal(drawing.strokes.length, 2);
  assert.notDeepEqual(picture(drawing), cut);
});

test('wyczyszczenie i nowa kartka zaczynają historię od nowa', () => {
  const { drawing, history } = setup();
  let notified = 0;
  history.subscribe(() => (notified += 1));
  draw(drawing, [100, 100, 200, 100]);
  assert.equal(notified, 1);
  drawing.clear();
  assert.equal(history.canUndo, false);
  assert.equal(notified, 2);
  drawing.setSheet(sheetFrame(400, 800));
  assert.equal(notified, 2, 'pusta historia — bez powiadomienia');
  draw(drawing, [100, 100, 200, 100]);
  drawing.load({ version: 1, width: 1000, height: 1000, strokes: [] });
  assert.equal(history.canUndo, false);
});

test('przy limicie kresek gumka usuwa kreskę w całości, a cofnięcie ją przywraca', () => {
  const { drawing, history } = setup();
  for (let i = 0; i < maxStrokes - 1; i += 1) draw(drawing, [900, 900]);
  draw(drawing, [0, 100, 1000, 100]);
  const before = picture(drawing);
  erase(history, [500, 100]);
  assert.equal(drawing.strokes.length, maxStrokes - 1, 'kawałki by się nie zmieściły — kreska znika');
  history.undo();
  assert.deepEqual(picture(drawing), before);
});

test('zmiany robione przez historię nie są czynnościami, a w trakcie cofania canUndo jest jeszcze prawdą', () => {
  const { drawing, history } = setup();
  draw(drawing, [100, 100, 900, 100]);
  erase(history, [500, 100]);
  const seen = [];
  drawing.subscribe(() => seen.push(history.canUndo));
  history.undo(); // starcie
  history.undo(); // rysowanie
  assert.equal(drawing.isEmpty, true);
  assert.equal(history.canUndo, false, 'kawałki i przywrócona kreska nie trafiły do historii jako rysowanie');
  assert.ok(seen.length > 0 && seen.every(Boolean), 'widok nie dopasuje pustej na chwilę kartki w trakcie cofania');
});

test('po destroy historia niczego nie zapisuje', () => {
  const { drawing, history } = setup();
  history.destroy();
  draw(drawing, [100, 100, 200, 100]);
  assert.equal(history.canUndo, false);
});
