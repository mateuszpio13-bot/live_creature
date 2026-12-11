// Testy skóry stworka (E6-06): rysunek przypięty do kręgosłupa deformuje się z węzłów i grubości,
// które pisze właściciel — rig u hosta, lustro u gościa (D-02). Zachowanie skóry w ruchu (ramka ciągła
// na granicach segmentów, tusz po wewnętrznej stronie łuku, grubość ze squash & stretch i oddechu)
// sprawdzają testy rig-a, który jej używa; tutaj — samo przejście węzły → kreski. Opis postaci pochodzi
// z prawdziwego parsera.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDrawing } from '../../src/creature/creature-parser.js';
import { createSkin } from '../../src/creature/skin.js';

function segment(x0, y0, x1, y1, n = 9) {
  const points = [];
  for (let i = 0; i < n; i += 1) {
    const f = i / (n - 1);
    points.push(x0 + (x1 - x0) * f, y0 + (y1 - y0) * f);
  }
  return points;
}

/** Opis pionowego stworka: ciało, ukośna kreska w poprzek i oko-kropka. */
function describeBody() {
  return parseDrawing({
    version: 1,
    width: 1000,
    height: 1000,
    strokes: [
      { id: 1, points: segment(500, 200, 500, 800, 25), lineWidth: 12 },
      { id: 2, points: segment(420, 400, 580, 480, 9), lineWidth: 9.5 },
      { id: 3, points: [540, 260], lineWidth: 8 },
    ],
  });
}

/** Największa odległość zdeformowanych punktów od punktów rysunku po przekształceniu `expected`. */
function maxDeviation(skin, description, expected = (x, y) => [x, y]) {
  let worst = 0;
  for (let s = 0; s < skin.strokes.length; s += 1) {
    const source = description.strokes[s].points;
    const deformed = skin.strokes[s].points;
    for (let i = 0; i < source.length; i += 2) {
      const [x, y] = expected(source[i], source[i + 1]);
      worst = Math.max(worst, Math.hypot(deformed[i] - x, deformed[i + 1] - y));
    }
  }
  return worst;
}

test('spoczynkowe węzły i grubość 1: skóra odtwarza rysunek co do punktu w kształcie dla renderera', () => {
  const description = describeBody();
  const skin = createSkin(description);
  assert.deepEqual([...skin.nodes], description.spine, 'węzły startują ze spoczynkowych');
  assert.equal(skin.widths.length, description.spine.length / 2, 'grubość w każdym węźle');
  assert.ok(skin.widths.every((width) => width === 1));
  skin.pose();
  assert.ok(maxDeviation(skin, description) < 1e-9, 'pierwsza poza to rysunek');
  const shape = ({ id, lineWidth, points }) => [id, lineWidth, points.length];
  assert.deepEqual(skin.strokes.map(shape), description.strokes.map(shape), 'id, grubość i liczba punktów z rysunku');
});

test('węzły pisze właściciel: kręgosłup przesunięty w całości przesuwa cały rysunek o tyle samo', () => {
  const description = describeBody();
  const skin = createSkin(description);
  for (let i = 0; i < skin.nodes.length; i += 2) {
    skin.nodes[i] += 120;
    skin.nodes[i + 1] -= 45;
  }
  skin.pose();
  assert.ok(maxDeviation(skin, description, (x, y) => [x + 120, y - 45]) < 1e-9);
});

test('kręgosłup obrócony w całości obraca rysunek i styczną z locate — lustro dostaje dowolną pozę', () => {
  const description = describeBody();
  const skin = createSkin(description);
  const [headX, headY] = description.spine;
  // Obrót o 90° wokół głowy: (x, y) → (headX − (y − headY), headY + (x − headX)).
  const rotate = (x, y) => [headX - (y - headY), headY + (x - headX)];
  for (let i = 0; i < skin.nodes.length; i += 2) {
    [skin.nodes[i], skin.nodes[i + 1]] = rotate(description.spine[i], description.spine[i + 1]);
  }
  skin.pose();
  assert.ok(maxDeviation(skin, description, rotate) < 1e-9, 'tusz obrócony razem z kręgosłupem');
  const target = { x: 0, y: 0 };
  skin.locate(0.5, 0, target);
  const [middleX, middleY] = rotate(
    description.axis.headX + description.axis.dirX * description.axis.length * 0.5,
    description.axis.headY + description.axis.dirY * description.axis.length * 0.5,
  );
  assert.ok(Math.hypot(target.x - middleX, target.y - middleY) < 1e-9, 'punkt w połowie osi');
  assert.ok(Math.abs(target.dirX + description.axis.dirY) < 1e-12, `styczna obrócona: ${target.dirX}`);
  assert.ok(Math.abs(target.dirY - description.axis.dirX) < 1e-12, `styczna obrócona: ${target.dirY}`);
});

test('grubość w węzłach mnoży odsunięcie w poprzek osi, a położenie wzdłuż osi zostaje', () => {
  const description = describeBody();
  const skin = createSkin(description);
  skin.widths.fill(1.25);
  skin.pose();
  const { headX, headY, dirX, dirY, normX, normY, length } = description.axis;
  let worst = 0;
  for (let s = 0; s < description.strokes.length; s += 1) {
    const { pins } = description.strokes[s];
    const out = skin.strokes[s].points;
    for (let i = 0; i < pins.length; i += 2) {
      // Przypięcie (s, d) parsera: punkt = głowa + dir·(s·length) + norm·d; grubość mnoży samo d.
      const x = headX + dirX * pins[i] * length + normX * pins[i + 1] * 1.25;
      const y = headY + dirY * pins[i] * length + normY * pins[i + 1] * 1.25;
      worst = Math.max(worst, Math.hypot(out[i] - x, out[i + 1] - y));
    }
  }
  assert.ok(worst < 1e-9, `odchyłka ${worst}`);
});
