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
  listPictures,
  nameOf,
  selectPart,
  sortFolders,
  splitFrames,
} from '../src/main/pictures.ts';
import { newPictureUrl, parsePicturePath } from '../src/shared/add-action-bridge.ts';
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
