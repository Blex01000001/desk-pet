import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { loadSettings, MAX_PETS, saveSettings, type Settings } from '../src/main/settings.ts';

const directory = mkdtempSync(path.join(tmpdir(), 'desk-pet-settings-'));
const file = path.join(directory, 'settings.json');
after(() => rmSync(directory, { recursive: true }));

const defaults = { position: null, characterId: null, size: 'medium', walkingPaused: false } as const;

test('starts with the defaults, then returns what was saved last', () => {
  assert.deepEqual(loadSettings(file), { pets: [defaults] });
  saveSettings(file, { pets: [{ ...defaults, position: { x: 1, y: 2 } }] });
  const settings: Settings = {
    pets: [
      { position: { x: -300, y: 40 }, characterId: 'my-puppy', size: 'large', walkingPaused: true },
      { ...defaults, position: { x: 7, y: 8 } },
    ],
  };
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
    '{"pets":[]}',
    '{"pets":{}}',
    '{"pets":[null]}',
    '{"pets":[{"position":7,"size":3}]}',
    '{"characterId":5,"size":"giant","walkingPaused":"yes"}',
  ]) {
    writeFileSync(file, content);
    assert.deepEqual(loadSettings(file), { pets: [defaults] }, content);
  }
});

test('keeps the pet saved by a version with a single pet', () => {
  const pet = { position: { x: 5, y: 6 }, characterId: 'my-puppy', size: 'small', walkingPaused: true };
  writeFileSync(file, JSON.stringify(pet));
  assert.deepEqual(loadSettings(file), { pets: [pet] });
});

test('starts no more pets than allowed', () => {
  writeFileSync(file, JSON.stringify({ pets: Array(MAX_PETS + 3).fill(defaults) }));
  assert.equal(loadSettings(file).pets.length, MAX_PETS);
});
