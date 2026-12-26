import assert from 'node:assert/strict';
import { test } from 'node:test';
import { placeSharply, placeVideo, readPlacement, UNCHANGED } from '../src/shared/placement.ts';

test('fits a video on the bottom edge and places it alike at every size', () => {
  const video = { width: 480, height: 480 };
  assert.deepEqual(placeVideo({ width: 320, height: 180 }, video, UNCHANGED), {
    x: 70,
    y: 0,
    width: 180,
    height: 180,
  });
  const placement = { ...UNCHANGED, x: 0.1, y: -0.1, scale: 0.5 };
  assert.deepEqual(placeVideo({ width: 320, height: 180 }, video, placement), {
    x: 133,
    y: 72,
    width: 90,
    height: 90,
  });
  assert.deepEqual(placeVideo({ width: 640, height: 360 }, video, placement), {
    x: 266,
    y: 144,
    width: 180,
    height: 180,
  });
});

test('only accepts usable placements', () => {
  for (const value of [null, 7, {}, { x: 0, y: 0 }, { x: '0', y: 0, scale: 1 }]) {
    assert.equal(readPlacement(value), null);
  }
  assert.deepEqual(readPlacement({ x: 5, y: -5, scale: 0, mirrored: 'yes' }), {
    x: 1,
    y: -1,
    scale: 0.5,
    mirrored: false,
  });
});

test('draws a video at its original size on whole pixels', () => {
  // Windows can only be about as large as the video on a scaled display.
  const window = { width: 1140, height: 642 };
  assert.deepEqual(placeSharply(window, { width: 640, height: 640 }, UNCHANGED), {
    x: 250,
    y: 2,
    width: 640,
    height: 640,
  });
  const half = { width: 320, height: 180 };
  const video = { width: 480, height: 480 };
  assert.deepEqual(placeSharply(half, video, UNCHANGED), placeVideo(half, video, UNCHANGED));
});
