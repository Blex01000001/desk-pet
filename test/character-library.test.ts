import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readdir, readFile, rename, rm, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { nameOfCategory } from '../src/main/action-categories.ts';
import type { InstalledCharacter } from '../src/main/character-files.ts';
import { CharacterLibrary } from '../src/main/character-library.ts';
import { ImportError } from '../src/main/import-error.ts';
import type { ModeChanges } from '../src/shared/manage-bridge.ts';
import { makeZip, type ZipItem } from './zip-writer.ts';

const MB = 1024 * 1024;
const webm = (text = ''): Buffer =>
  Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.from(text)]);

const config = (animations: unknown = {}, name = '小白'): ZipItem => ({
  name: 'my-puppy-config.json',
  data: JSON.stringify({ pets: [{ name }], animations }),
});
const video = (action: string, text = action): ZipItem => ({
  name: `my-puppy-animation/${action}.webm`,
  data: webm(text),
});

let directory: string;
let root: string;
let library: CharacterLibrary;

beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'desk-pet-library-'));
  root = path.join(directory, 'characters');
  library = new CharacterLibrary(root, ['slime']);
});
afterEach(() => rm(directory, { recursive: true }));

async function importItems(items: readonly ZipItem[]) {
  const zipPath = path.join(directory, 'any name.zip');
  await writeFile(zipPath, makeZip(items));
  return (await library.import(zipPath)).character;
}

const refused = (items: readonly ZipItem[], reason: RegExp) =>
  assert.rejects(importItems(items), (error) => {
    assert.ok(error instanceof ImportError, String(error));
    assert.match(error.message, reason);
    return true;
  });

test('imports a character and sorts its actions', async () => {
  const character = await importItems([
    config({
      idle: ['idle'],
      drag: ['hang'],
      clicks: ['hop'],
      moves: { actions: [{ name: 'walk' }] },
      categories: [{ weight: 36, actions: ['read', 'hop'] }],
    }),
    ...['idle', 'hang', 'hop', 'walk', 'read'].map((action) => video(action)),
  ]);
  assert.equal(character.id, 'my-puppy');
  assert.equal(character.name, '小白');
  assert.deepEqual(character.actions, {
    rest: ['idle'],
    random: [{ name: 'read', weight: 36 }],
    walk: ['walk'],
    drag: 'hang',
    click: ['hop'],
    start: [],
    end: [],
    other: [],
    weights: [],
  });
  assert.deepEqual(await readFile(character.videos.get('read')!), webm('read'));
  assert.deepEqual((await library.list()).map(({ id }) => id), ['my-puppy']);
  assert.deepEqual(await readdir(root), ['my-puppy']);
});

test('accepts an outer folder and ignores every other file', async () => {
  await importItems([
    { name: 'outer/' },
    { name: 'outer/my-puppy-config.json', data: '\uFEFF{}' },
    { name: 'outer/my-puppy-animation/idle.webm', data: webm(), method: 0 },
    { name: 'outer/my-puppy-animation/LOUD.WEBM', data: 'no' },
    { name: 'outer/my-puppy-animation/too/deep/more.webm', data: 'no' },
    { name: 'outer/my-puppy-avatar.png', data: 'no' },
    { name: 'outer/run.exe', data: 'no' },
    { name: 'my-puppy-animation/elsewhere.webm', data: 'no' },
    { name: '__MACOSX/outer/._my-puppy-config.json', data: 'no' },
    { name: 'outer/.DS_Store', data: 'no' },
    { name: 'outer/my-puppy-animation/Thumbs.db', data: 'no' },
  ]);
  const files = await readdir(path.join(root, 'my-puppy'), { recursive: true });
  assert.deepEqual(files.sort(), [
    'imported.json',
    'my-puppy-animation',
    path.join('my-puppy-animation', 'idle.webm'),
    'my-puppy-config.json',
  ]);
});

