import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { readVideoLength, readVideoSize } from '../src/main/video-size.ts';

const directory = mkdtempSync(path.join(tmpdir(), 'desk-pet-video-size-'));
const file = path.join(directory, 'video.webm');
after(() => rmSync(directory, { recursive: true }));

const UNKNOWN = [0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff];
const element = (id: number[], content: number[], length?: number[]): number[] => [
  ...id,
  ...(length ?? [0x40 | (content.length >> 8), content.length & 0xff]),
  ...content,
];
const header = element([0x1a, 0x45, 0xdf, 0xa3], [1, 2, 3]);
const audio = element([0xae], element([0xd7], [1]));
const video = element(
  [0xae],
  element([0xe0], [...element([0xb0], [0x04, 0x38]), ...element([0xba], [0x07, 0x80])]),
);
const tracks = element([0x16, 0x54, 0xae, 0x6b], [...audio, ...video]);
const padding = element([0xec], Array(5000).fill(0));
const cluster = element([0x1f, 0x43, 0xb6, 0x75], [1], UNKNOWN);
const segment = (content: number[], length?: number[]): number[] =>
  element([0x18, 0x53, 0x80, 0x67], content, length);

async function read(bytes: number[]): ReturnType<typeof readVideoSize> {
  writeFileSync(file, Buffer.from(bytes));
  return readVideoSize(file);
}

test('reads the size of a real video', async () => {
  const idle = 'assets/default-pet/slime-animation/idle.webm';
  assert.deepEqual(await readVideoSize(idle), { width: 640, height: 360 });
});

test('finds the video behind other content, also when the length is not given', async () => {
  const content = [...padding, ...tracks, ...cluster];
  const expected = { width: 1080, height: 1920 };
  assert.deepEqual(await read([...header, ...segment(content)]), expected);
  assert.deepEqual(await read([...header, ...segment(content, UNKNOWN)]), expected);
});

test('returns null for damaged files', async () => {
  for (const bytes of [
    [],
    [0, 0, 0, 0],
    header,
    [...header, ...segment([...cluster, ...tracks])],
    [...header, ...segment(element([0x16, 0x54, 0xae, 0x6b], audio))],
    [...header, ...segment(tracks)].slice(0, -4),
  ]) {
    assert.equal(await read(bytes), null);
  }
});

test('reads the length', async () => {
  const idle = 'assets/default-pet/slime-animation/idle.webm';
  const seconds = await readVideoLength(idle);
  assert.ok(seconds !== null && seconds > 1 && seconds < 10, String(seconds));

  const float = Buffer.alloc(4);
  float.writeFloatBE(3000);
  const info = (...content: number[][]): number[] =>
    element([0x15, 0x49, 0xa9, 0x66], content.flat());
  const duration = element([0x44, 0x89], [...float]);
  const lengthOf = (content: number[]): Promise<number | null> => {
    writeFileSync(file, Buffer.from([...header, ...segment([...content, ...tracks, ...cluster])]));
    return readVideoLength(file);
  };
  assert.equal(await lengthOf(info(duration)), 3);
  // Half a millisecond per tick.
  assert.equal(await lengthOf(info(element([0x2a, 0xd7, 0xb1], [0x07, 0xa1, 0x20]), duration)), 1.5);
  assert.equal(await lengthOf(info()), null);
  assert.equal(await lengthOf([]), null);
});

test('returns null when the file is missing', async () => {
  assert.equal(await readVideoSize(path.join(directory, 'missing.webm')), null);
});
