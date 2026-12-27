import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { readCrop } from '../src/main/tool-crops.ts';

let folder: string;

beforeEach(async () => {
  folder = await mkdtemp(path.join(tmpdir(), 'desk-pet-tool-'));
  await mkdir(path.join(folder, 'app'));
});
afterEach(() => rm(folder, { recursive: true }));

const describe = (source: unknown, crop: unknown): string =>
  JSON.stringify([{ name: 'Puppy', source, crop }]);

test('reads what the tool measured, or what it came with before that', async () => {
  assert.equal(await readCrop(folder, 'Puppy'), null);

  await writeFile(
    path.join(folder, 'app', 'first-characters.json'),
    describe([1000, 800], [100, 50, 800, 700]),
  );
  const first = { source: { width: 1000, height: 800 }, x: 100, y: 50, width: 800, height: 700 };
  assert.deepEqual(await readCrop(folder, 'Puppy'), first);
  assert.equal(await readCrop(folder, 'Kitten'), null);

  // Notepad may save it with a byte order mark.
  const measured = `\uFEFF${describe([1000, 800], [0, 0, 500, 500])}`;
  await writeFile(path.join(folder, 'characters.json'), measured);
  assert.equal((await readCrop(folder, 'Puppy'))?.width, 500);
});

test('ignores what makes no sense', async () => {
  const damaged = ['', '{}', '[null]', describe([0, 0], [0, 0, 5, 5]), describe([9, 9], ['0', 0, 5, 5])];
  for (const text of damaged) {
    await writeFile(path.join(folder, 'characters.json'), text);
    assert.equal(await readCrop(folder, 'Puppy'), null, text);
  }
});
