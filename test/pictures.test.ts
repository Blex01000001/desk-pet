import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { ImportError } from '../src/main/import-error.ts';
import { isPicture, listPictures, selectPictures } from '../src/main/pictures.ts';
import { newPictureUrl, parsePicturePath } from '../src/shared/add-action-bridge.ts';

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
  const files = await listPictures(folder);
  assert.deepEqual(files, ['1.png', '9.PNG', '10.png'].map((name) => path.join(folder, name)));

  const range = { first: 2, last: 3, rate: 16 };
  assert.deepEqual(selectPictures(files, range), {
    name: 'wave',
    files: files.slice(1),
    first: 2,
    rate: 16,
  });
  for (const wrong of [{ first: 0 }, { first: 3 }, { last: 4 }, { rate: 0 }, { rate: 1.5 }]) {
    assert.equal(selectPictures(files, { ...range, ...wrong }), null);
  }
});

test('refuses a single picture', async () => {
  const folder = path.join(directory, 'alone');
  await mkdir(folder);
  await writeFile(path.join(folder, '1.png'), '');
  await assert.rejects(listPictures(folder), ImportError);
});

test('tells pictures and their addresses apart from others', () => {
  assert.ok(isPicture('a/B.PNG'));
  assert.ok(!isPicture('a.png/b.mp4'));
  assert.equal(parsePicturePath(`/${newPictureUrl(12)}`), 12);
  for (const other of ['/new-action/pictures/0', '/new-action/pictures/1/2', '/new-action/video']) {
    assert.equal(parsePicturePath(other), null);
  }
});
