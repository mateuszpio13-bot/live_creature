// Kod QR z linkiem do pokoju. Pola kodu liczy biblioteka qrcode-generator (vendor/, E3-05), wczytywana
// dopiero przy pierwszym pokoju — strona gościa nigdy jej nie pobiera. Obraz to SVG z jedną ścieżką:
// ostry w każdym rozmiarze i zbudowany z samych liczb, więc żaden tekst z zewnątrz nie trafia do znaczników.

import { APP_CONFIG } from '../config/app-config.js';

const { qrErrorCorrection, qrQuietZone } = APP_CONFIG.room;
const LIBRARY_URL = new URL('../../vendor/qrcode-generator/qrcode.mjs', import.meta.url).href;
const SVG_NS = 'http://www.w3.org/2000/svg';

let libraryPromise = null;

/**
 * Wczytuje bibliotekę QR raz na stronę. Nieudane wczytanie nie zostaje zapamiętane — następny pokój
 * spróbuje od nowa.
 * @param {(url: string) => Promise<object>} [importModule] w testach — atrapa importu
 * @returns {Promise<Function>} funkcja `qrcode(typeNumber, errorCorrectionLevel)` biblioteki
 */
export function loadQrLibrary(importModule = (url) => import(url)) {
  libraryPromise ??= importModule(LIBRARY_URL)
    .then((module) => {
      const qrcode = module.default ?? module.qrcode;
      if (typeof qrcode !== 'function') throw new Error('Biblioteka QR nie udostępniła funkcji qrcode.');
      return qrcode;
    })
    .catch((error) => {
      libraryPromise = null;
      throw error;
    });
  return libraryPromise;
}

/**
 * Pola kodu QR dla tekstu: kwadratowa tablica wierszy, `true` to pole ciemne. Bez marginesu.
 * Biblioteka koduje znaki jako pojedyncze bajty — tekst musi być ASCII (link z guestUrl jest).
 * @param {Function} qrcode funkcja z loadQrLibrary
 * @param {string} text
 * @returns {boolean[][]}
 */
export function qrMatrix(qrcode, text) {
  if (!/^[\x20-\x7e]*$/.test(text)) throw new TypeError('Kod QR przyjmuje tylko tekst ASCII.');
  const code = qrcode(0, qrErrorCorrection); // 0 — najmniejsza wersja, w której tekst się mieści
  code.addData(text);
  code.make();
  const size = code.getModuleCount();
  return Array.from({ length: size }, (_, row) => Array.from({ length: size }, (_, col) => code.isDark(row, col)));
}

/**
 * Ścieżka SVG ciemnych pól, przesunięta o margines; sąsiednie ciemne pola w wierszu tworzą jeden prostokąt,
 * więc ścieżka jest kilka razy krótsza niż „kwadrat za kwadratem”.
 * @param {boolean[][]} matrix
 * @param {number} [margin] w polach
 */
export function qrPath(matrix, margin = qrQuietZone) {
  const parts = [];
  matrix.forEach((row, y) => {
    for (let x = 0; x < row.length; x += 1) {
      if (!row[x]) continue;
      const start = x;
      while (row[x + 1]) x += 1;
      const width = x - start + 1;
      parts.push(`M${start + margin} ${y + margin}h${width}v1h-${width}z`);
    }
  });
  return parts.join('');
}

/**
 * Obraz kodu QR: ciemne pola na jasnym kwadracie z marginesem. Rozmiar na ekranie nadaje CSS.
 * @param {boolean[][]} matrix z qrMatrix
 * @returns {SVGSVGElement}
 */
export function createQrSvg(matrix) {
  const side = matrix.length + 2 * qrQuietZone;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${side} ${side}`);
  // Krawędzie pól na granicach pikseli: bez szarych, rozmytych brzegów przy niecałkowitej skali.
  svg.setAttribute('shape-rendering', 'crispEdges');
  svg.setAttribute('aria-hidden', 'true'); // opis podaje kontener (role="img")
  const background = document.createElementNS(SVG_NS, 'rect');
  background.setAttribute('width', String(side));
  background.setAttribute('height', String(side));
  background.setAttribute('fill', '#fff');
  const modules = document.createElementNS(SVG_NS, 'path');
  modules.setAttribute('d', qrPath(matrix));
  modules.setAttribute('fill', '#000');
  svg.append(background, modules);
  return svg;
}
