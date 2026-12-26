import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { loadSettings, saveSettings } from '../src/main/settings.ts';

const directory = mkdtempSync(path.join(tmpdir(), 'desk-pet-settings-'));
const file = path.join(directory, 'settings.json');
after(() => rmSync(directory, { recursive: true }));

const defaults = { position: null, characterId: null, size: 'medium', walkingPaused: false } as const;

test('starts with the defaults, then returns what was saved last', () => {
  assert.deepEqual(loadSettings(file), defaults);
  saveSettings(file, { ...defaults, position: { x: 1, y: 2 } });
  const settings = {
    position: { x: -300, y: 40 },
    characterId: 'my-puppy',
    size: 'large',
    walkingPaused: true,
  } as const;
  saveSettings(file, settings);
  assert.deepEqual(loadSettings(file), settings);
  assert.deepEqual(readdirSync(directory), ['settings.json']);
});

test('replaces damaged content with the defaults', () => {
  for (const content of [
    '',
    '{"position":',
    'null',
    '[]',
    '7',
    '{"position":null}',
    '{"position":{"x":1}}',
    '{"position":{"x":"1","y":2}}',
    '{"position":{"x":1.5,"y":1e999}}',
    '{"characterId":5,"size":"giant","walkingPaused":"yes"}',
  ]) {
    writeFileSync(file, content);
    assert.deepEqual(loadSettings(file), defaults, content);
  }
});

test('keeps the position saved by an earlier version', () => {
  writeFileSync(file, '{"position":{"x":5,"y":6}}');
  assert.deepEqual(loadSettings(file), { ...defaults, position: { x: 5, y: 6 } });
});
