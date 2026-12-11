// Wersja wdrożenia w adresach plików strony (polityka cache, E7-02). GitHub Pages podaje każdy plik
// z `Cache-Control: max-age=600`, nie pozwala tego zmienić i pomija zapytanie w adresie — pod każdym `?v=` oddaje
// bieżącą treść pliku. Dlatego index.html prowadzi każdy moduł przez mapę importów do adresu z wersją, a style mają
// wersję wprost w <link>. Wersja jest jedna dla całego wdrożenia (skrót z treści wszystkich plików strony): każda
// zmiana daje nowe adresy wszystkim plikom, więc moduły jednej wizyty pobierają się i wygasają w pamięci razem.
// Osobne wersje plików nie wystarczały (audyt E7): po odświeżeniu przeglądarka sprawdza tylko stronę, więc niezmienione
// moduły wygasały przed nią, a sprawdzone po kolejnym wdrożeniu dostawały nową treść pod starym adresem — obok starych
// modułów z pamięci. Ryzyko zostaje dla bibliotek z vendor/ wczytywanych dopiero przy pokoju i plików usuniętych
// z pamięci przeglądarki; naprawia je odświeżenie strony.
// Tylko wbudowane moduły Node — projekt nie ma zależności (D-07, D-09).
// Uruchomienie: node tools/stamp-assets.mjs — wpisuje aktualną wersję do index.html (po każdej zmianie modułu albo
// stylu); --check — tylko sprawdza, kod 1 przy nieaktualnej (to samo sprawdza `node --test`).

import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const PROJECT_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const INDEX_FILE = 'index.html';

// Pliki, które wczytuje strona: moduły aplikacji, biblioteki z vendor/ (import() z adresu wyliczonego
// z import.meta.url — mapa importów przekierowuje i taki adres) oraz style.
const ASSET_SOURCES = Object.freeze([
  Object.freeze({ dir: 'src', pattern: /\.js$/ }),
  Object.freeze({ dir: 'vendor', pattern: /\.m?js$/ }),
  Object.freeze({ dir: 'styles', pattern: /\.css$/ }),
]);

// Osiem znaków szesnastkowych skrótu: przypadkowo ta sama wersja dla nowej treści to szansa 1 na 4 mld.
const VERSION_LENGTH = 8;
const PROBLEMS_SHOWN = 5;

const IMPORT_MAP = /(<script type="importmap">)[\s\S]*?(<\/script>)/;
const STYLESHEET = /(<link rel="stylesheet" href=")([^"?]+)(?:\?v=[0-9a-f]*)?(">)/g;
const MAPPED_FILE = /"\.\/([^"?]+)\?v=[0-9a-f]*"/g;
// Odnośnik do stylu albo skryptu, któremu narzędzie wersji nie wpisze (inny zapis <link>, <script src>).
const UNVERSIONED_LINK = /\b(?:href|src)="([^"?]+\.(?:css|m?js))"/g;

/**
 * Wersja treści pliku: początek skrótu SHA-256, z końcami wierszy sprowadzonymi do LF — ta sama treść daje
 * tę samą wersję bez względu na to, jak git zapisał końce wierszy na dysku.
 * @param {string | Buffer} content
 * @returns {string}
 */
export function assetVersion(content) {
  const text = typeof content === 'string' ? content : content.toString('utf8');
  return createHash('sha256').update(text.replaceAll('\r\n', '\n')).digest('hex').slice(0, VERSION_LENGTH);
}

/**
 * Wersja wdrożenia: skrót ze ścieżek i wersji treści wszystkich plików strony — zmiana, dodanie albo usunięcie
 * dowolnego pliku daje nową wersję; kolejność w mapie nie ma znaczenia.
 * @param {Map<string, string>} fileVersions ścieżka → wersja treści (assetVersion)
 * @returns {string}
 */
export function releaseVersion(fileVersions) {
  const lines = [...fileVersions].map(([path, version]) => `${path} ${version}\n`).sort();
  return assetVersion(lines.join(''));
}

/**
 * Wersje plików strony: ścieżka względem folderu projektu (z „/”) → wersja wdrożenia, wspólna dla wszystkich
 * plików (releaseVersion); ścieżki alfabetycznie, więc mapa w index.html ma stały układ.
 * @param {string} [root] folder projektu
 * @returns {Map<string, string>}
 */
