import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import type { InstalledCharacter } from '../src/main/character-files.ts';
import { EditStore } from '../src/main/edit-store.ts';
import type { ActionEdit } from '../src/shared/action-edit.ts';
import { DEFAULT_ADJUSTMENT } from '../src/shared/adjustment.ts';

const adjustment = { ...DEFAULT_ADJUSTMENT, shrink: 1 };
const frames = [{ frame: 12, adjustment: { ...DEFAULT_ADJUSTMENT, shrink: 2 } }];
const patch = { shape: 'ellipse', x: 0.1, y: 0.2, width: 0.3, height: 0.4, color: null } as const;
const fromPictures: ActionEdit = {
  adjustment,
  patches: [
    { ...patch, spans: [{ part: 1, first: 1, last: 1 }] },
    { ...patch, spans: null },
    {
      shape: 'spot',
      target: [250, 251, 252],
      tolerance: 60,
      color: [1, 2, 3],
      points: [{ part: 1, frame: 1, x: 0.5, y: 0.25 }],
    },
  ],
  source: {
    kind: 'pictures',
    rate: 16,
    parts: [
      { folder: 'C:\\pictures\\wave', first: 9, last: 40, frames },
      { folder: 'C:\\pictures\\bow', first: 1, last: 1, frames: [] },
    ],
  },
};
const fromVideo: ActionEdit = {
  adjustment: DEFAULT_ADJUSTMENT,
  patches: [],
  source: { kind: 'video', file: 'C:\\idle.mp4', frames: [] },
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
    actions: { rest: ['idle'], random: [], walk: [], drag: null, click: ['wave'], start: [], end: [], other: [], weights: [] },
    videos,
    categories: [],
    modes: [],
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

test('reads what earlier versions saved', async () => {
  const range = { first: 9, last: 40, rate: 16 };
  const stored = [
    { action: 'idle', bytes: 5, source: 'C:\\idle.mp4', range: null },
    { action: 'wave', bytes: 5, source: 'C:\\wave', range, adjustment, frames },
  ];
  await mkdir(path.join(directory, 'edits'));
  await writeFile(path.join(directory, 'edits', 'puppy.json'), JSON.stringify(stored));
  const parts = [{ folder: 'C:\\wave', first: 9, last: 40, frames }];
  const expected: [string, ActionEdit][] = [
    ['idle', fromVideo],
    ['wave', { adjustment, patches: [], source: { kind: 'pictures', rate: 16, parts } }],
  ];
  assert.deepEqual(await store.load(character), new Map(expected));
});

test('ignores damaged files', async () => {
  await mkdir(path.join(directory, 'edits'));
  const damaged = [
    '',
    'null',
    '{}',
    '[null, 7, {"action": "idle", "bytes": 5}]',
    '[{"action": "idle", "bytes": 5, "source": "a", "range": {"first": 1}}]',
    '[{"action": "idle", "bytes": 5, "source": {"kind": "pictures", "rate": 24, "parts": []}}]',
  ];
  for (const content of damaged) {
    await writeFile(path.join(directory, 'edits', 'puppy.json'), content);
    assert.equal((await store.load(character)).size, 0);
  }
});
