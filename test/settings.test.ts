import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { loadSettings, saveSettings } from '../src/main/settings.ts';

const directory = mkdtempSync(path.join(tmpdir(), 'desk-pet-settings-'));
const file = path.join(directory, 'settings.json');
after(() => rmSync(directory, { recursive: true }));

test('starts empty, then returns what was saved last', () => {
  assert.deepEqual(loadSettings(file), {});
  saveSettings(file, { position: { x: 1, y: 2 } });
  saveSettings(file, { position: { x: -300, y: 40 } });
  assert.deepEqual(loadSettings(file), { position: { x: -300, y: 40 } });
  assert.deepEqual(readdirSync(directory), ['settings.json']);
});

test('ignores damaged content', () => {
  for (const content of [
    '',
    '{"position":',
    'null',
    '[]',
    '{"position":null}',
    '{"position":{"x":1}}',
    '{"position":{"x":"1","y":2}}',
    '{"position":{"x":1.5,"y":1e999}}',
  ]) {
    writeFileSync(file, content);
    assert.deepEqual(loadSettings(file), {}, content);
  }
});
