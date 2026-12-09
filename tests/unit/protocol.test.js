import { test } from 'node:test';
import assert from 'node:assert/strict';
import { APP_CONFIG } from '../../src/config/app-config.js';
import { createDrawing, validateSnapshot } from '../../src/drawing/strokes.js';
import {
  PROTOCOL_VERSION,
  createGuestId,
  createMessageDecoder,
  encodeMessage,
  isValidGuestId,
} from '../../src/network/protocol.js';

const { maxFrameBytes, maxMessageBytes } = APP_CONFIG.network;
const { maxStrokes, maxPoints, maxStrokeId, maxRoleLength, minLineWidth, maxLineWidth } = APP_CONFIG.drawing;
const { shortSide, maxAspect } = APP_CONFIG.sheet;

const GUEST_ID = 'k3x9q2m7a1b4';
const hostSide = () => createMessageDecoder({ sender: 'guest' });
const guestSide = () => createMessageDecoder({ sender: 'host' });
const frame = (fields) => JSON.stringify({ protocol: PROTOCOL_VERSION, guestId: GUEST_ID, ...fields });
const part = (index, count, data, guestId = GUEST_ID) => frame({ type: 'part', guestId, index, count, data });

// Ramki jednej wiadomości po kolei przez dekoder; zwraca wynik ostatniej, a wcześniejsze muszą czekać.
function decodeAll(decoder, frames) {
  for (const item of frames.slice(0, -1)) assert.deepEqual(decoder.decode(item), { status: 'pending' });
  return decoder.decode(frames.at(-1));
}

const SMALL_DRAWING = {
  version: 1,
  width: 1000,
  height: 1833.3,
  strokes: [
    { id: 1, points: [120, 300, 135.5, 310], lineWidth: 6.5 },
    { id: 2, points: [400, 200], role: 'eye' },
  ],
};

// Po jednym przykładzie każdego typu, z nadawcą, który może go wysłać.
const SAMPLES = [
  ['guest', { type: 'hello', guestId: GUEST_ID }],
  ['host', { type: 'welcome', guestId: GUEST_ID }],
  ['host', { type: 'reject', guestId: GUEST_ID, reason: 'room-busy' }],
  ['host', { type: 'reject', guestId: GUEST_ID, reason: 'protocol' }],
  ['guest', { type: 'bye', guestId: GUEST_ID }],
  ['host', { type: 'bye', guestId: GUEST_ID }],
  ['guest', { type: 'snapshot', guestId: GUEST_ID, drawing: SMALL_DRAWING }],
  ['guest', { type: 'stroke-start', guestId: GUEST_ID, strokeId: 3, x: 0, y: 1833.3, lineWidth: 6.5 }],
  ['guest', { type: 'stroke-start', guestId: GUEST_ID, strokeId: 4, x: 5, y: 5 }], // bez grubości (starszy gość)
  ['guest', { type: 'stroke-points', guestId: GUEST_ID, strokeId: 3, from: 1, points: [410.5, 220, 412, 224.5] }],
  ['guest', { type: 'stroke-end', guestId: GUEST_ID, strokeId: 3 }],
  ['guest', { type: 'stroke-remove', guestId: GUEST_ID, strokeId: maxStrokeId }],
  ['host', { type: 'snapshot-request', guestId: GUEST_ID }],
  ['guest', { type: 'ping', guestId: GUEST_ID, seq: 0 }],
  ['host', { type: 'pong', guestId: GUEST_ID, seq: 41 }],
  ['host', { type: 'creature', guestId: GUEST_ID, alive: true }],
];

test('identyfikator gościa: losowy, poprawny i niepowtarzalny', () => {
  const ids = new Set();
  for (let i = 0; i < 1000; i += 1) {
    const id = createGuestId();
    assert.ok(isValidGuestId(id), id);
    assert.equal(id.length, 12);
    ids.add(id);
  }
  assert.equal(ids.size, 1000);
  assert.equal(createGuestId(() => 0), 'aaaaaaaaaaaa');
  for (const bad of ['', 'abc', 'ABCDEFGHIJKL', 'abcdefgh-ijk', 'a'.repeat(33), null, 12345678]) {
    assert.equal(isValidGuestId(bad), false, String(bad));
  }
});

test('każdy typ wiadomości przechodzi przez ramkę bez zmian, z wersją protokołu w kopercie', () => {
  for (const [sender, message] of SAMPLES) {
    const frames = encodeMessage(message);
    assert.equal(frames.length, 1, message.type);
    const raw = JSON.parse(frames[0]);
    assert.equal(raw.protocol, PROTOCOL_VERSION);
    assert.equal(raw.type, message.type);
    assert.equal(raw.guestId, GUEST_ID);
    const decoder = createMessageDecoder({ sender });
    assert.deepEqual(decoder.decode(frames[0]), { status: 'message', message }, message.type);
  }
});

