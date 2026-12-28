import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { zhHant } from '../src/shared/texts/zh-hant.ts';

const PAGES = ['settings', 'add-action', 'green-screen'];
const NAMES = /data-(?:text|text-node|title|label|placeholder)="([^"]*)"/g;

test('the pages name texts that exist, and hold none themselves', () => {
  for (const page of PAGES) {
    const html = readFileSync(`src/renderer/${page}/index.html`, 'utf8');
    const keys = [...html.matchAll(NAMES)].map((match) => match[1]!);
    assert.ok(keys.length > 0, page);
    for (const key of keys) {
      const text = key.split('.').reduce<unknown>((found, part) => Object(found)[part], zhHant);
      assert.equal(typeof text, 'string', `${page}: ${key}`);
    }
    assert.doesNotMatch(html, /\p{Script=Han}/u, page);
  }
});
