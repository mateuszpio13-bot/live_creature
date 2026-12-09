// Lokalny serwer deweloperski: serwuje folder projektu jako pliki statyczne, także dla telefonu w tej samej sieci Wi-Fi.
// Tylko wbudowane moduły Node — projekt nie ma zależności (D-07, D-09).
// Uruchomienie: node tools/dev-server.mjs [--port 8080]

import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { pipeline } from 'node:stream';
import { stat } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_PORT = 8080;
const PROJECT_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));

// Moduły ES ładują się w przeglądarce tylko z poprawnym typem MIME, dlatego lista jest jawna.
const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
};

export function contentTypeFor(filePath) {
  return CONTENT_TYPES[extname(filePath).toLowerCase()] ?? 'application/octet-stream';
}

/**
 * Zamienia ścieżkę z adresu URL na ścieżkę pliku w projekcie albo zwraca null, gdy pliku nie wolno serwować.
 * Serwer jest widoczny w całej sieci Wi-Fi, więc odrzuca wyjście poza projekt
 * i każdy element zaczynający się od kropki (.git, .claude) — tam nie ma nic dla przeglądarki.
 */
export function resolveRequestPath(urlPath, root = PROJECT_ROOT) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath.split('?')[0].split('#')[0]);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;

  const segments = decoded.split(/[\\/]+/).filter(Boolean);
  if (segments.some((s) => s.startsWith('.'))) return null;

  const filePath = join(root, ...segments);
  if (filePath !== root && !filePath.startsWith(root + sep)) return null;
  return filePath;
}

/** Adresy IPv4 tego komputera w sieci lokalnej — pod nimi telefon widzi serwer. */
export function lanAddresses() {
  return Object.values(networkInterfaces())
    .flat()
    .filter((net) => net && net.family === 'IPv4' && !net.internal)
    .map((net) => net.address);
}

async function findFile(filePath) {
  try {
    const info = await stat(filePath);
    if (info.isFile()) return filePath;
    if (info.isDirectory()) {
      const index = join(filePath, 'index.html');
      if ((await stat(index)).isFile()) return index;
    }
  } catch {
    // Brak pliku obsługuje wywołujący jako 404.
  }
  return null;
}

function sendText(res, status, text) {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end(text);
}

async function handleRequest(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendText(res, 405, 'Metoda niedozwolona');
    return;
  }
  const requested = resolveRequestPath(req.url ?? '/');
  const filePath = requested && (await findFile(requested));
  if (!filePath) {
    sendText(res, 404, 'Nie znaleziono');
    return;
  }
  res.writeHead(200, {
    'Content-Type': contentTypeFor(filePath),
    // Telefon ma zawsze dostać świeży kod po zmianie, bez czyszczenia pamięci przeglądarki.
    'Cache-Control': 'no-store',
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  // pipeline zamyka plik, gdy klient przerwie pobieranie, i nie pozwala, by błąd odczytu
  // (plik zniknął między stat a open, blokada antywirusa) wyłączył cały serwer.
  pipeline(createReadStream(filePath), res, (err) => {
    if (err && err.code !== 'ERR_STREAM_PREMATURE_CLOSE') console.error('Błąd odczytu pliku:', err.message);
  });
}

function readPort(argv) {
  const i = argv.indexOf('--port');
  const value = i >= 0 ? Number(argv[i + 1]) : Number(process.env.PORT ?? DEFAULT_PORT);
  return Number.isInteger(value) && value > 0 && value < 65536 ? value : DEFAULT_PORT;
}

/**
 * @param {number} port — 0 wybiera wolny port (adres podaje server.address().port)
 * @param {{ host?: string, quiet?: boolean }} [options]
 *   host — domyślnie 0.0.0.0, żeby serwer był osiągalny z telefonu w tej samej sieci;
 *   127.0.0.1 dla testów automatycznych (bez pytania Zapory Windows). quiet — bez komunikatów startowych.
 */
export function startServer(port, { host = '0.0.0.0', quiet = false } = {}) {
  const server = createServer((req, res) => {
    handleRequest(req, res).catch((err) => {
      console.error('Błąd serwera:', err.message);
      if (!res.headersSent) sendText(res, 500, 'Błąd serwera');
      else res.destroy();
    });
  });

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`Port ${port} jest zajęty. Uruchom z innym: node tools/dev-server.mjs --port ${port + 1}`);
    } else {
      console.error('Nie udało się uruchomić serwera:', err.message);
    }
    process.exitCode = 1;
  });

  server.listen(port, host, () => {
    if (quiet) return;
    const actualPort = server.address().port;
    console.log(`Live Creature — serwer deweloperski (folder: ${PROJECT_ROOT})`);
    console.log(`  Ten komputer:  http://localhost:${actualPort}/`);
    if (host === '0.0.0.0') {
      for (const address of lanAddresses()) {
        console.log(`  Telefon (Wi-Fi): http://${address}:${actualPort}/`);
      }
    }
    console.log('Zatrzymanie: Ctrl+C');
  });
  return server;
}

// Bez efektów ubocznych przy imporcie (§4.1): serwer startuje tylko przy uruchomieniu pliku wprost.
// import.meta.main istnieje od Node 24.2; na starszym porównujemy ścieżkę uruchomionego skryptu.
const isMain =
  import.meta.main ??
  (process.argv[1] !== undefined &&
    resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase());
if (isMain) {
  startServer(readPort(process.argv.slice(2)));
}
