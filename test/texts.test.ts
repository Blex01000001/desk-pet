import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { languageFor, TEXTS } from '../src/shared/language.ts';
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

test('nothing in the English texts is left in Chinese', () => {
  const source = readFileSync('src/shared/texts/en.ts', 'utf8');
  assert.deepEqual(source.match(/.*[\p{Script=Han}「」，。：（）].*/gu)?.map((line) => line.trim()), [
    "title: '語言 / Language',",
  ]);
});

test('no two categories share a name, in any language', () => {
  const names = Object.values(TEXTS).flatMap(({ categories }) => Object.values(categories));
  assert.equal(new Set(names.map((name) => name.toLowerCase())).size, names.length);
});

test('follows the language of the system', () => {
  for (const locale of ['zh-TW', 'zh-Hant-TW', 'zh-CN', 'ZH']) {
    assert.equal(languageFor(locale), 'zh-Hant');
  }
  for (const locale of ['en-US', 'ja', 'zhx', undefined]) assert.equal(languageFor(locale), 'en');
});
