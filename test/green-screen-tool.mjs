// Stands in for the background-removal tool, which is not part of this repository.
// Instead of removing a background, it answers with a video that is ready.
import { copyFile, readFile, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { parseArgs } from 'node:util';

const text = { type: 'string' };
const flag = { type: 'boolean' };
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    events: flag,
    adjust: flag,
    character: text,
    'new-character': text,
    measure: text,
    replace: flag,
    output: text,
    language: text,
  },
});

const send = (event) => console.log(JSON.stringify(event));
const stop = (event) => {
  send(event);
  process.exit(1);
};

// The working folder is the one of the tool.
const known = JSON.parse(await readFile('known.json', 'utf8'));
const added = values['new-character'];
if (added === undefined && !known.includes(values.character)) {
  stop({ event: 'unknown-character', known });
}
if (known.includes(added) && !values.replace) stop({ event: 'known-character' });
if (positionals[0].endsWith('grey.mp4')) stop({ event: 'problem', text: '背景不是綠色。' });
if (positionals[0].endsWith('crash.mp4')) throw new Error('Something is broken.');

// Every preview is the same picture.
const previews = [];
const follows = [];
let settings = null;
let frames = null;
let patches = null;
send({ event: 'adjust', total: 10, crop: [0.25, 0, 0.5, 1], background: [0, 250, 10], spots: true, brush: true });
for await (const line of createInterface({ input: process.stdin })) {
  const request = JSON.parse(line);
  settings = request.convert ?? null;
  frames = request.frames;
  patches = request.patches;
  if (settings !== null) break;
  if (request.follow !== undefined) {
    follows.push(request);
    // Every spot moves to the right, and what is in the upper left corner is too large.
    const { follow, x, y } = request;
    const large = x < 0.3 && y < 0.1;
    const frames = request.single ? [follow] : [follow - 1, follow, follow + 1];
    const points = large ? [] : frames.map((frame) => [frame, x + (frame - follow) * 0.01, y]);
    send({ event: 'followed', points, target: request.target ?? [250, 251, 252], large });
    continue;
  }
  if (request.preview === 9) throw new Error('Something is broken.');
  previews.push({
    frame: request.preview,
    settings: request.settings,
    patches: request.patches,
    original: request.original,
  });
  await copyFile('preview.png', request.output);
  send({ event: 'preview', frame: request.preview });
}
if (settings === null) process.exit(1);

send({ event: 'progress', stage: 'convert', frame: 5, total: 10 });
if (positionals[0].endsWith('slow.mp4')) await delay(60_000);
await copyFile('result.webm', values.output);
if (added !== undefined) await writeFile('known.json', JSON.stringify([...known, added]));
const list = positionals[0].endsWith('.json')
  ? JSON.parse(await readFile(positionals[0], 'utf8'))
  : null;
await writeFile(
  'last.json',
  JSON.stringify({ ...values, list, previews, follows, settings, frames, patches }),
);
send({ event: 'done', output: values.output, frames: 10 });
if (positionals[0].endsWith('warn.mp4')) send({ event: 'warning', text: '超出右邊。' });
send({ event: 'finished' });
process.exit();
