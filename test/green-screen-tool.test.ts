import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import {
  findTool,
  requirePictures,
  runTool,
  writePictureList,
  type GreenScreenTool,
  type Progress,
  type Standard,
} from '../src/main/green-screen-tool.ts';
import { ImportError } from '../src/main/import-error.ts';

let directory: string;
let tool: GreenScreenTool;
const progress: Progress[] = [];

before(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'desk-pet-tool-'));
  // The way Windows extracts a zip: a folder inside a folder.
  const folder = path.join(directory, 'green-screen-tool');
  await mkdir(folder);
  const command = [process.execPath, 'tool.mjs'];
  await writeFile(path.join(folder, 'interface.json'), JSON.stringify({ interface: 1, command }));
  await cp('test/green-screen-tool.mjs', path.join(folder, 'tool.mjs'));
  await writeFile(path.join(folder, 'known.json'), '["小白"]');
  await writeFile(path.join(folder, 'result.webm'), 'ready');
  tool = await findTool(directory);
  assert.equal(tool.folder, folder);
});
after(() => rm(directory, { recursive: true, maxRetries: 5 }));

const output = (): string => path.join(directory, 'out.webm');
const run = (video: string, standard: Standard, signal = new AbortController().signal) =>
  runTool(tool, { video, output: output(), standard }, signal, (step) => progress.push(step));
const known = (name: string): Standard => ({ kind: 'known', name });

test('converts a video and passes on what the tool says', async () => {
  assert.deepEqual(await run('walk warn.mp4', known('小白')), {
    kind: 'done',
    warnings: ['超出右邊。'],
  });
  assert.equal(await readFile(output(), 'utf8'), 'ready');
  assert.deepEqual(progress, [{ stage: 'convert', fraction: 0.5 }]);
});

test('tells known and unknown characters apart', async () => {
  assert.deepEqual(await run('a.mp4', known('小黑')), { kind: 'unknown', known: ['小白'] });
  const added: Standard = { kind: 'new', name: '-小白', measure: 'b.mp4', replace: false };
  assert.deepEqual(await run('a.mp4', { ...added, name: '小白' }), { kind: 'taken' });
  assert.deepEqual(await run('a.mp4', added), { kind: 'done', warnings: [] });
  const received = JSON.parse(await readFile(path.join(tool.folder, 'last.json'), 'utf8'));
  assert.equal(received['new-character'], '-小白');
  assert.equal(received.measure, 'b.mp4');
});

test('takes pictures when the tool is new enough', async () => {
  assert.throws(() => requirePictures(tool), ImportError);
  const file = path.join(tool.folder, 'interface.json');
  const stored = JSON.parse(await readFile(file, 'utf8'));
  await writeFile(file, JSON.stringify({ ...stored, pictures: true }));
  requirePictures(await findTool(directory));

  const list = path.join(directory, 'pictures.json');
  await writePictureList(list, { name: '揮手', files: ['揮手/1.png', '揮手/2.png'], rate: 24 });
  assert.equal((await run(list, known('小白'))).kind, 'done');
  const received = JSON.parse(await readFile(path.join(tool.folder, 'last.json'), 'utf8'));
  assert.deepEqual(received.list, { rate: 24, pictures: ['揮手/1.png', '揮手/2.png'] });
});

test('explains failures', async () => {
  const refused = (reason: RegExp) => (error: unknown) =>
    error instanceof ImportError && reason.test(error.message);
  await assert.rejects(run('grey.mp4', known('小白')), refused(/不是綠色/));
  await assert.rejects(run('crash.mp4', known('小白')), refused(/中途停止/));
  const missing = { ...tool, command: [path.join(directory, 'none.exe')] as const };
  await assert.rejects(
    runTool(
      missing,
      { video: 'a.mp4', output: output(), standard: known('小白') },
      new AbortController().signal,
      () => {},
    ),
    refused(/無法啟動/),
  );
});

test('stops the tool when it is cancelled', async () => {
  const cancel = new AbortController();
  setTimeout(() => cancel.abort(), 300);
  assert.deepEqual(await run('slow.mp4', known('小白'), cancel.signal), { kind: 'cancelled' });
});

test('refuses folders without a tool it can use', async () => {
  const folder = path.join(directory, 'other');
  const refused = async (reason: RegExp): Promise<void> =>
    assert.rejects(findTool(folder), (error: Error) => {
      assert.ok(error instanceof ImportError);
      assert.match(error.message, reason);
      return true;
    });
  await refused(/找不到/);
  await mkdir(path.join(folder, 'app'), { recursive: true });
  await writeFile(path.join(folder, 'app', 'main.py'), '');
  await refused(/舊版/);
  for (const [text, reason] of [
    ['{"interface":2,"command":["a"]}', /不相容/],
    ['null', /不相容/],
    ['{"interface":1,"command":[]}', /不完整/],
    ['{"interface":1,"command":[7]}', /不完整/],
  ] as const) {
    await writeFile(path.join(folder, 'interface.json'), text);
    await refused(reason);
  }
});
