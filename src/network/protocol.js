// Protokół wiadomości host–gość — kontrakt K-2 (§3.4). Czysta logika bez DOM i bez sieci: zamienia
// wiadomość na ramki tekstowe kanału danych i z powrotem. Każda odebrana ramka jest sprawdzana, zanim
// pójdzie dalej, a dane z sieci nigdy nie kończą się wyjątkiem. Format nie zależy od PeerJS (D-11):
// transport przenosi tylko napisy.

import { APP_CONFIG } from '../config/app-config.js';
import { isValidLineWidth, validateSnapshot } from '../drawing/strokes.js';
import { randomString } from '../utils/random.js';

/**
 * Wersja protokołu. Pola koperty — `protocol`, `type`, `guestId` — nie zmieniają znaczenia między
 * wersjami, więc każda strona sama rozpozna wiadomość z innej wersji aplikacji, zamiast ją zgadywać.
 */
export const PROTOCOL_VERSION = 1;

const { maxFrameBytes, maxMessageBytes } = APP_CONFIG.network;
const { shortSide, minAspect, maxAspect } = APP_CONFIG.sheet;
const { maxPoints, maxStrokeId } = APP_CONFIG.drawing;

// Identyfikator gościa nic nie znaczy — ma tylko odróżniać gości. Same małe litery i cyfry: tekst
// protokołu zostaje w ASCII, więc rozmiar ramki w znakach to jej rozmiar w bajtach.
const GUEST_ID_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';
const GUEST_ID_LENGTH = 12;
const GUEST_ID_PATTERN = /^[a-z0-9]{8,32}$/;

// Punkt dalej niż najdłuższy możliwy bok kartki (K-1) to śmieci niezależnie od kartki odbiorcy;
// bliższy przytnie do kartki sam model rysunku.
const MAX_COORDINATE = shortSide * Math.max(maxAspect, 1 / minAspect);

const PART_TYPE = 'part';
// Zapas na kopertę części (typ, guestId, numery) — z nadmiarem; sprawdza to test.
const PART_ENVELOPE_RESERVE = 256;
// Wycinek tekstu wiadomości w jednej części. Zapisany jako napis JSON rośnie najwyżej dwukrotnie:
// tekst wiadomości to ASCII bez znaków sterujących, a ucieczki wymagają tylko „"” i „\”.
const PART_DATA_LENGTH = Math.floor((maxFrameBytes - PART_ENVELOPE_RESERVE) / 2);
const MAX_PARTS = Math.ceil(maxMessageBytes / PART_DATA_LENGTH);

const GUEST = 'guest';
const HOST = 'host';
const ANY = 'any';

const isPlainObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isCoordinate = (value) => typeof value === 'number' && value >= 0 && value <= MAX_COORDINATE;
const problemIf = (bad, problem) => (bad ? problem : null);
// Krótki opis wartości z sieci do komunikatu. Bez String(): obiekt z polem „toString” rzuciłby wyjątek.
const describe = (value) => (typeof value === 'string' ? value.slice(0, 40) : typeof value);

// Pole wiadomości: sprawdzenie (opis problemu albo null) i kopia, która trafia do ramki lub do odbiorcy.
const field = (check, copy = (value) => value) => ({ check, copy });
// Pole, którego może nie być (np. dodane w nowszej wersji aplikacji); brak nie trafia do kopii.
const optional = ({ check, copy }) => field((value) => (value === undefined ? null : check(value)), copy);

const strokeIdField = field((value) =>
  problemIf(!(Number.isInteger(value) && value >= 1 && value <= maxStrokeId), 'nieprawidłowy identyfikator kreski'),
);
const coordinateField = field((value) => problemIf(!isCoordinate(value), 'nieprawidłowa współrzędna'));
// Punkt 0 przychodzi w `stroke-start`, więc dopisywanie zaczyna się najwcześniej od punktu 1.
const pointNumberField = field((value) =>
  problemIf(!(Number.isInteger(value) && value >= 1 && value < maxPoints), 'nieprawidłowy numer punktu'),
);
const pointsField = field((value) => {
  if (!Array.isArray(value) || value.length === 0 || value.length % 2 !== 0 || value.length > maxPoints * 2) {
    return 'nieprawidłowa lista punktów';
  }
  // Pętla po indeksach, a nie every(): dziura w tablicy też jest błędem.
  for (let i = 0; i < value.length; i += 1) if (!isCoordinate(value[i])) return 'nieprawidłowa współrzędna';
  return null;
});
const lineWidthField = field((value) => problemIf(!isValidLineWidth(value), 'nieprawidłowa grubość kreski'));
const seqField = field((value) => problemIf(!(Number.isSafeInteger(value) && value >= 0), 'nieprawidłowy numer'));
const aliveField = field((value) => problemIf(typeof value !== 'boolean', 'oczekiwano true albo false'));
const oneOfField = (...allowed) => field((value) => problemIf(!allowed.includes(value), 'nieznana wartość'));
// Migawka K-1 sprawdzana przez model rysunku; dalej idą tylko pola K-1, bez obcych dodatków.
const drawingField = field(validateSnapshot, ({ version, width, height, strokes }) => ({
  version,
  width,
  height,
  strokes: strokes.map(({ id, points, lineWidth, role }) => ({
    id,
    points,
    ...(lineWidth === undefined ? {} : { lineWidth }),
    ...(role === undefined ? {} : { role }),
  })),
}));

