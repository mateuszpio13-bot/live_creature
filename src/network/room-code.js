// Kod pokoju: ujednolicanie i zapis w adresie strony (`?room=KOD`).
// Czysta logika bez DOM i bez sieci — tego samego adresu używa wejście gościa (app.js)
// i link udostępniany przez hosta (E3-05). Generowanie i walidację formatu dopisze E3-01.

const ROOM_PARAM = 'room';

/**
 * Ujednolica kod wpisany przez człowieka: bez spacji, wielkie litery.
 * @param {string | null | undefined} raw
 */
export function normalizeRoomCode(raw) {
  return (raw ?? '').replace(/\s+/g, '').toUpperCase();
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