test('keeps folders of videos and names the categories after them', async () => {
  const character = await importItems([
    config({ idle: ['idle', 'cake'], clicks: ['wave'] }),
    video('idle'),
    video('点心/cake'),
    video('点心/wave'),
    video('empty'),
  ]);
  assert.deepEqual(character.actions.rest, ['idle', 'cake']);
  assert.deepEqual(character.actions.click, ['wave']);
  const labels = (categories: typeof character.categories) =>
    Object.fromEntries(
      categories.map(({ actions, ...category }) => [nameOfCategory(category), [...actions].sort()]),
    );
  assert.deepEqual(labels(character.categories), {
    日常: ['idle'],
    点心: ['cake', 'wave'],
    其他: ['empty'],
  });
  assert.deepEqual(await readFile(character.videos.get('cake')!), webm('点心/cake'));

  // A replaced video stays in its folder.
  const changed = await library.addAction('my-puppy', 'cake', 'idle', await videoFile(webm('new')));
  assert.equal(changed.videos.get('cake'), character.videos.get('cake'));
  assert.deepEqual(await readFile(changed.videos.get('cake')!), webm('new'));

  // People can also sort the videos by hand, but a name counts only once.
  const animations = library.animationFolder('my-puppy');
  await mkdir(path.join(animations, 'mine'));
  await rename(path.join(animations, 'idle.webm'), path.join(animations, 'mine', 'idle.webm'));
  await cp(path.join(animations, 'empty.webm'), path.join(animations, 'mine', 'EMPTY.webm'));
  const sorted = (await library.load('my-puppy'))!;
  assert.deepEqual(labels(sorted.categories), {
    mine: ['idle'],
    点心: ['cake', 'wave'],
    其他: ['empty'],
  });
});

test('checks the videos in folders like the others', async () => {
  await refused([config(), video('idle'), video('eat/IDLE')], /同名/);
  await refused([config(), { ...video('eat/cake'), data: 'GIF89a' }], /不是 WebM/);
  await refused([config(), video('eat/../../cake')], /不安全|損壞或不符合規格/);
  await refused([config(), ...Array.from({ length: 301 }, (_, i) => video(`f${i % 9}/v${i}`))], /300 個/);
});

test('works without any optional field', async () => {
  const character = await importItems([
    { name: 'my-puppy-config.json', data: '{}' },
    video('dance'),
  ]);
  assert.equal(character.name, 'my-puppy');
  assert.equal(character.actions.drag, null);
  assert.deepEqual(character.actions.rest, ['dance']);
});

test('replaces an earlier import as a whole, even when the case differs', async () => {
  await importItems([config(), video('old')]);
  const updated = await importItems([config({}, '新名字'), video('new')]);
  assert.equal(updated.name, '新名字');
  assert.deepEqual([...updated.videos.keys()], ['new']);

  await importItems([
    { name: 'My-Puppy-config.json', data: '{}' },
    { name: 'My-Puppy-animation/idle.webm', data: webm() },
  ]);
  assert.deepEqual(await readdir(root), ['My-Puppy']);
});

test('never replaces a character the user made or a built-in one', async () => {
  const own = path.join(root, 'my-puppy');
  await mkdir(own, { recursive: true });
  await writeFile(path.join(own, 'drawing.txt'), 'mine');
  await refused([config(), video('idle')], /自己建立/);
  assert.deepEqual(await readdir(own), ['drawing.txt']);

  await refused(
    [
      { name: 'Slime-config.json', data: '{}' },
      { name: 'Slime-animation/idle.webm', data: webm() },
    ],
    /內建角色/,
  );
});

test('keeps the earlier character when an import fails', async () => {
  await importItems([config(), video('idle', 'original')]);
  // The checksum is only known to be wrong once the file is being written.
  await refused([config(), video('idle'), { ...video('zoom'), claimedCrc: 1 }], /損壞/);
  const [character] = await library.list();
  assert.deepEqual(await readFile(character!.videos.get('idle')!), webm('original'));
  assert.deepEqual(await readdir(root), ['my-puppy']);
});

test('refuses packs that do not hold exactly one character', async () => {
  await refused([video('idle')], /找不到設定檔/);
  await refused([config(), { name: 'b/other-config.json', data: '{}' }, video('idle')], /多個設定檔/);
  await refused([config()], /找不到動畫/);
  await refused([{ ...config(), data: '{' }, video('idle')], /JSON/);
  await refused([config(), { ...video('idle'), data: 'GIF89a' }], /不是 WebM/);
  await refused([config(), { ...video('idle'), data: '' }], /不是 WebM/);
});

test('refuses unsuitable ids', async () => {
  for (const id of ['', '-a', '_a', 'a b', '小白', 'a'.repeat(65)]) {
    await refused(
      [
        { name: `${id}-config.json`, data: '{}' },
        { name: `${id}-animation/idle.webm`, data: webm() },
      ],
      /id 不符合規定/,
    );
  }
});