/** Typy wiadomości K-2: kto może je nadać i jakie mają pola poza kopertą. */
const MESSAGE_TYPES = Object.freeze({
  // Inicjujące.
  hello: { from: GUEST, fields: {} },
  welcome: { from: HOST, fields: {} },
  reject: { from: HOST, fields: { reason: oneOfField('room-busy', 'protocol') } },
  bye: { from: ANY, fields: {} },
  // Dane rysowania.
  snapshot: { from: GUEST, fields: { drawing: drawingField } },
  'stroke-start': {
    from: GUEST,
    fields: { strokeId: strokeIdField, x: coordinateField, y: coordinateField, lineWidth: optional(lineWidthField) },
  },
  'stroke-points': { from: GUEST, fields: { strokeId: strokeIdField, from: pointNumberField, points: pointsField } },
  'stroke-end': { from: GUEST, fields: { strokeId: strokeIdField } },
  'stroke-remove': { from: GUEST, fields: { strokeId: strokeIdField } },
  // Polecenia hosta.
  'snapshot-request': { from: HOST, fields: {} },
  // Statusy.
  ping: { from: ANY, fields: { seq: seqField } },
  pong: { from: ANY, fields: { seq: seqField } },
  creature: { from: HOST, fields: { alive: aliveField } },
});

const typeSpec = (type) => (typeof type === 'string' && Object.hasOwn(MESSAGE_TYPES, type) ? MESSAGE_TYPES[type] : null);

function checkFields(value, fields) {
  for (const [name, { check }] of Object.entries(fields)) {
    const problem = check(value[name]);
    if (problem) return `${name}: ${problem}`;
  }
  return null;
}

// Tylko znane pola: obce nie przechodzą przez sieć ani nie trafiają do aplikacji.
function copyFields(value, fields) {
  const copy = {};
  for (const [name, { copy: copyValue }] of Object.entries(fields)) {
    if (value[name] !== undefined) copy[name] = copyValue(value[name]);
  }
  return copy;
}

/**
 * Nowy identyfikator gościa (D-01). Gość trzyma go przez całą sesję karty, żeby host rozpoznał go
 * po ponownym połączeniu.
 * @param {(size: number) => number} [pick] źródło losowości (randomString); domyślnie `crypto`
 */
export function createGuestId(pick) {
  return randomString(GUEST_ID_ALPHABET, GUEST_ID_LENGTH, pick);
}

/** @param {unknown} value */
export function isValidGuestId(value) {
  return typeof value === 'string' && GUEST_ID_PATTERN.test(value);
}

/**
 * Zamienia wiadomość na ramki do wysłania, w kolejności. Zwykle to jedna ramka; wiadomość dłuższa niż
 * `maxFrameBytes` (duża migawka) idzie w częściach `part`, które trzeba wysłać kolejno, bez przeplatania
 * z innymi ramkami. Nieprawidłowa wiadomość to błąd programu, więc kończy się TypeError.
 * @param {{ type: string, guestId: string, [field: string]: unknown }} message
 * @returns {string[]}
 */
export function encodeMessage(message) {
  const spec = typeSpec(message?.type);
  if (!spec) throw new TypeError(`Nieznany typ wiadomości: ${describe(message?.type)}.`);
  if (!isValidGuestId(message.guestId)) throw new TypeError('Nieprawidłowy identyfikator gościa.');
  const problem = checkFields(message, spec.fields);
  if (problem) throw new TypeError(`Nieprawidłowa wiadomość ${message.type} — ${problem}.`);

  const { type, guestId } = message;
  const text = JSON.stringify({ protocol: PROTOCOL_VERSION, type, guestId, ...copyFields(message, spec.fields) });
  if (text.length <= maxFrameBytes) return [text];
  if (text.length > maxMessageBytes) throw new TypeError(`Wiadomość ${type} jest za duża: ${text.length} B.`);

  const count = Math.ceil(text.length / PART_DATA_LENGTH);
  const frames = [];
  for (let index = 0; index < count; index += 1) {
    const data = text.slice(index * PART_DATA_LENGTH, (index + 1) * PART_DATA_LENGTH);
    const frame = JSON.stringify({ protocol: PROTOCOL_VERSION, type: PART_TYPE, guestId, index, count, data });
    // Nie zdarzy się przy tekście ASCII; gdyby jednak, lepszy błąd tutaj niż ramka odrzucona przez kanał.
    if (frame.length > maxFrameBytes) throw new TypeError(`Część wiadomości ${type} przekracza ramkę.`);
    frames.push(frame);
  }
  return frames;
}

