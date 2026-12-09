// Kod pokoju: losowanie, walidacja, odczyt z tego, co wpisał lub wkleił gość, i zapis w adresie
// strony (`?room=KOD`). Czysta logika bez DOM i bez sieci — tego samego adresu używa wejście gościa
// (app.js) i link udostępniany przez hosta (E3-05). Długość i alfabet kodu: APP_CONFIG.room.

import { APP_CONFIG } from '../config/app-config.js';
import { randomString } from '../utils/random.js';

const ROOM_PARAM = 'room';
const { codeLength, codeAlphabet } = APP_CONFIG.room;

// Link wklejony zamiast kodu — sam albo w zdaniu z komunikatora: parametr od „?” lub „&”
// do pierwszej spacji, „&” lub „#”.
const ROOM_PARAM_IN_TEXT = new RegExp(`[?&]${ROOM_PARAM}=[^\\s&#]*`);

/**
 * Losuje kod pokoju z alfabetu bez mylących się znaków.
 * @param {(size: number) => number} [pick] źródło losowości (randomString); domyślnie `crypto`
 */
export function generateRoomCode(pick) {
  return randomString(codeAlphabet, codeLength, pick);
}

/**
 * Czy to poprawny kod pokoju: właściwa długość i tylko znaki alfabetu. Sprawdza kod już
 * ujednolicony (normalizeRoomCode, roomCodeFromInput) — małe litery nie przechodzą.
 * @param {unknown} code
 */
export function isValidRoomCode(code) {
  return (
    typeof code === 'string' &&
    code.length === codeLength &&
    [...code].every((char) => codeAlphabet.includes(char))
  );
}

/**
 * Ujednolica kod wpisany przez człowieka: bez spacji, wielkie litery.
 * @param {string | null | undefined} raw
 */
export function normalizeRoomCode(raw) {
  return (raw ?? '').replace(/\s+/g, '').toUpperCase();
}

/**
 * Kod z pola na ekranie startowym: wpisany ręcznie albo wklejony jako cały link (`…?room=KOD`).
 * Wynik jest ujednolicony, ale niesprawdzony — poprawność ocenia isValidRoomCode.
 * @param {string | null | undefined} raw
 */
export function roomCodeFromInput(raw) {
  const text = raw ?? '';
  const param = text.match(ROOM_PARAM_IN_TEXT);
  return param ? roomCodeFromSearch(param[0]) : normalizeRoomCode(text);
}

/**
 * Kod pokoju z części `?…` adresu; pusty napis, gdy adresu gościa w nim nie ma.
 * @param {string} search
 */
export function roomCodeFromSearch(search) {
  return normalizeRoomCode(new URLSearchParams(search).get(ROOM_PARAM));
}

/**
 * Część `?…` adresu widoku gościa dla kodu — ta sama dla linku i dla kodu wpisanego ręcznie.
 * @param {string} roomCode
 */
export function guestSearch(roomCode) {
  return `?${new URLSearchParams({ [ROOM_PARAM]: normalizeRoomCode(roomCode) })}`;
}

/**
 * Pełny link dla gościa: adres strony hosta z `?room=KOD` zamiast jego parametrów i bez `#…`.
 * Wynik `URL.href` jest zawsze ASCII (reszta zakodowana procentowo), więc nadaje się wprost do QR.
 * @param {string} roomCode
 * @param {string} pageUrl adres strony hosta
 */
export function guestUrl(roomCode, pageUrl) {
  return new URL(guestSearch(roomCode), pageUrl).href;
}