test('refuses unsafe paths, wherever they are', async () => {
  for (const name of [
    '../evil.txt',
    'a/../../evil.txt',
    './a.txt',
    'a//b.txt',
    '/etc/passwd',
    'C:/evil.txt',
    'a\\b.txt',
    'a\u0007.txt',
    'what?.txt',
    'a:stream',
    'folder./a.txt',
    'space ',
    'CON',
    'a/nul.txt',
    'com0.webm',
    `${'long/'.repeat(48)}x`,
  ]) {
    await refused([config(), video('idle'), { name }], /不安全|損壞或不符合規格/);
  }
  assert.equal(existsSync(root), false);
});

test('refuses links, encryption, other compression and repeated files', async () => {
  const basic = [config(), video('idle')];
  await refused([...basic, { name: 'link', data: '/etc/passwd', mode: 0o120777 }], /捷徑連結/);
  await refused([...basic, { name: 'pipe', mode: 0o010644 }], /特殊檔案/);
  await refused([...basic, { name: 'secret', flags: 1 }], /加密/);
  await refused([...basic, { name: 'packed', method: 14 }], /壓縮方式/);
  await refused([...basic, video('IDLE')], /重複/);
  await importItems([...basic, { name: 'plain.txt', mode: 0o100644 }, { name: 'dir/', mode: 0o040755 }]);
});

test('refuses packs that are too large', async () => {
  const basic = [config(), video('idle')];
  await refused([...basic, { name: 'huge.bin', claimedSize: 64 * MB + 1 }], /64 MB/);
  await refused([{ ...config(), data: ' '.repeat(MB + 1) }, video('idle')], /1 MB/);
  await refused(
    [config(), ...Array.from({ length: 7 }, (_, i) => ({ ...video(`v${i}`), claimedSize: 60 * MB }))],
    /400 MB/,
  );
  await refused([config(), ...Array.from({ length: 301 }, (_, i) => video(`v${i}`))], /300 個/);
  await refused([...basic, ...Array.from({ length: 1999 }, (_, i) => ({ name: `f${i}` }))], /2000 個/);
});

test('does not trust the sizes stated in the zip', async () => {
  await refused([config(), { ...video('idle', 'x'.repeat(5000)), claimedSize: 10 }], /損壞/);
  assert.deepEqual(await library.list(), []);
});

test('refuses files that are not a zip', async () => {
  const zipPath = path.join(directory, 'fake.zip');
  await writeFile(zipPath, 'not a zip');
  await assert.rejects(library.import(zipPath), ImportError);
});

test('recovers from an import that was cut off', async () => {
  await importItems([config(), video('idle')]);
  const installed = path.join(root, 'my-puppy');

  // Cut off between moving the old character away and the new one in.
  await cp(installed, path.join(root, '.incoming-my-puppy'), { recursive: true });
  await rename(installed, path.join(root, '.replaced-my-puppy'));
  await library.recover();
  assert.deepEqual(await readdir(root), ['my-puppy']);

  // Cut off before the old character was deleted.
  await cp(installed, path.join(root, '.replaced-my-puppy'), { recursive: true });
  await library.recover();
  assert.deepEqual(await readdir(root), ['my-puppy']);
});

test('a missing or damaged character does not load', async () => {
  assert.equal(await library.load('gone'), null);
  assert.equal(await library.load('../characters'), null);
});

async function videoFile(content: Buffer | string): Promise<string> {
  const filePath = path.join(directory, 'chosen.webm');
  await writeFile(filePath, content);
  return filePath;
}

test('adds a video to a folder, and leaves a replaced one where it is', async () => {
  await importItems([config({ idle: ['idle'] }), video('idle')]);
  const add = async (name: string, folder: string | null) =>
    library.addAction('my-puppy', name, 'idle', await videoFile(webm('tea')), folder);
  const animations = library.animationFolder('my-puppy');
  const added = await add('tea', '點心');
  assert.equal(added.videos.get('tea'), path.join(animations, '點心', 'tea.webm'));
  const replaced = await add('tea', null);
  assert.equal(replaced.videos.get('tea'), path.join(animations, '點心', 'tea.webm'));
  await assert.rejects(add('../tea', null), ImportError);
  await assert.rejects(add('cake', '..'), ImportError);
  assert.deepEqual((await readdir(animations)).sort(), ['idle.webm', '點心']);
});