export function assetVersions(root = PROJECT_ROOT) {
  const paths = [];
  for (const { dir, pattern } of ASSET_SOURCES) {
    for (const entry of readdirSync(join(root, dir), { recursive: true, withFileTypes: true })) {
      if (entry.isFile() && pattern.test(entry.name)) {
        paths.push(relative(root, join(entry.parentPath, entry.name)).split(sep).join('/'));
      }
    }
  }
  paths.sort();
  const release = releaseVersion(new Map(paths.map((path) => [path, assetVersion(readFileSync(join(root, path)))])));
  return new Map(paths.map((path) => [path, release]));
}

/**
 * index.html z aktualnymi wersjami: mapa importów — każdy moduł z src/ i vendor/ pod adresem z `?v=` — oraz `?v=`
 * w odnośnikach do stylów. Reszta pliku zostaje bez zmian, także końce wierszy.
 * @param {string} html treść index.html z blokiem <script type="importmap">
 * @param {Map<string, string>} versions wersje plików (assetVersions)
 * @returns {string}
 */
export function stampIndexHtml(html, versions) {
  if (!IMPORT_MAP.test(html)) throw new Error(`${INDEX_FILE} nie ma bloku <script type="importmap">.`);
  const eol = html.includes('\r\n') ? '\r\n' : '\n';
  const imports = {};
  for (const [path, version] of versions) {
    if (!path.endsWith('.css')) imports[`./${path}`] = `./${path}?v=${version}`;
  }
  const json = JSON.stringify({ imports }, null, 2)
    .split('\n')
    .map((line) => `    ${line}`)
    .join(eol);
  return html
    .replace(IMPORT_MAP, (_, open, close) => `${open}${eol}${json}${eol}  ${close}`)
    .replace(STYLESHEET, (_, start, path, end) => {
      const version = versions.get(path);
      if (version === undefined) throw new Error(`Styl ${path} z ${INDEX_FILE} nie jest plikiem strony (styles/*.css).`);
      return `${start}${path}?v=${version}${end}`;
    });
}

/**
 * Rozbieżności między wersjami w index.html a plikami — pusta lista, gdy index.html jest aktualny.
 * @param {string} html treść index.html
 * @param {Map<string, string>} versions wersje plików (assetVersions)
 * @returns {string[]} opisy rozbieżności do komunikatu
 */
export function staleAssets(html, versions) {
  const stamped = stampIndexHtml(html, versions);
  const problems = [...stamped.matchAll(UNVERSIONED_LINK)].map(
    ([, path]) => `${path}: odnośnik bez wersji — styl wpisz jako <link rel="stylesheet" href="…">, moduł wczytuj przez import()`,
  );
  if (stamped === html) return problems;
  for (const [path, version] of versions) {
    const css = path.endsWith('.css');
    if (css && !html.includes(`href="${path}`)) continue; // styl, którego strona nie wczytuje
    const wanted = css ? `href="${path}?v=${version}"` : `"./${path}?v=${version}"`;
    if (!html.includes(wanted)) problems.push(`${path}: brak aktualnej wersji ${version}`);
  }
  for (const [, path] of html.matchAll(MAPPED_FILE)) {
    if (!versions.has(path)) problems.push(`${path}: jest w mapie importów, a takiego pliku nie ma`);
  }
  if (problems.length === 0) problems.push('mapa importów ma inny układ niż ten, który wpisuje narzędzie');
  return problems;
}

function main(argv) {
  const indexPath = join(PROJECT_ROOT, INDEX_FILE);
  const html = readFileSync(indexPath, 'utf8');
  const versions = assetVersions();
  const release = versions.values().next().value;
  const check = argv.includes('--check');
  const stamped = check ? html : stampIndexHtml(html, versions);
  if (stamped !== html) writeFileSync(indexPath, stamped);
  const problems = staleAssets(stamped, versions);
  if (problems.length === 0) {
    console.log(`${INDEX_FILE}: wersja ${release} ${stamped === html ? 'aktualna' : 'wpisana'} (${versions.size} plików).`);
    return 0;
  }
  console.error(check ? `${INDEX_FILE}: nieaktualne wersje — uruchom: node tools/stamp-assets.mjs` : `${INDEX_FILE}: zostały problemy:`);
  for (const problem of problems.slice(0, PROBLEMS_SHOWN)) console.error(`  ${problem}`);
  if (problems.length > PROBLEMS_SHOWN) console.error(`  … i ${problems.length - PROBLEMS_SHOWN} więcej`);
  return 1;
}

// Bez efektów ubocznych przy imporcie (§4.1): test jednostkowy importuje funkcje, a zapis robi tylko uruchomienie
// wprost. import.meta.main istnieje od Node 24.2; na starszym porównujemy ścieżkę uruchomionego skryptu.
const isMain =
  import.meta.main ??
  (process.argv[1] !== undefined &&
    resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase());
if (isMain) process.exitCode = main(process.argv.slice(2));
