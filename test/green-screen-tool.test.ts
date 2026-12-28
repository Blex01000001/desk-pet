import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import {
  findTool,
  runTool,
  updateTool,
  writePictureList,
  type GreenScreenTool,
  type Progress,
  type Standard,
  type Trial,
} from '../src/main/green-screen-tool.ts';
import { DEFAULT_ADJUSTMENT, type Keying } from '../src/shared/adjustment.ts';
import type { Patch } from '../src/shared/patch.ts';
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
  await writeFile(path.join(folder, 'interface.json'), JSON.stringify({ interface: 1, frames: true, command }));
  await cp('test/green-screen-tool.mjs', path.join(folder, 'tool.mjs'));
  await writeFile(path.join(folder, 'known.json'), '["小白"]');
  await writeFile(path.join(folder, 'result.webm'), 'ready');
  await writeFile(path.join(folder, 'preview.png'), 'picture');
  tool = await findTool(directory);
  assert.equal(tool.folder, folder);
});
after(() => rm(directory, { recursive: true, maxRetries: 5 }));

const output = (): string => path.join(directory, 'out.webm');
const acceptAll = async (): Promise<Keying> => ({
  adjustment: DEFAULT_ADJUSTMENT,
  frames: [],
  patches: [],
});
const run = (
  video: string,
  standard: Standard,
  signal = new AbortController().signal,
  adjust: (trial: Trial) => Promise<Keying | null> = acceptAll,
) =>
  runTool(tool, { video, output: output(), standard }, signal, adjust, (step) =>
    progress.push(step),
  );
const received = async () =>
  JSON.parse(await readFile(path.join(tool.folder, 'last.json'), 'utf8'));
const known = (name: string): Standard => ({ kind: 'known', name });

test('converts a video and passes on what the tool says', async () => {
  assert.deepEqual(await run('walk warn.mp4', known('小白')), {
    kind: 'done',
    warnings: ['超出右邊。'],
  });
  assert.equal(await readFile(output(), 'utf8'), 'ready');
  assert.deepEqual(progress, [{ stage: 'convert', fraction: 0.5 }]);
});

test('updates the tool, and leaves one alone that cannot do that', async () => {
  assert.equal(await updateTool(tool), null);
  const update = (code: string) =>
    updateTool({ ...tool, updateCommand: [process.execPath, '-e', code] });
  assert.equal(await update(`console.log('{"event": "needs-all"}')`), 'needs-all');
  assert.equal(await update('process.exit(1)'), null);
  assert.equal(await updateTool({ ...tool, updateCommand: [path.join(directory, 'gone')] }), null);
});

test('tells known and unknown characters apart', async () => {
  assert.deepEqual(await run('a.mp4', known('小黑')), { kind: 'unknown', known: ['小白'] });
  const added: Standard = { kind: 'new', name: '-小白', measure: 'b.mp4', replace: false };
  assert.deepEqual(await run('a.mp4', { ...added, name: '小白' }), { kind: 'taken' });
  assert.deepEqual(await run('a.mp4', added), { kind: 'done', warnings: [] });
  const { measure, 'new-character': name } = await received();
  assert.deepEqual([name, measure], ['-小白', 'b.mp4']);
});

test('shows frames until the settings are chosen', async () => {
  const chosen = { ...DEFAULT_ADJUSTMENT, shrink: 2, watermarks: false };
  const picture = path.join(directory, '預覽.png');
  const box = { x: 0.1, y: 0.2, width: 0.3, height: 0.4 };
  const patch: Patch = { shape: 'ellipse', ...box, color: [1, 2, 3], spans: [{ first: 2, last: 7 }] };
  const sent = { shape: 'ellipse', ...box, color: [1, 2, 3], frames: [[2, 7]] };
  const never = new AbortController().signal;
  const result = await run('a.mp4', known('小白'), never, async ({ total, picture: info, preview }) => {
    assert.equal(total, 10);
    assert.deepEqual(info, {
      crop: { x: 0.25, y: 0, width: 0.5, height: 1 },
      background: [0, 250, 10],
      canFollow: true,
      canPaint: true,
    });
    await preview({ frame: 1, adjustment: DEFAULT_ADJUSTMENT, patches: [], isOriginal: true }, picture);
    assert.equal(await readFile(picture, 'utf8'), 'picture');
    await preview({ frame: 7, adjustment: chosen, patches: [patch], isOriginal: false }, picture);
    return {
      adjustment: DEFAULT_ADJUSTMENT,
      frames: [{ frame: 7, adjustment: chosen }],
      patches: [patch, { ...patch, spans: null }],
    };
  });
  assert.equal(result.kind, 'done');
  const { previews, settings, frames, patches } = await received();
  assert.deepEqual(previews, [
    { frame: 1, settings: DEFAULT_ADJUSTMENT, patches: [], original: true },
    { frame: 7, settings: chosen, patches: [sent], original: false },
  ]);
  assert.deepEqual(settings, DEFAULT_ADJUSTMENT);
  assert.deepEqual(frames, [{ frame: 7, settings: chosen }]);
  assert.deepEqual(patches, [sent, { ...sent, frames: null }]);

  assert.deepEqual(await run('a.mp4', known('小白'), never, async () => null), {
    kind: 'cancelled',
  });
});