test('adds a video to an imported character', async () => {
  await importItems([config({ idle: ['idle'] }), video('idle')]);
  const changed = await library.addAction('my-puppy', '喝 100% 珍奶', 'idle', await videoFile(webm('tea')));
  assert.deepEqual(changed.actions.rest, ['idle', '喝 100% 珍奶']);
  assert.equal(changed.name, '小白');
  assert.deepEqual(await readFile(changed.videos.get('喝 100% 珍奶')!), webm('tea'));
  assert.deepEqual((await library.load('my-puppy'))?.actions, changed.actions);
  assert.deepEqual((await readdir(path.join(root, 'my-puppy'))).sort(), [
    'imported.json',
    'my-puppy-animation',
    'my-puppy-config.json',
  ]);
});

test('replaces the video and the use of an action with the same name', async () => {
  await importItems([config({ idle: ['idle', 'hop'] }), video('idle'), video('hop')]);
  const changed = await library.addAction('my-puppy', 'hop', 'drag', await videoFile(webm('new')));
  assert.deepEqual(changed.actions.rest, ['idle']);
  assert.equal(changed.actions.drag, 'hop');
  assert.equal(changed.videos.size, 2);
  assert.deepEqual(await readFile(changed.videos.get('hop')!), webm('new'));
});

test('a refused video leaves the character as it was', async () => {
  await importItems([config({ idle: ['idle'] }), ...Array.from({ length: 300 }, (_, i) => video(`v${i}`))]);
  const before = await library.load('my-puppy');
  const add = async (action: string, content: Buffer | string) =>
    library.addAction('my-puppy', action, 'idle', await videoFile(content));
  await assert.rejects(add('v0', 'an mp4'), /不是 WebM/);
  await assert.rejects(add('v0', Buffer.concat([webm(), Buffer.alloc(64 * MB)])), /64 MB/);
  await assert.rejects(add('one more', webm()), /300 個/);
  assert.deepEqual(await library.load('my-puppy'), before);
  assert.deepEqual(await readFile(before!.videos.get('v0')!), webm('v0'));
});

test('an exported character comes back whole', async () => {
  await importItems([
    { ...config(), data: '{"pets":[{"name":"小白"}],"mine":[1]}' },
    video('idle'),
    video('点心/cake'),
  ]);
  const added = await library.addAction('my-puppy', '喝 100% 珍奶', 'drag', await videoFile(webm('tea')));
  const files = (root: string) => readdir(path.join(root, 'my-puppy'), { recursive: true });
  const zipPath = path.join(directory, '我的 備份.zip');
  await writeFile(zipPath, 'an older file');
  await library.export(added, '{"reference":"idle"}', zipPath);

  const otherRoot = path.join(directory, 'other computer');
  const other = new CharacterLibrary(otherRoot, ['slime']);
  const { character, alignment } = await other.import(zipPath);
  assert.equal(alignment, '{"reference":"idle"}');
  assert.equal(character.name, '小白');
  assert.deepEqual(character.actions, added.actions);
  assert.deepEqual(character.categories, added.categories);
  assert.deepEqual((await files(otherRoot)).sort(), (await files(root)).sort());
  for (const [action, video] of added.videos) {
    assert.deepEqual(await readFile(character.videos.get(action)!), await readFile(video));
  }
  const configFile = path.join('my-puppy', 'my-puppy-config.json');
  assert.deepEqual(
    await readFile(path.join(otherRoot, configFile)),
    await readFile(path.join(root, configFile)),
  );
});

test('a pack without an alignment says so', async () => {
  const zipPath = path.join(directory, 'old.zip');
  await writeFile(zipPath, makeZip([config(), video('idle')]));
  assert.equal((await library.import(zipPath)).alignment, null);
});

test('an export that could not be imported leaves the older file alone', async () => {
  await importItems([config(), video('idle')]);
  const animations = library.animationFolder('my-puppy');
  const exports = path.join(directory, 'exports');
  await mkdir(exports);
  const zipPath = path.join(exports, 'backup.zip');
  await writeFile(zipPath, 'an older file');
  const refusesToExport = async (reason: RegExp) => {
    const character = (await library.load('my-puppy'))!;
    await assert.rejects(library.export(character, '{}', zipPath), (error) => {
      assert.ok(error instanceof ImportError, String(error));
      assert.match(error.message, reason);
      return true;
    });
    assert.deepEqual(await readdir(exports), ['backup.zip']);
    assert.equal(await readFile(zipPath, 'utf8'), 'an older file');
  };

  await writeFile(path.join(animations, 'fake.webm'), 'an mp4');
  await refusesToExport(/「fake\.webm」不是 WebM/);
  await writeFile(path.join(animations, 'fake.webm'), webm());
  await truncate(path.join(animations, 'fake.webm'), 301 * MB);
  await refusesToExport(/300 MB/);
});