test('nadawca wiadomości dobrze zbudowanej, ale nie swojej, nie jest przyjmowany', () => {
  for (const [sender, message] of SAMPLES) {
    if (['bye', 'ping', 'pong'].includes(message.type)) continue;
    const other = sender === 'guest' ? 'host' : 'guest';
    const result = createMessageDecoder({ sender: other }).decode(encodeMessage(message)[0]);
    assert.equal(result.error, 'wrong-direction', message.type);
  }
  // Statusy i pożegnanie wolno wysłać obu stronom.
  for (const sender of ['guest', 'host']) {
    const result = createMessageDecoder({ sender }).decode(encodeMessage({ type: 'ping', guestId: GUEST_ID, seq: 7 })[0]);
    assert.equal(result.status, 'message');
  }
  assert.throws(() => createMessageDecoder({ sender: 'peer' }), TypeError);
});

test('błędna wiadomość własna to błąd programu: wysyłanie rzuca TypeError', () => {
  const bad = [
    null,
    { type: 'nope', guestId: GUEST_ID },
    { type: 'part', guestId: GUEST_ID, index: 0, count: 2, data: 'x' },
    { type: 'toString', guestId: GUEST_ID },
    { type: 'hello', guestId: 'ZŁY' },
    { type: 'reject', guestId: GUEST_ID, reason: 'nie' },
    { type: 'stroke-start', guestId: GUEST_ID, strokeId: 0, x: 1, y: 1 },
    { type: 'stroke-start', guestId: GUEST_ID, strokeId: 1, x: Number.NaN, y: 1 },
    { type: 'stroke-start', guestId: GUEST_ID, strokeId: 1, x: 1, y: 1, lineWidth: minLineWidth - 0.1 },
    { type: 'stroke-start', guestId: GUEST_ID, strokeId: 1, x: 1, y: 1, lineWidth: '8' },
    { type: 'stroke-points', guestId: GUEST_ID, strokeId: 1, from: 0, points: [1, 1] },
    { type: 'stroke-points', guestId: GUEST_ID, strokeId: 1, from: 1, points: [1, 1, 1] },
    { type: 'stroke-points', guestId: GUEST_ID, strokeId: 1, from: 1, points: [1, , 2, 2] }, // dziura w tablicy
    { type: 'snapshot', guestId: GUEST_ID, drawing: { ...SMALL_DRAWING, version: 2 } },
    { type: 'creature', guestId: GUEST_ID, alive: 1 },
    { type: 'ping', guestId: GUEST_ID, seq: -1 },
  ];
  for (const message of bad) assert.throws(() => encodeMessage(message), TypeError, JSON.stringify(message));
});