/**
 * @typedef {{ status: 'message', message: { type: string, guestId: string, [field: string]: unknown } }
 *   | { status: 'pending' }
 *   | { status: 'error', error: DecodeError, detail?: string, version?: number | null, guestId?: string }} DecodeResult
 *   `pending` — część dłuższej wiadomości, czekam na następne. `version` i `guestId` (przy `protocol-version`) —
 *   wersja protokołu nadawcy i jego identyfikator gościa, gdy da się je odczytać.
 * @typedef {'not-text' | 'too-large' | 'not-json' | 'not-object' | 'protocol-version' | 'unknown-type'
 *   | 'bad-guest-id' | 'wrong-direction' | 'bad-payload' | 'bad-part'} DecodeError
 */

/**
 * Czytnik ramek jednego połączenia. Składa części dłuższych wiadomości, więc każde połączenie ma własny.
 * Nigdy nie rzuca: zwraca wiadomość z samymi znanymi polami, „czekam na dalsze części” albo kod błędu.
 * Po błędzie czyta dalej, ale zaczęta wiadomość z części przepada.
 * @param {{ sender: 'guest' | 'host' }} options kto nadaje czytane ramki: u hosta 'guest', u gościa 'host'
 */
export function createMessageDecoder({ sender }) {
  if (sender !== GUEST && sender !== HOST) throw new TypeError(`Nieznany nadawca: ${sender}.`);
  /** @type {{ guestId: string, count: number, chunks: string[], length: number } | null} */
  let assembly = null;

  const fail = (error, details) => {
    assembly = null;
    return { status: 'error', error, ...details };
  };

  // Koperta: rozmiar, JSON, wersja, typ, nadawca. Pola treści sprawdza dopiero readMessage.
  function readEnvelope(text, limit) {
    if (typeof text !== 'string') return fail('not-text');
    if (text.length > limit) return fail('too-large', { detail: `${text.length} znaków` });
    let value;
    try {
      value = JSON.parse(text);
    } catch {
      return fail('not-json');
    }
    if (!isPlainObject(value)) return fail('not-object');
    if (value.protocol !== PROTOCOL_VERSION) {
      // Koperta nie zmienia się między wersjami, więc `guestId` wolno odczytać — host odpowie nim odmową.
      return fail('protocol-version', {
        version: Number.isSafeInteger(value.protocol) ? value.protocol : null,
        ...(isValidGuestId(value.guestId) ? { guestId: value.guestId } : {}),
      });
    }
    const from = value.type === PART_TYPE ? ANY : typeSpec(value.type)?.from;
    if (!from) return fail('unknown-type', { detail: describe(value.type) });
    if (!isValidGuestId(value.guestId)) return fail('bad-guest-id');
    if (from !== ANY && from !== sender) return fail('wrong-direction', { detail: value.type });
    return { status: 'envelope', value };
  }

  function readMessage(value) {
    const { fields } = MESSAGE_TYPES[value.type];
    const problem = checkFields(value, fields);
    if (problem) return fail('bad-payload', { detail: `${value.type} — ${problem}` });
    return { status: 'message', message: { type: value.type, guestId: value.guestId, ...copyFields(value, fields) } };
  }

  // Części przychodzą kolejno i bez przeplatania (kanał jest uporządkowany, a nadawca tak je wysyła),
  // więc każde odstępstwo to błąd nadawcy, a nie powód, żeby czekać czy zgadywać.
  function addPart({ guestId, index, count, data }) {
    if (!Number.isInteger(count) || count < 2 || count > MAX_PARTS) {
      return fail('bad-part', { detail: 'nieprawidłowa liczba części' });
    }
    if (typeof data !== 'string' || data.length === 0) return fail('bad-part', { detail: 'część bez danych' });
    const expected = assembly ? assembly.chunks.length : 0;
    if (index !== expected || (assembly && (count !== assembly.count || guestId !== assembly.guestId))) {
      return fail('bad-part', { detail: 'część nie po kolei' });
    }
    assembly ??= { guestId, count, chunks: [], length: 0 };
    assembly.chunks.push(data);
    assembly.length += data.length;
    if (assembly.length > maxMessageBytes) return fail('too-large', { detail: 'wiadomość z części' });
    if (assembly.chunks.length < count) return { status: 'pending' };

    const text = assembly.chunks.join('');
    assembly = null;
    const read = readEnvelope(text, maxMessageBytes);
    if (read.status === 'error') return read;
    if (read.value.type === PART_TYPE || read.value.guestId !== guestId) {
      return fail('bad-part', { detail: 'niespójna wiadomość z części' });
    }
    return readMessage(read.value);
  }

  return {
    /**
     * @param {unknown} frame ramka odebrana z kanału danych
     * @returns {DecodeResult}
     */
    decode(frame) {
      const read = readEnvelope(frame, maxFrameBytes);
      if (read.status === 'error') return read;
      if (read.value.type === PART_TYPE) return addPart(read.value);
      if (assembly) return fail('bad-part', { detail: 'wiadomość w środku części innej wiadomości' });
      return readMessage(read.value);
    },
  };
}