test('creates a character from one video', async () => {
  const videoPath = await videoFile(webm('stand'));
  const character = await library.create('小白', videoPath);
  assert.match(character.id, /^character-[0-9a-f]{8}$/);
  assert.equal(character.name, '小白');
  assert.deepEqual(character.actions.rest, ['idle']);
  assert.deepEqual(await readFile(character.videos.get('idle')!), webm('stand'));

  const other = await library.create('Salt & Pepper', videoPath);
  assert.match(other.id, /^salt-pepper-[0-9a-f]{8}$/);
  assert.deepEqual(await library.addAction(other.id, 'walk', 'walk', videoPath), await library.load(other.id));
  assert.deepEqual((await library.list()).map(({ name }) => name).sort(), ['Salt & Pepper', '小白']);

  await writeFile(videoPath, 'an MP4');
  await assert.rejects(library.create('小黑', videoPath), ImportError);
  assert.equal((await readdir(root)).length, 2);
});

const refusedChange = (change: Promise<unknown>, reason: RegExp) =>
  assert.rejects(change, (error) => error instanceof ImportError && reason.test(error.message));

test('renames an action wherever the config lists it', async () => {
  const weights = { id: '日常', weight: 5, actions: ['read', 'idle'] };
  await importItems([
    // "book" is listed for a video that the pack lacks.
    config({ idle: ['read', 'idle'], drag: ['book'], turn: ['turn'], categories: [weights] }),
    ...['idle', 'read'].map((action) => video(action)),
  ]);
  const character = await library.editAction('my-puppy', 'read', { name: 'book' });
  assert.deepEqual([...character.videos.keys()].sort(), ['book', 'idle']);
  assert.deepEqual(character.actions.rest, ['book', 'idle']);
  assert.equal(character.actions.drag, null);
  assert.deepEqual(character.actions.random, [
    { name: 'book', weight: 2.5 },
    { name: 'idle', weight: 2.5 },
  ]);
  const text = await readFile(path.join(root, 'my-puppy', 'my-puppy-config.json'), 'utf8');
  assert.deepEqual(JSON.parse(text).animations.turn, ['turn']);
  // Only upper and lower case differ.
  const again = await library.editAction('my-puppy', 'book', { name: 'Book' });
  assert.deepEqual(again.actions.rest, ['Book', 'idle']);
});

test('moves an action between folders and changes its use', async () => {
  await importItems([config({ idle: ['idle', 'cake'] }), video('idle'), video('cake')]);
  let character = await library.editAction('my-puppy', 'cake', { folder: '點心', use: 'click' });
  assert.equal(
    character.videos.get('cake'),
    path.join(library.animationFolder('my-puppy'), '點心', 'cake.webm'),
  );
  assert.deepEqual(character.actions.click, ['cake']);
  assert.deepEqual(character.actions.rest, ['idle']);
  character = await library.editAction('my-puppy', 'cake', { folder: null });
  assert.equal(
    character.videos.get('cake'),
    path.join(library.animationFolder('my-puppy'), 'cake.webm'),
  );
  assert.deepEqual(character.actions.click, ['cake']);
});

test('refuses names that are taken or unsafe', async () => {
  await importItems([config({ idle: ['idle'] }), video('idle'), video('cake')]);
  const edit = (changes: Parameters<typeof library.editAction>[2]) =>
    library.editAction('my-puppy', 'cake', changes);
  await refusedChange(edit({ name: 'IDLE' }), /已經有叫「idle」/);
  for (const name of ['', '..', 'a/b', 'a\\b', 'CON', 'what?', 'end.', 'x'.repeat(61), '\ud800']) {
    await refusedChange(edit({ name }), /名稱.*不能用/);
    await refusedChange(edit({ folder: name }), /分類.*不能用/);
  }
  await refusedChange(library.editAction('my-puppy', 'gone', { name: 'new' }), /找不到/);

  // A second video with the same name is ignored, but must not be overwritten.
  const hidden = path.join(library.animationFolder('my-puppy'), '點心', 'cake.webm');
  await mkdir(path.dirname(hidden));
  await writeFile(hidden, webm('hidden'));
  await refusedChange(edit({ folder: '點心' }), /同名的影片/);
  assert.deepEqual(await readFile(hidden), webm('hidden'));
  assert.deepEqual([...(await library.load('my-puppy'))!.videos.keys()].sort(), ['cake', 'idle']);
});

