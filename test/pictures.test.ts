import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { ImportError } from '../src/main/import-error.ts';
import {
  filesOf,
  isPicture,
  joinFrames,
  joinParts,
  joinPatches,
  listPictures,
  nameOf,
  selectPart,
  sortFolders,
  splitFrames,
  splitPatches,
} from '../src/main/pictures.ts';
import { newPictureUrl, parsePicturePath } from '../src/shared/add-action-bridge.ts';
import type { Patch, PlacedSpan } from '../src/shared/patch.ts';
import { DEFAULT_ADJUSTMENT } from '../src/shared/adjustment.ts';

let directory: string;
before(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'desk-pet-pictures-'));
});
after(() => rm(directory, { recursive: true }));

test('lists the pictures of a folder by number', async () => {
  const folder = path.join(directory, 'wave');
  await mkdir(path.join(folder, 'more.png'), { recursive: true });
  for (const name of ['10.png', '9.PNG', '1.png', 'notes.txt', 'video.mp4']) {
    await writeFile(path.join(folder, name), '');
  }
  const found = await listPictures(folder);
  const files = ['1.png', '9.PNG', '10.png'].map((name) => path.join(folder, name));
  assert.deepEqual(found, { path: folder, files });

  assert.deepEqual(selectPart(found, 2, 3), { folder, files: files.slice(1), first: 2 });
  for (const [first, last] of [[0, 3], [3, 2], [2, 4], [1.5, 2]] as const) {
    assert.equal(selectPart(found, first, last), null);
  }
  await assert.rejects(listPictures(path.join(folder, 'more.png')), ImportError);
});

test('joins the pictures of several folders', () => {
  const folder = (name: string) => ({
    path: name,
    files: Array.from({ length: 9 }, (_, index) => `${name}/${index + 1}.png`),
  });
  // The same folder can be used twice.
  const parts = [
    selectPart(folder('b'), 8, 9),
    selectPart(folder('a'), 3, 3),
    selectPart(folder('b'), 1, 2),
  ];
  const sequence = joinParts(parts, 24)!;
  assert.deepEqual(filesOf(sequence), ['b/8.png', 'b/9.png', 'a/3.png', 'b/1.png', 'b/2.png']);
  assert.equal(nameOf(sequence), 'b ＋ a ＋ b');
  assert.equal(joinParts([...parts, null], 24), null);
  assert.equal(joinParts([parts[1]!], 24), null);
  assert.equal(joinParts(parts, 0), null);
  assert.equal(joinParts(parts, 1.5), null);

  const own = (...frames: number[]) =>
    frames.map((frame) => ({ frame, adjustment: { ...DEFAULT_ADJUSTMENT, shrink: frame / 2 } }));
  const framesOfParts = [own(9), own(3), own(2)];
  const joined = joinFrames(sequence, framesOfParts);
  assert.deepEqual(joined.map(({ frame }) => frame), [2, 3, 5]);
  assert.deepEqual(splitFrames(sequence, joined), framesOfParts);
  // Those of pictures that are not used are left out.
  assert.deepEqual(joinFrames(sequence, [own(7), own(2, 4), own(3)]), []);
});

test('orders folders by the numbers in their names', () => {
  const folders = ['z/10', 'z/9', 'a/11'];
  assert.deepEqual(sortFolders(folders), ['z/9', 'z/10', 'a/11']);
});

test('tells pictures and their addresses apart from others', () => {
  assert.ok(isPicture('a/B.PNG'));
  assert.ok(!isPicture('a.png/b.mp4'));
  assert.deepEqual(parsePicturePath(`/${newPictureUrl(3, 12)}`), { folder: 3, number: 12 });
  for (const other of ['/new-action/pictures/1', '/new-action/pictures/1/0', '/new-action/video']) {
    assert.equal(parsePicturePath(other), null);
  }
});

