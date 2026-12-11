import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { assetVersion, assetVersions, releaseVersion, staleAssets, stampIndexHtml } from '../../tools/stamp-assets.mjs';

const INDEX_HTML = new URL('../../index.html', import.meta.url);
const MAP_TAG = '<script type="importmap">';

const PAGE = [
  '<head>',
  `  ${MAP_TAG}`,
  '  </script>',
  '  <link rel="stylesheet" href="styles/base.css">',
  '</head>',
  "<script type=\"module\">import('./src/app.js');</script>",
  '',
].join('\n');

const VERSIONS = new Map([
  ['src/app.js', '11111111'],
  ['styles/base.css', '22222222'],
  ['vendor/lib/lib.mjs', '33333333'],
]);

test('index.html ma aktualne wersje plików (po zmianie modułu lub stylu: node tools/stamp-assets.mjs)', () => {
  const problems = staleAssets(readFileSync(INDEX_HTML, 'utf8'), assetVersions());
  assert.equal(problems.length, 0, `${problems.length} rozbieżności, np.: ${problems.slice(0, 3).join('; ')}`);
});

test('mapa importów w index.html stoi przed skryptem modułu i prowadzi aplikację oraz biblioteki', () => {
  const html = readFileSync(INDEX_HTML, 'utf8');
  const start = html.indexOf(MAP_TAG);
  assert.ok(start !== -1 && start < html.indexOf('<script type="module">'));
  const { imports } = JSON.parse(html.slice(start + MAP_TAG.length, html.indexOf('</script>', start)));
  for (const path of ['src/app.js', 'vendor/peerjs/peerjs.min.js', 'vendor/qrcode-generator/qrcode.mjs']) {
    assert.ok(imports[`./${path}`].startsWith(`./${path}?v=`), path);
    assert.match(imports[`./${path}`], /\?v=[0-9a-f]{8}$/);
  }
  // Jedna wersja wdrożenia w całej stronie: moduły i style zmieniają adres razem.
  assert.equal(new Set(html.match(/\?v=[0-9a-f]{8}/g)).size, 1);
});

test('wersja wdrożenia zmienia się z każdym plikiem, bez względu na kolejność w mapie', () => {
  const files = new Map([
    ['src/a.js', '11111111'],
    ['styles/b.css', '22222222'],
  ]);
  const release = releaseVersion(files);
  assert.match(release, /^[0-9a-f]{8}$/);
  assert.equal(releaseVersion(new Map([...files].reverse())), release);
  assert.notEqual(releaseVersion(new Map(files).set('src/a.js', '11111112')), release);
  assert.notEqual(releaseVersion(new Map(files).set('src/c.js', '33333333')), release);
  assert.notEqual(releaseVersion(new Map([['src/a.js', '11111111']])), release);
  assert.notEqual(releaseVersion(new Map([['src/a2.js', '11111111'], ['styles/b.css', '22222222']])), release);
});

test('wersja to 8 znaków skrótu treści, niezależna od końców wierszy', () => {
  assert.match(assetVersion('a\nb\n'), /^[0-9a-f]{8}$/);
  assert.equal(assetVersion('a\r\nb\r\n'), assetVersion('a\nb\n'));
  assert.equal(assetVersion(Buffer.from('a\nb\n')), assetVersion('a\nb\n'));
  assert.notEqual(assetVersion('a\nb\n'), assetVersion('a\nc\n'));
});

test('wersje obejmują moduły, biblioteki i style — bez licencji, w stałej kolejności, jedna dla wszystkich', () => {
  const versions = assetVersions();
  const paths = [...versions.keys()];
  assert.deepEqual(paths, [...paths].sort());
  assert.equal(new Set(versions.values()).size, 1);
  for (const path of ['src/app.js', 'vendor/peerjs/peerjs.min.js', 'vendor/qrcode-generator/qrcode.mjs', 'styles/base.css']) {
    assert.ok(versions.has(path), path);
  }
  for (const path of paths) assert.match(path, /^(src\/.+\.js|vendor\/.+\.m?js|styles\/.+\.css)$/);
});

test('stampIndexHtml wpisuje mapę importów i wersje stylów, resztę strony zostawia', () => {
  const stamped = stampIndexHtml(PAGE, VERSIONS);
  assert.equal(
    stamped,
    [
      '<head>',
      `  ${MAP_TAG}`,
      '    {',
      '      "imports": {',
      '        "./src/app.js": "./src/app.js?v=11111111",',
      '        "./vendor/lib/lib.mjs": "./vendor/lib/lib.mjs?v=33333333"',
      '      }',
      '    }',
      '  </script>',
      '  <link rel="stylesheet" href="styles/base.css?v=22222222">',
      '</head>',
      "<script type=\"module\">import('./src/app.js');</script>",
      '',
    ].join('\n'),
  );
  assert.equal(stampIndexHtml(stamped, VERSIONS), stamped);
  assert.deepEqual(staleAssets(stamped, VERSIONS), []);
});

test('stampIndexHtml zastępuje stare wersje i zachowuje końce wierszy CRLF', () => {
  const old = stampIndexHtml(PAGE, VERSIONS).replaceAll('\n', '\r\n');
  const next = new Map(VERSIONS).set('src/app.js', 'aaaaaaaa').set('styles/base.css', 'bbbbbbbb');
  const stamped = stampIndexHtml(old, next);
  assert.ok(stamped.includes('"./src/app.js": "./src/app.js?v=aaaaaaaa"'));
  assert.ok(stamped.includes('href="styles/base.css?v=bbbbbbbb"'));
  assert.ok(!stamped.includes('11111111') && !stamped.includes('22222222'));
  assert.equal(stamped.split('\r\n').length, old.split('\r\n').length);
  assert.ok(!/[^\r]\n/.test(stamped));
});

test('staleAssets nazywa nieaktualne, brakujące i zbędne pliki', () => {
  const stamped = stampIndexHtml(PAGE, VERSIONS);
  const changed = new Map(VERSIONS).set('src/app.js', 'aaaaaaaa').set('src/new.js', 'cccccccc');
  changed.delete('vendor/lib/lib.mjs');
  assert.deepEqual(staleAssets(stamped, changed), [
    'src/app.js: brak aktualnej wersji aaaaaaaa',
    'src/new.js: brak aktualnej wersji cccccccc',
    'vendor/lib/lib.mjs: jest w mapie importów, a takiego pliku nie ma',
  ]);
});

test('staleAssets zgłasza styl i skrypt, którym narzędzie nie wpisze wersji', () => {
  const stamped = stampIndexHtml(PAGE, VERSIONS);
  const page = stamped.replace(
    '</head>',
    '  <link href="styles/base.css" rel="stylesheet">\n  <script type="module" src="./src/app.js"></script>\n</head>',
  );
  assert.deepEqual(
    staleAssets(page, VERSIONS).map((problem) => problem.split(':')[0]),
    ['styles/base.css', './src/app.js'],
  );
});

test('stampIndexHtml odrzuca stronę bez mapy importów i styl spoza plików strony', () => {
  assert.throws(() => stampIndexHtml('<head></head>', VERSIONS), /importmap/);
  assert.throws(() => stampIndexHtml(PAGE.replace('styles/base.css', 'styles/brak.css'), VERSIONS), /styles\/brak\.css/);
});