test('a new video keeps the use of its action', async () => {
  await importItems([
    config({ idle: ['idle'], categories: [{ weight: 2, actions: ['read'] }] }),
    video('idle'),
    video('書/read'),
  ]);
  const newVideo = path.join(directory, 'other.webm');
  await writeFile(newVideo, webm('new'));
  const character = await library.addAction('my-puppy', 'read', null, newVideo);
  assert.deepEqual(character.actions.random, [{ name: 'read', weight: 2 }]);
  assert.deepEqual(await readFile(character.videos.get('read')!), webm('new'));
  await refusedChange(library.addAction('my-puppy', 'gone', null, newVideo), /找不到/);
});

test('deletes actions, but not the last one', async () => {
  await importItems([config({ idle: ['idle'], drag: ['hang'] }), video('idle'), video('hang')]);
  const failure = new Error('No recycle bin');
  await assert.rejects(
    library.deleteAction('my-puppy', 'hang', () => Promise.reject(failure)),
    failure,
  );
  assert.equal((await library.load('my-puppy'))!.actions.drag, 'hang');

  const character = await library.deleteAction('my-puppy', 'hang', (file) => rm(file));
  assert.deepEqual([...character.videos.keys()], ['idle']);
  const folder = path.join(root, 'my-puppy');
  const text = await readFile(path.join(folder, 'my-puppy-config.json'), 'utf8');
  assert.deepEqual(JSON.parse(text).animations.drag, []);
  assert.deepEqual((await readdir(folder)).sort(), [
    'imported.json',
    'my-puppy-animation',
    'my-puppy-config.json',
  ]);
  await refusedChange(
    library.deleteAction('my-puppy', 'idle', () => assert.fail('It was discarded.')),
    /最後一個動作/,
  );
});

test('a weight survives a new name and an export, and goes with its action', async () => {
  await importItems([
    config({ idle: ['idle'], categories: [{ weight: 4, actions: ['read', 'hop'] }] }),
    ...['idle', 'read', 'hop'].map((action) => video(action)),
  ]);
  let character = await library.setWeight('my-puppy', 'read', 0);
  assert.deepEqual(character.actions.random, [
    { name: 'read', weight: 0 },
    { name: 'hop', weight: 2 },
  ]);
  character = await library.editAction('my-puppy', 'read', { name: 'book' });
  assert.deepEqual(character.actions.weights, [['book', 0]]);
  const zipPath = path.join(directory, 'backup.zip');
  await library.export(character, '{}', zipPath);
  assert.deepEqual((await library.import(zipPath)).character.actions.weights, [['book', 0]]);
  character = await library.deleteAction('my-puppy', 'book', (file) => rm(file));
  assert.deepEqual(character.actions.weights, []);
  await refusedChange(library.setWeight('my-puppy', 'gone', 2), /找不到|gone/);
});

