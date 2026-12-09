import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import { contentTypeFor, resolveRequestPath } from '../../tools/dev-server.mjs';

const root = resolve('/projekt');

test('ścieżka z adresu trafia do pliku w projekcie', () => {
  assert.equal(resolveRequestPath('/src/app.js', root), join(root, 'src', 'app.js'));
  assert.equal(resolveRequestPath('/', root), root);
  assert.equal(resolveRequestPath('/index.html?room=ABCD#x', root), join(root, 'index.html'));
});

test('wyjście poza projekt jest odrzucane', () => {
  assert.equal(resolveRequestPath('/../sekret.txt', root), null);
  assert.equal(resolveRequestPath('/%2e%2e/sekret.txt', root), null);
  assert.equal(resolveRequestPath('/src/..%5c..%5csekret.txt', root), null);
  assert.equal(resolveRequestPath('/a%00b', root), null);
  assert.equal(resolveRequestPath('/%E0%A4%A', root), null);
});

test('pliki i foldery z kropką nie są serwowane', () => {
  assert.equal(resolveRequestPath('/.git/config', root), null);
  assert.equal(resolveRequestPath('/.claude/settings.json', root), null);
  assert.equal(resolveRequestPath('/src/.env', root), null);
});

test('moduły ES dostają typ MIME JavaScript', () => {
  assert.match(contentTypeFor('app.js'), /^text\/javascript/);
  assert.match(contentTypeFor('tool.MJS'), /^text\/javascript/);
  assert.match(contentTypeFor('index.html'), /^text\/html/);
  assert.equal(contentTypeFor('plik.xyz'), 'application/octet-stream');
});
