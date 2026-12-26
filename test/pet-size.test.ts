import assert from 'node:assert/strict';
import { test } from 'node:test';
import { limitSize, maxSize, originalSize, windowSize } from '../src/shared/pet-size.ts';

test('a pet at its largest shows the video pixel by pixel', () => {
  for (const [video, scale, expected] of [
    [{ width: 640, height: 360 }, 1, { width: 640, height: 360 }],
    [{ width: 640, height: 640 }, 1, { width: 1138, height: 640 }],
    [{ width: 1920, height: 360 }, 1, { width: 1920, height: 1080 }],
    // Lining the video up made it half as large.
    [{ width: 640, height: 360 }, 0.5, { width: 1280, height: 720 }],
  ] as const) {
    assert.deepEqual(windowSize(maxSize(originalSize(video, scale), 1)), expected);
  }
});

test('the largest size depends on the scale of the display', () => {
  assert.equal(maxSize(200, 1.25), 160);
  assert.equal(maxSize(60, 2), 50);
  assert.equal(maxSize(null, 1.5), 300);
});

test('sizes come in steps that end at the largest one', () => {
  assert.deepEqual(
    [1, 102, 354, 355, 356, 9999].map((size) => limitSize(size, 355.5)),
    [50, 100, 355, 355, 355.5, 355.5],
  );
});