test('finds spots while a preview is under way', async () => {
  const picture = path.join(directory, 'spot.png');
  const never = new AbortController().signal;
  const place = { frame: 5, x: 0.5, y: 0.25, tolerance: 60 };
  const spot: Patch = {
    shape: 'spot',
    target: [250, 251, 252],
    tolerance: 60,
    color: null,
    points: [{ frame: 5, x: 0.5, y: 0.25 }],
  };
  const stroke = { frame: 5, size: 0.02, points: [[0.1, 0.2], [0.3, 0.4]] as [number, number][] };
  const brush: Patch = { shape: 'brush', color: null, strokes: [{ ...stroke, isEraser: true }] };
  const result = await run('a.mp4', known('小白'), never, async ({ preview, follow }) => {
    const request = { frame: 1, adjustment: DEFAULT_ADJUSTMENT, patches: [], isOriginal: false };
    const [, found, single, large] = await Promise.all([
      preview(request, picture),
      follow({ ...place, target: null, isSingle: false }),
      follow({ ...place, target: [1, 2, 3], isSingle: true }),
      follow({ ...place, x: 0, y: 0, target: null, isSingle: false }),
    ]);
    assert.deepEqual(found, {
      points: [
        { frame: 4, x: 0.49, y: 0.25 },
        { frame: 5, x: 0.5, y: 0.25 },
        { frame: 6, x: 0.51, y: 0.25 },
      ],
      target: [250, 251, 252],
      isTooLarge: false,
    });
    assert.deepEqual(single, { points: spot.points, target: [1, 2, 3], isTooLarge: false });
    assert.deepEqual(large, { points: [], target: [250, 251, 252], isTooLarge: true });
    return { adjustment: DEFAULT_ADJUSTMENT, frames: [], patches: [spot, brush] };
  });
  assert.equal(result.kind, 'done');
  assert.deepEqual((await received()).patches, [
    { ...spot, points: [[5, 0.5, 0.25]] },
    { ...brush, strokes: [{ ...stroke, erase: true }] },
  ]);
});

test('ends when the tool stops while it is being adjusted', async () => {
  let failed = false;
  const adjust = async ({ preview }: Trial): Promise<Keying> => {
    const request = { frame: 9, adjustment: DEFAULT_ADJUSTMENT, patches: [], isOriginal: false };
    await preview(request, 'none.png').catch(() => {
      failed = true;
    });
    // A window would still be waiting for the person.
    return new Promise(() => {});
  };
  await assert.rejects(
    run('a.mp4', known('小白'), new AbortController().signal, adjust),
    /中途停止/,
  );
  assert.equal(failed, true);
});

test('takes a list of pictures', async () => {
  const list = path.join(directory, 'pictures.json');
  const part = { folder: '揮手', files: ['揮手/1.png', '揮手/2.png'], first: 1 };
  await writePictureList(list, { parts: [part], rate: 24 });
  assert.equal((await run(list, known('小白'))).kind, 'done');
  assert.deepEqual((await received()).list, { rate: 24, pictures: ['揮手/1.png', '揮手/2.png'] });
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
      acceptAll,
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
    ['{"interface":1,"command":["a"],"adjust":true}', /舊版/],
    ['{"interface":1,"command":[]}', /不完整/],
    ['{"interface":1,"command":[7]}', /不完整/],
  ] as const) {
    await writeFile(path.join(folder, 'interface.json'), text);
    await refused(reason);
  }
});

test('tells the tool the language when it knows any', async () => {
  await run('walk.mp4', known('小白'));
  assert.equal((await received()).language, undefined);
  const file = path.join(tool.folder, 'interface.json');
  const stored = JSON.parse(await readFile(file, 'utf8'));
  await writeFile(file, JSON.stringify({ ...stored, languages: ['zh-Hant', 'en'] }));
  const { languages } = await findTool(directory);
  tool = { ...tool, languages };
  await run('walk.mp4', known('小白'));
  assert.equal((await received()).language, 'zh-Hant');
  tool = { ...tool, languages: [] };
  await writeFile(file, JSON.stringify(stored));
});
