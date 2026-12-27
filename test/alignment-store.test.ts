import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { AlignmentStore } from '../src/main/alignment-store.ts';
import type { InstalledCharacter } from '../src/main/character-files.ts';
import { UNCHANGED, type Alignment } from '../src/shared/placement.ts';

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
    actions: { rest: ['idle'], random: [], walk: ['walk'], drag: null, click: [], start: [], end: [], other: [] },
    videos,
    categories: [],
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
