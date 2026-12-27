// Stands in for the background-removal tool, which is not part of this repository.
// Instead of removing a background, it answers with a video that is ready.
import { copyFile, readFile, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { parseArgs } from 'node:util';

const text = { type: 'string' };
const flag = { type: 'boolean' };
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    events: flag,
    character: text,
    'new-character': text,
    measure: text,
    replace: flag,
    output: text,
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

send({ event: 'progress', stage: 'convert', frame: 5, total: 10 });
if (positionals[0].endsWith('slow.mp4')) await delay(60_000);
await copyFile('result.webm', values.output);
if (added !== undefined) await writeFile('known.json', JSON.stringify([...known, added]));
const list = positionals[0].endsWith('.json')
  ? JSON.parse(await readFile(positionals[0], 'utf8'))
  : null;
await writeFile('last.json', JSON.stringify({ ...values, list }));
send({ event: 'done', output: values.output, frames: 10 });
if (positionals[0].endsWith('warn.mp4')) send({ event: 'warning', text: '超出右邊。' });
send({ event: 'finished' });