test('śmieci z sieci: kod błędu zamiast wyjątku, a dekoder czyta dalej', () => {
  const decoder = hostSide();
  const cases = [
    [42, 'not-text'],
    [null, 'not-text'],
    [{ type: 'hello' }, 'not-text'],
    ['x'.repeat(maxFrameBytes + 1), 'too-large'],
    ['{', 'not-json'],
    ['', 'not-json'],
    ['[]', 'not-object'],
    ['null', 'not-object'],
    ['"hello"', 'not-object'],
    [JSON.stringify({ type: 'hello', guestId: GUEST_ID }), 'protocol-version'],
    [frame({ type: 'nope' }), 'unknown-type'],
    [frame({ type: '__proto__' }), 'unknown-type'],
    [frame({ type: 'constructor' }), 'unknown-type'],
    [frame({ type: { toString: 1 } }), 'unknown-type'],
    [frame({}), 'unknown-type'],
    [frame({ type: 'hello', guestId: 'ABCDEFGHIJKL' }), 'bad-guest-id'],
    [frame({ type: 'hello', guestId: null }), 'bad-guest-id'],
    [frame({ type: 'welcome' }), 'wrong-direction'],
    [frame({ type: 'stroke-start', strokeId: 1, x: -0.1, y: 5 }), 'bad-payload'],
    [frame({ type: 'stroke-start', strokeId: 1, x: '5', y: 5 }), 'bad-payload'],
    [frame({ type: 'stroke-start', strokeId: 1, x: 5, y: 1e9 }), 'bad-payload'],
    [frame({ type: 'stroke-start', strokeId: 1.5, x: 5, y: 5 }), 'bad-payload'],
    [frame({ type: 'stroke-start', strokeId: maxStrokeId + 1, x: 5, y: 5 }), 'bad-payload'],
    [frame({ type: 'stroke-start', strokeId: 1, x: 5, y: 5, lineWidth: maxLineWidth + 1 }), 'bad-payload'],
    [frame({ type: 'stroke-start', strokeId: 1, x: 5, y: 5, lineWidth: null }), 'bad-payload'],
    [frame({ type: 'snapshot', drawing: { ...SMALL_DRAWING, strokes: [{ id: 1, points: [5, 5], lineWidth: 0 }] } }), 'bad-payload'],
    [frame({ type: 'stroke-points', strokeId: 1, from: 1, points: [] }), 'bad-payload'],
    [frame({ type: 'stroke-points', strokeId: 1, from: 1, points: [1, null] }), 'bad-payload'],
    [frame({ type: 'stroke-points', strokeId: 1, from: 1, points: '1,2' }), 'bad-payload'],
    [frame({ type: 'stroke-points', strokeId: 1, points: [1, 2] }), 'bad-payload'],
    [frame({ type: 'stroke-end' }), 'bad-payload'],
    [frame({ type: 'snapshot' }), 'bad-payload'],
    [frame({ type: 'snapshot', drawing: { ...SMALL_DRAWING, strokes: [{ id: 1, points: [1001, 5] }] } }), 'bad-payload'],
    [frame({ type: 'ping', seq: 1.5 }), 'bad-payload'],
  ];
  for (const [input, error] of cases) {
    const result = decoder.decode(input);
    assert.equal(result.status, 'error', `${error}: ${String(input).slice(0, 60)}`);
    assert.equal(result.error, error, String(input).slice(0, 60));
    // Po każdym błędzie następna poprawna ramka jest czytana normalnie.
    assert.equal(decoder.decode(frame({ type: 'hello' })).status, 'message');
  }
  const snapshotProblem = decoder.decode(frame({ type: 'snapshot', drawing: { ...SMALL_DRAWING, version: 9 } }));
  assert.match(snapshotProblem.detail, /drawing: nieobsługiwana wersja formatu/);
});

test('inna wersja protokołu: błąd z wersją nadawcy, żeby aplikacja mogła powiedzieć „odśwież”', () => {
  const decoder = guestSide();
  assert.deepEqual(decoder.decode(JSON.stringify({ protocol: 2, type: 'welcome', guestId: GUEST_ID })), {
    status: 'error',
    error: 'protocol-version',
    version: 2,
    guestId: GUEST_ID,
  });
  assert.equal(decoder.decode(JSON.stringify({ protocol: 2, type: 'hello', guestId: 'ZŁY' })).guestId, undefined);
  // Nowsza wersja może mieć typy, których ta nie zna — liczy się wersja, nie nieznany typ.
  assert.equal(decoder.decode(JSON.stringify({ protocol: 2, type: 'nowy-typ' })).error, 'protocol-version');
  assert.equal(decoder.decode(JSON.stringify({ protocol: '1', type: 'welcome', guestId: GUEST_ID })).version, null);
});

test('odebrana wiadomość ma tylko znane pola, a JSON nie podmienia prototypów', () => {
  const decoder = hostSide();
  const text = '{"protocol":1,"type":"stroke-end","guestId":"k3x9q2m7a1b4","strokeId":4,"evil":1,"__proto__":{"polluted":true}}';
  const result = decoder.decode(text);
  assert.deepEqual(result, { status: 'message', message: { type: 'stroke-end', guestId: GUEST_ID, strokeId: 4 } });
  assert.equal(Object.getPrototypeOf(result.message), Object.prototype);
  assert.equal({}.polluted, undefined);

  const drawing = { ...SMALL_DRAWING, extra: 'x', strokes: [{ id: 1, points: [1, 2], lineWidth: 8, note: 'y' }, { id: 2, points: [3, 4] }] };
  const snapshot = decoder.decode(frame({ type: 'snapshot', drawing }));
  assert.deepEqual(snapshot.message.drawing, {
    ...SMALL_DRAWING,
    strokes: [{ id: 1, points: [1, 2], lineWidth: 8 }, { id: 2, points: [3, 4] }],
  });
  // Wysyłanie też przepuszcza tylko pola K-1.
  assert.deepEqual(JSON.parse(encodeMessage({ type: 'snapshot', guestId: GUEST_ID, drawing })[0]).drawing, snapshot.message.drawing);
});

// Największy rysunek w limitach K-1: najwięcej kresek i punktów, najdłuższe liczby, identyfikatory, grubości i role.
function largestDrawing() {
  const width = shortSide * maxAspect;
  const strokes = [];
  const pointsPerStroke = maxPoints / maxStrokes;
  for (let i = 0; i < maxStrokes; i += 1) {
    const points = [];
    for (let p = 0; p < pointsPerStroke; p += 1) points.push(width - 0.1, shortSide - 0.1);
    strokes.push({ id: maxStrokeId - i, points, lineWidth: maxLineWidth - 0.1, role: 'r'.padEnd(maxRoleLength, 'x') });
  }
  return { version: 1, width, height: shortSide, strokes };
}

