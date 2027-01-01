import assert from 'node:assert/strict';
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { AlignmentStore } from '../src/main/alignment-store.ts';
import type { InstalledCharacter } from '../src/main/character-files.ts';
import { placeCropped, UNCHANGED, type Alignment } from '../src/shared/placement.ts';

const NONE: Alignment = { reference: null, placements: [] };
const moved = { x: 0.1, y: -0.2, scale: 1.5, mirrored: true };

let directory: string;
let store: AlignmentStore;
let character: InstalledCharacter;

beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'desk-pet-alignment-'));
  store = new AlignmentStore(path.join(directory, 'alignments'));
  const videos = new Map(
    ['idle', 'walk', '__proto__'].map((action) => [action, path.join(directory, `${action}.webm`)]),
  );
  for (const video of videos.values()) await writeFile(video, 'video');
  character = {
    id: 'Puppy',
    name: 'Puppy',
    actions: { rest: ['idle'], random: [], walk: ['walk'], drag: null, click: [], start: [], end: [], other: [], weights: [] },
    videos,
    categories: [],
    modes: [],
  };
});
afterEach(() => rm(directory, { recursive: true }));

test('returns what was saved, also after an import with another case', async () => {
  assert.deepEqual(await store.load(character), NONE);
  await store.save(character, {
    reference: 'idle',
    placements: [['idle', UNCHANGED], ['walk', moved], ['__proto__', moved], ['gone', moved]],
  });
  assert.deepEqual(await store.load({ ...character, id: 'puppy' }), {
    reference: 'idle',
    placements: [['walk', moved], ['__proto__', moved]],
  });
});

test('forgets the placement of a video that was replaced', async () => {
  await store.save(character, { reference: 'idle', placements: [['walk', moved]] });
  await writeFile(character.videos.get('walk')!, 'another video');
  assert.deepEqual(await store.load(character), { reference: 'idle', placements: [] });
});

test('ignores damaged files', async () => {
  await mkdir(path.join(directory, 'alignments'));
  for (const content of ['', 'null', '[]', '{"placements":[null,7,{"action":"walk"}],"reference":3}']) {
    await writeFile(path.join(directory, 'alignments', 'puppy.json'), content);
    assert.deepEqual(await store.load(character), NONE);
  }
});

test('an exported alignment replaces the one of the same character elsewhere', async () => {
  await store.save(character, { reference: 'walk', placements: [['walk', moved]] });
  const text = await store.export(character);

  const other = new AlignmentStore(path.join(directory, 'other'));
  await other.save(character, { reference: 'idle', placements: [['idle', moved]] });
  await other.import(character, text);
  assert.deepEqual(await other.load(character), { reference: 'walk', placements: [['walk', moved]] });
});

test('places videos that show the whole picture like those that the tool cut', async () => {
  // The videos of the default pet stand in for whole ones.
  const crop = { source: { width: 640, height: 360 }, x: 100, y: 20, width: 420, height: 300 };
  const usual = placeCropped(crop)!;
  const sized = new AlignmentStore(path.join(directory, 'alignments'), async () => crop);
  const copy = (name: string, action: string): Promise<void> =>
    copyFile(`assets/default-pet/slime-animation/${name}.webm`, character.videos.get(action)!);
  await copy('walk', 'walk');
  // The other videos cannot be read, so nothing is known about them.
  assert.deepEqual(await sized.load(character), { reference: null, placements: [['walk', usual]] });

  // A person can move it, also to where it would be without the tool.
  for (const placement of [moved, UNCHANGED]) {
    await sized.save(character, { reference: null, placements: [['walk', placement]] });
    assert.deepEqual((await sized.load(character)).placements, [['walk', placement]]);
  }
  // Another video starts again.
  await copy('idle', 'walk');
  assert.deepEqual((await sized.load(character)).placements, [['walk', usual]]);

  // An exported character does not need the tool.
  const text = await sized.export(character);
  await store.import(character, text);
  assert.deepEqual((await store.load(character)).placements, [['walk', usual]]);

  // Made again by the tool, the video is cut and must not be enlarged twice.
  const before = await sized.load(character);
  const usualBefore = await sized.findUsual(character);
  await writeFile(character.videos.get('walk')!, 'cut by the tool');
  await sized.keep(character, before, 'walk', usualBefore);
  assert.deepEqual((await sized.load(character)).placements, []);
});
