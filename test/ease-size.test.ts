import assert from 'node:assert/strict';
import { test } from 'node:test';
import { easeSize } from '../src/shared/ease-size.ts';

const small = { width: 160, height: 90 };
const large = { width: 480, height: 270 };

for (const [name, from, to] of [['grows', small, large], ['shrinks', large, small]] as const) {
  test(`a pet that ${name} never turns back and arrives exactly`, () => {
    const direction = Math.sign(to.width - from.width);
    let size: { width: number; height: number } = from;
    let frames = 0;
    while (size.width !== to.width) {
      const next = easeSize(size, to, 16);
      assert.ok((next.width - size.width) * direction > 0);
      assert.ok(Number.isInteger((next.width - to.width) / 2));
      size = next;
      frames++;
      assert.ok(frames < 60);
    }
    assert.deepEqual(size, to);
    assert.ok(frames > 5);
  });
}

test('it keeps its shape on the way', () => {
  const { width, height } = easeSize(small, large, 40);
  assert.ok(Math.abs(width / height - 16 / 9) < 1e-9);
});

test('a frame without any time in between does not end the way', () => {
  assert.deepEqual(easeSize(small, large, 0), small);
});
