import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseVideoPath, videoUrl } from '../src/shared/video-url.ts';

test('reads back every action name', () => {
  for (const action of ['idle', 'sleep_in', '走路', 'a b#1?%2F..']) {
    const { pathname } = new URL(videoUrl('my-puppy', action), 'app://desk-pet/index.html');
    assert.deepEqual(parseVideoPath(pathname), { characterId: 'my-puppy', action });
  }
});

test('rejects other paths', () => {
  for (const path of ['/index.html', '/characters/a.webm', '/characters/a/b/c.webm', '/characters/a/%E0.webm']) {
    assert.equal(parseVideoPath(path), null, path);
  }
});
