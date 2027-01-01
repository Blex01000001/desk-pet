import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { DEFAULT_ADJUSTMENT, readAdjustment, readKeying } from '../src/shared/adjustment.ts';
import { loadSettings, MAX_PETS, saveSettings, type Settings } from '../src/main/settings.ts';

const directory = mkdtempSync(path.join(tmpdir(), 'desk-pet-settings-'));
const file = path.join(directory, 'settings.json');
after(() => rmSync(directory, { recursive: true }));

const defaults = { position: null, characterId: null, size: 100, walkingPaused: false, mode: null };
const withPets = (...pets: Settings['pets']): Settings => ({
  language: 'zh-Hant',
  finishActionFirst: false,
  keepActionOnGrab: false,
  finishActionOnLeave: true,
  greenScreen: { toolFolder: null, toolNames: {}, adjustments: {}, patches: {} },
  pets,
});

test('starts with the defaults, then returns what was saved last', () => {
  assert.deepEqual(loadSettings(file, 'en'), { ...withPets(defaults), language: 'en' });
  assert.equal(loadSettings(file, 'zh-Hant').language, 'zh-Hant');
  saveSettings(file, withPets({ ...defaults, position: { x: 1, y: 2 } }));
  const settings: Settings = {
    language: 'en',
    finishActionFirst: true,
    keepActionOnGrab: true,
    finishActionOnLeave: false,
    greenScreen: {
      toolFolder: 'E:\\Code\\tool',
      toolNames: { 'my-puppy': '小白' },
      adjustments: { 'my-puppy': { ...DEFAULT_ADJUSTMENT, shrink: 1, watermarks: false } },
      patches: {
        'my-puppy': [
          { shape: 'rectangle', x: 0, y: 0.5, width: 1, height: 0.1, color: [1, 2, 255], spans: null },
        ],
      },
    },
    pets: [
      { position: { x: -300, y: 40 }, characterId: 'my-puppy', size: 215, walkingPaused: true, mode: 'work' },
      { ...defaults, position: { x: 7, y: 8 } },
    ],
  };
  saveSettings(file, settings);
  assert.deepEqual(loadSettings(file, 'en'), settings);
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
    '{"pets":[{"position":7,"size":"3"}]}',
    '{"pets":[{"size":1e999}],"finishActionFirst":"yes","keepActionOnGrab":1,"finishActionOnLeave":0}',
    '{"greenScreen":7}',
    '{"greenScreen":{"toolFolder":1,"toolNames":{"my-puppy":2}}}',
    '{"characterId":5,"size":"giant","walkingPaused":"yes","mode":7}',
  ]) {
    writeFileSync(file, content);
    assert.deepEqual(loadSettings(file, 'zh-Hant'), withPets(defaults), content);
  }
});

test('stays in Chinese after a version without a choice of language', () => {
  writeFileSync(file, JSON.stringify({ pets: [defaults] }));
  assert.equal(loadSettings(file, 'en').language, 'zh-Hant');
  writeFileSync(file, JSON.stringify({ language: 'xx', pets: [defaults] }));
  assert.equal(loadSettings(file, 'en').language, 'zh-Hant');
});

test('keeps the pet saved by a version with a single pet', () => {
  const pet = { position: { x: 5, y: 6 }, characterId: 'my-puppy', size: 75, walkingPaused: true };
  writeFileSync(file, JSON.stringify(pet));
  assert.deepEqual(loadSettings(file, 'en'), withPets({ ...pet, mode: null }));
});

test('reads the size names of earlier versions and limits other sizes', () => {
  const read = (size: unknown): number => {
    writeFileSync(file, JSON.stringify({ pets: [{ size }] }));
    return loadSettings(file, 'en').pets[0]!.size;
  };
  assert.deepEqual(['small', 'medium', 'large'].map(read), [75, 100, 150]);
  assert.deepEqual([1, 355.5, 1e9].map(read), [50, 355.5, 5000]);
});

test('starts no more pets than allowed', () => {
  writeFileSync(file, JSON.stringify({ pets: Array(MAX_PETS + 3).fill(defaults) }));
  assert.equal(loadSettings(file, 'en').pets.length, MAX_PETS);
});

test('limits how the background is removed to what the sliders allow', () => {
  for (const damaged of [null, 7, { shrink: '3', feather: null, clear: 1e999 }]) {
    assert.deepEqual(readAdjustment(damaged), DEFAULT_ADJUSTMENT);
  }
  assert.deepEqual(readAdjustment({ shrink: 99, feather: 1.3, clear: -1, watermarks: false }), {
    ...DEFAULT_ADJUSTMENT,
    shrink: 10,
    feather: 1.5,
    clear: 0,
    watermarks: false,
  });
});

test('keeps the frames with settings of their own in order', () => {
  const adjustment = { ...DEFAULT_ADJUSTMENT, shrink: 1 };
  const frames = [{ frame: 9, adjustment }, { frame: 2, adjustment }, { frame: 0 }, null];
  const keying = readKeying({ frames });
  assert.deepEqual(keying.adjustment, DEFAULT_ADJUSTMENT);
  assert.deepEqual(keying.frames.map(({ frame }) => frame), [2, 9]);
});

test('leaves out covered areas that make no sense', () => {
  const patch = { shape: 'ellipse', x: 0.1, y: 0.2, width: 0.3, height: 0.4, color: null, spans: null };
  const read = (...patches: unknown[]) => readKeying({ patches }).patches;
  assert.deepEqual(read(patch, null, 7), [patch]);
  assert.deepEqual(read({ ...patch, color: [1, 2, 256] }), [patch]);
  for (const damaged of [
    { shape: 'star' },
    { x: -1 },
    { y: 1e999 },
    { width: 0 },
    { height: '1' },
    // Must not turn into a patch for all frames.
    { spans: [] },
    { spans: [{ first: 3, last: 2 }] },
  ]) {
    assert.deepEqual(read({ ...patch, ...damaged }), []);
  }
});

test('leaves out spots that make no sense', () => {
  const point = { frame: 3, x: 0.1, y: 0.2 };
  const spot = { shape: 'spot', target: [1, 2, 3], tolerance: 60, color: null, points: [point] };
  const read = (changes: object) => readKeying({ patches: [{ ...spot, ...changes }] }).patches;
  assert.deepEqual(read({}), [spot]);
  assert.deepEqual(read({ tolerance: 900 }), [{ ...spot, tolerance: 70 }]);
  assert.deepEqual(read({ points: [{ ...point, frame: 0 }, { ...point, x: 2 }, point] }), [spot]);
  for (const damaged of [{ target: null }, { points: [] }, { points: [{ ...point, y: -1 }] }]) {
    assert.deepEqual(read(damaged), []);
  }
});

test('leaves out strokes that make no sense', () => {
  const stroke = { frame: 3, size: 0.01, isEraser: false, points: [[0.1, 0.2]] };
  const brush = { shape: 'brush', color: [1, 2, 3], strokes: [stroke] };
  const read = (...strokes: unknown[]) =>
    readKeying({ patches: [{ ...brush, strokes }] }).patches;
  assert.deepEqual(read(stroke), [brush]);
  assert.deepEqual(read({ ...stroke, points: [[0.1, 0.2], [2, 0], null, 7] }), [brush]);
  for (const damaged of [{ frame: 0 }, { size: 0 }, { size: 'x' }, { points: [] }]) {
    assert.deepEqual(read({ ...stroke, ...damaged }), []);
  }
});