test('migawka maksymalnego rozmiaru idzie w częściach mieszczących się w ramce i wraca bez zmian', (t) => {
  const drawing = largestDrawing();
  assert.equal(validateSnapshot(drawing), null);
  const message = { type: 'snapshot', guestId: 'z'.repeat(32), drawing };
  const size = JSON.stringify({ protocol: PROTOCOL_VERSION, ...message }).length;
  t.diagnostic(`największa migawka: ${(size / 1024).toFixed(1)} KiB`);
  // Bez podziału nie zmieściłaby się nawet w limicie Chrome (256 KiB), a mieści się w limicie wiadomości.
  assert.ok(size > 256 * 1024 && size < maxMessageBytes, `${size}`);

  const frames = encodeMessage(message);
  assert.ok(frames.length > 1);
  for (const item of frames) assert.ok(item.length <= maxFrameBytes, `ramka ${item.length}`);
  t.diagnostic(`${frames.length} ramek, największa ${Math.max(...frames.map((item) => item.length))} znaków`);
  assert.deepEqual(decodeAll(hostSide(), frames), { status: 'message', message });
});

test('migawka z prawdziwego modelu: host wczytuje dokładnie rysunek gościa', () => {
  const guest = createDrawing();
  guest.setSheet({ width: 1000, height: 1500 });
  const first = guest.beginStroke(100.04, 200);
  guest.addPoint(first, 150, 260.26);
  guest.addPoint(first, 2000, -5); // przyklejony do krawędzi
  const second = guest.beginStroke(500, 500);
  guest.removeStroke(second);
  guest.beginStroke(10, 10, { lineWidth: 4.3, role: 'eye' });

  const result = hostSide().decode(encodeMessage({ type: 'snapshot', guestId: GUEST_ID, drawing: guest.snapshot() })[0]);
  const host = createDrawing();
  host.load(result.message.drawing);
  assert.deepEqual(host.snapshot(), guest.snapshot());
});

test('części: tylko kolejno, bez przeplatania i w granicach rozmiaru', () => {
  const text = frame({ type: 'stroke-end', strokeId: 9 });
  const [a, b] = [text.slice(0, 20), text.slice(20)];
  const decoder = hostSide();
  const ok = { status: 'message', message: { type: 'stroke-end', guestId: GUEST_ID, strokeId: 9 } };
  assert.deepEqual(decodeAll(decoder, [part(0, 2, a), part(1, 2, b)]), ok);

  const broken = [
    [[part(1, 2, b)], 'bad-part'],
    [[part(0, 2, a), part(0, 2, a)], 'bad-part'],
    [[part(0, 2, a), part(1, 3, b)], 'bad-part'],
    [[part(0, 2, a), part(1, 2, b, 'innygosc123')], 'bad-part'],
    [[part(0, 2, a), frame({ type: 'hello' })], 'bad-part'],
    [[part(0, 1, text)], 'bad-part'],
    [[part(0, 2, '')], 'bad-part'],
    [[part(0, 1e6, a)], 'bad-part'],
    [[part(0, 2, a), part(1, 2, 'zepsuty')], 'not-json'],
    [[part(0, 2, part(0, 2, 'x').slice(0, 30)), part(1, 2, part(0, 2, 'x').slice(30))], 'bad-part'],
    [[part(0, 2, a), part(1, 2, b.replace('k3x9q2m7a1b4', 'inny0gosc000'))], 'bad-part'],
    [[part(0, 2, a), JSON.stringify({ protocol: 2, type: 'part' })], 'protocol-version'],
  ];
  for (const [frames, error] of broken) {
    const result = decodeAll(decoder, frames);
    assert.equal(result.error, error, frames.join(' | ').slice(0, 120));
    // Po błędzie zaczęta wiadomość przepada, a następna dochodzi normalnie.
    assert.deepEqual(decodeAll(decoder, [part(0, 2, a), part(1, 2, b)]), ok);
  }
});

test('części: suma ponad limit wiadomości jest odrzucana, zanim zajmie pamięć', () => {
  const decoder = hostSide();
  const chunk = 'x'.repeat(15_000);
  const count = Math.ceil(maxMessageBytes / chunk.length) + 1;
  let result;
  for (let index = 0; index < count; index += 1) {
    result = decoder.decode(part(index, count, chunk));
    if (result.status !== 'pending') break;
  }
  assert.equal(result.error, 'too-large');
});
