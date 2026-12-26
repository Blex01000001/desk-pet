import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { resolveAppFile } from '../src/main/app-files.ts';

const root = path.resolve('renderer-root');

test('maps an app URL to a file inside the root', () => {
  assert.deepEqual(resolveAppFile(root, 'app://desk-pet/index.html'), {
    path: path.join(root, 'index.html'),
    contentType: 'text/html; charset=utf-8',
  });
});

test('rejects paths that leave the root', () => {
  for (const url of [
    'app://desk-pet/..%2Fsecret.js',
    'app://desk-pet/..%2Frenderer-root-other%2Fsecret.js',
    'app://desk-pet/%2Fetc%2Fsecret.js',
  ]) {
    assert.equal(resolveAppFile(root, url), null, url);
  }
});

test('rejects other hosts, other schemes and unserved file types', () => {
  for (const url of [
    'app://elsewhere/index.html',
    'https://desk-pet/index.html',
    'app://desk-pet/notes.txt',
    'app://desk-pet/',
    'app://desk-pet/%E0%A4%A.js',
    'not a url',
  ]) {
    assert.equal(resolveAppFile(root, url), null, url);
  }
});
