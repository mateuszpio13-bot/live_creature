// Losowanie znaków do krótkich identyfikatorów: kodu pokoju i identyfikatora gościa.

/**
 * Liczba całkowita z [0, size) z generatora kryptograficznego. Nie Math.random: identyfikatory wielu
 * hostów i gości na wspólnym publicznym serwerze sygnalizacji nie powinny iść jednym przewidywalnym
 * ciągiem. Działa też na stronie bez HTTPS (serwer lokalny w sieci domowej). Obcięcie modulo daje
 * nierównomierność poniżej 10⁻⁸ — pomijalną.
 * @param {number} size
 */
export function randomIndex(size) {
  return globalThis.crypto.getRandomValues(new Uint32Array(1))[0] % size;
}

/**
 * Napis z losowych znaków alfabetu.
 * @param {string} alphabet
 * @param {number} length
 * @param {(size: number) => number} [pick] źródło losowości: liczba całkowita z [0, size)
 */
export function randomString(alphabet, length, pick = randomIndex) {
  let text = '';
  for (let i = 0; i < length; i += 1) text += alphabet[pick(alphabet.length)];
  return text;
}