test('a mode changes weights for itself alone', async () => {
  await importItems([
    config({ idle: ['idle', 'nap'], clicks: ['hop'] }),
    ...['idle', 'nap', 'hop'].map((action) => video(action)),
  ]);
  const weightsOf = ({ modes }: InstalledCharacter) => modes.map(({ actions }) => actions.weights);
  await library.setWeight('my-puppy', 'nap', 2);
  let character = await library.addMode('my-puppy', ' Work ', null);
  const work = character.modes[0]!.id;
  assert.equal(character.modes[0]!.name, 'Work');
  character = await library.setWeight('my-puppy', 'nap', 0, work);
  assert.deepEqual(character.actions.weights, [['nap', 2]]);

  // What the mode does not set follows the normal weights, also later.
  character = await library.setWeight('my-puppy', 'idle', 5);
  assert.deepEqual(weightsOf(character), [[['nap', 0], ['idle', 5]]]);
  assert.deepEqual(character.modes[0]!.own.weights, [['nap', 0]]);

  // A copy goes its own way.
  character = await library.addMode('my-puppy', 'Sleep', work);
  const sleep = character.modes[1]!.id;
  character = await library.setWeight('my-puppy', 'nap', 9, sleep);
  assert.deepEqual(weightsOf(character).map((weights) => new Map(weights).get('nap')), [0, 9]);

  // Modes follow new names, and survive an export.
  character = await library.editAction('my-puppy', 'nap', { name: 'doze' });
  character = await library.renameMode('my-puppy', sleep, 'Night');
  const zipPath = path.join(directory, 'modes.zip');
  await library.export(character, '{}', zipPath);
  character = (await library.import(zipPath)).character;
  assert.deepEqual(character.modes.map(({ id, name }) => [id, name]), [[work, 'Work'], [sleep, 'Night']]);
  assert.deepEqual(weightsOf(character).map((weights) => new Map(weights).get('doze')), [0, 9]);

  await refusedChange(library.addMode('my-puppy', 'NIGHT', null), /Night|NIGHT/);
  await refusedChange(library.addMode('my-puppy', '一般', null), /一般/);
  await refusedChange(library.renameMode('my-puppy', work, '  '), /名稱/);
  await refusedChange(library.setWeight('my-puppy', 'doze', 1, 'gone'), /模式/);
  // Only the letters change.
  await library.renameMode('my-puppy', work, 'WORK');

  character = await library.deleteAction('my-puppy', 'doze', (file) => rm(file));
  assert.deepEqual(character.modes[1]!.own.weights, []);
  character = await library.deleteMode('my-puppy', work);
  assert.deepEqual(character.modes.map(({ name }) => name), ['Night']);
  await refusedChange(library.deleteMode('my-puppy', work), /模式/);
});

test('a mode has its own uses and categories', async () => {
  await importItems([
    config({ idle: ['idle'], clicks: ['hop'], drag: ['hang'], end: [{ name: 'bye' }] }),
    ...['idle', 'hop', 'hang', 'bye'].map((action) => video(action)),
  ]);
  const before = await library.addMode('my-puppy', 'Work', null);
  const { id } = before.modes[0]!;
  const edit = (action: string, changes: Omit<ModeChanges, 'id'>, name = action) =>
    library.editAction('my-puppy', action, { name, mode: { id, ...changes } });
  const categoriesIn = ({ categories }: Pick<InstalledCharacter, 'categories'>) =>
    Object.fromEntries(
      categories.flatMap((category) =>
        category.actions.map((action) => [action, nameOfCategory(category)]),
      ),
    );

  let character = await edit('hop', { use: 'idle', category: 'Desk' });
  character = await edit('hang', { use: 'walk' });
  const { actions } = character.modes[0]!;
  assert.deepEqual(actions.rest, ['idle', 'hop']);
  assert.deepEqual([actions.click, actions.drag, actions.walk], [[], null, ['hang']]);
  const categories = categoriesIn(character.modes[0]!);
  assert.deepEqual([categories.hop, categories.hang], ['Desk', '走動']);

  // The normal mode and the videos are as before.
  assert.deepEqual(character.actions, before.actions);
  assert.deepEqual(character.categories, before.categories);
  assert.deepEqual(character.videos, before.videos);

  // Without an idle action of its own, the pet rests as in the normal mode.
  character = await edit('hop', { use: null, category: null }, 'jump');
  assert.deepEqual(character.modes[0]!.actions.click, ['jump']);
  assert.deepEqual(character.modes[0]!.own.categories, []);
  character = await edit('idle', { use: 'click' });
  assert.deepEqual(character.modes[0]!.actions.rest, ['idle']);

  // Arriving and leaving are the same in every mode.
  character = await edit('bye', { use: 'idle' });
  assert.deepEqual(character.modes[0]!.actions.end, character.actions.end);

  character = await edit('hang', { use: 'click' }, 'swing');
  assert.deepEqual(new Map(character.modes[0]!.own.uses).get('swing'), 'click');
  character = await library.deleteAction('my-puppy', 'swing', (file) => rm(file));
  assert.equal(new Map(character.modes[0]!.own.uses).has('swing'), false);
  await refusedChange(
    library.editAction('my-puppy', 'jump', { mode: { id: 'gone', use: 'idle' } }),
    /模式/,
  );
});