test('keeps covered areas with their pictures when folders are arranged in another way', () => {
  const part = (folder: string, first: number, count: number) => ({
    folder,
    first,
    files: Array.from({ length: count }, (_, index) => `${folder}/${first + index}.png`),
  });
  const box = { shape: 'rectangle', x: 0, y: 0, width: 1, height: 1, color: null } as const;
  const always: Patch = { ...box, spans: null };
  const patch: Patch = { ...box, spans: [{ first: 2, last: 5 }] };
  const sequence = { parts: [part('a', 4, 3), part('b', 1, 4)], rate: 24 };

  const placed = splitPatches(sequence, [always, patch]);
  const spans: PlacedSpan[] = [
    { part: 0, first: 5, last: 6 },
    { part: 1, first: 1, last: 2 },
  ];
  assert.deepEqual(placed, [always, { ...patch, spans }]);
  assert.deepEqual(joinPatches(sequence, placed), [always, patch]);

  // The folders change places, and more pictures of the second one are used.
  const turned = { parts: [part('b', 1, 4), part('a', 3, 4)], rate: 24 };
  const joined: Patch = {
    ...box,
    spans: [
      { first: 1, last: 2 },
      { first: 7, last: 8 },
    ],
  };
  assert.deepEqual(joinPatches(turned, placed, [1, 0]), [always, joined]);
  const split = [
    { part: 1, first: 1, last: 2 },
    { part: 0, first: 5, last: 6 },
  ];
  assert.deepEqual(splitPatches(turned, [always, joined], [1, 0]), [
    always,
    { ...patch, spans: split },
  ]);
  // Without any of its pictures, a patch is gone.
  assert.deepEqual(joinPatches({ parts: [part('a', 1, 3)], rate: 24 }, placed), [always]);
});

test('keeps the points of a spot with their pictures', () => {
  const part = (folder: string, first: number, count: number) => ({
    folder,
    first,
    files: Array.from({ length: count }, (_, index) => `${folder}/${first + index}.png`),
  });
  const spot = { shape: 'spot', target: [250, 250, 250], tolerance: 70, color: null } as const;
  const at = (frame: number, x: number) => ({ frame, x, y: 0.5 });
  const patch: Patch = { ...spot, target: [250, 250, 250], points: [at(3, 0.3), at(4, 0.4)] };
  const sequence = { parts: [part('a', 4, 3), part('b', 1, 4)], rate: 24 };

  const placed = splitPatches(sequence, [patch]);
  assert.deepEqual(placed, [
    { ...patch, points: [{ part: 0, ...at(6, 0.3) }, { part: 1, ...at(1, 0.4) }] },
  ]);
  assert.deepEqual(joinPatches(sequence, placed), [patch]);
  const turned = { parts: [part('b', 1, 4), part('a', 4, 3)], rate: 24 };
  assert.deepEqual(joinPatches(turned, placed, [1, 0]), [
    { ...patch, points: [at(1, 0.4), at(7, 0.3)] },
  ]);
  assert.deepEqual(joinPatches({ parts: [part('a', 1, 3)], rate: 24 }, placed), []);
});

test('keeps strokes with their pictures, in the order they were drawn', () => {
  const part = (folder: string, count: number) => ({
    folder,
    first: 1,
    files: Array.from({ length: count }, (_, index) => `${folder}/${1 + index}.png`),
  });
  const stroke = (frame: number, isEraser: boolean) => {
    const points: [number, number][] = [[0.1, 0.2]];
    return { frame, size: 0.01, isEraser, points };
  };
  const strokes = [stroke(4, false), stroke(1, false), stroke(4, true)];
  const patch: Patch = { shape: 'brush', color: null, strokes };
  const sequence = { parts: [part('a', 3), part('b', 2)], rate: 24 };
  const placed = splitPatches(sequence, [patch]);
  assert.deepEqual(placed, [
    {
      ...patch,
      strokes: [
        { part: 0, ...stroke(1, false) },
        { part: 1, ...stroke(1, false) },
        { part: 1, ...stroke(1, true) },
      ],
    },
  ]);
  const turned = { parts: [part('b', 2), part('a', 3)], rate: 24 };
  assert.deepEqual(joinPatches(turned, placed, [1, 0]), [
    { ...patch, strokes: [stroke(1, false), stroke(1, true), stroke(3, false)] },
  ]);
});
