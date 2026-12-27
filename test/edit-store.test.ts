import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import type { InstalledCharacter } from '../src/main/character-files.ts';
import { EditStore } from '../src/main/edit-store.ts';
import type { ActionEdit } from '../src/shared/action-edit.ts';
import { DEFAULT_ADJUSTMENT } from '../src/shared/adjustment.ts';

const fromPictures: ActionEdit = {
  source: 'C:\\pictures\\wave',
  range: { first: 9, last: 40, rate: 16 },
  adjustment: { ...DEFAULT_ADJUSTMENT, shrink: 1 },
  frames: [{ frame: 12, adjustment: { ...DEFAULT_ADJUSTMENT, shrink: 2 } }],
};
const fromVideo: ActionEdit = {
  source: 'C:\\idle.mp4',
  range: null,
  adjustment: DEFAULT_ADJUSTMENT,
  frames: [],
};

let directory: string;
let store: EditStore;
let character: InstalledCharacter;

beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'desk-pet-edits-'));
  store = new EditStore(path.join(directory, 'edits'));
  const videos = new Map(
    ['idle', 'wave'].map((action) => [action, path.join(directory, `${action}.webm`)]),
  );
  for (const video of videos.values()) await writeFile(video, 'video');
  character = {
    id: 'Puppy',
    name: 'Puppy',
    actions: { rest: ['idle'], random: [], walk: [], drag: null, click: ['wave'], other: [] },
    videos,
    categories: [],
  };
});
afterEach(() => rm(directory, { recursive: true }));

test('remembers what each action was made from', async () => {
  assert.equal((await store.load(character)).size, 0);
  await store.record(character, 'idle', fromVideo);
  await store.record(character, 'wave', fromPictures);
  const expected = new Map([['idle', fromVideo], ['wave', fromPictures]]);
  assert.deepEqual(await store.load({ ...character, id: 'puppy' }), expected);
});

test('forgets a video that was replaced, but not the others', async () => {
  await store.record(character, 'idle', fromVideo);
  await store.record(character, 'wave', fromPictures);
  await writeFile(character.videos.get('wave')!, 'another video');
  assert.deepEqual(await store.load(character), new Map([['idle', fromVideo]]));
});

test('ignores damaged files', async () => {
  await mkdir(path.join(directory, 'edits'));
  const damaged = [
    '',
    'null',
    '{}',
    '[null, 7, {"action": "idle", "bytes": 5}]',
    '[{"action": "idle", "bytes": 5, "source": "a", "range": {"first": 1}}]',
  ];
  for (const content of damaged) {
    await writeFile(path.join(directory, 'edits', 'puppy.json'), content);
    assert.equal((await store.load(character)).size, 0);
  }
});
