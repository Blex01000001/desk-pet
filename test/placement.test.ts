import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  changeUsual,
  placeCropped,
  placeSharply,
  placeVideo,
  readPlacement,
  turn,
  UNCHANGED,
} from '../src/shared/placement.ts';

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

test('shows a whole video as large as the part that the tool keeps', () => {
  const window = { width: 1280, height: 720 };
  const crops = [
    { source: { width: 1000, height: 1000 }, x: 20, y: 40, width: 900, height: 920 },
    // Wider than the window, and not in the middle.
    { source: { width: 1600, height: 1200 }, x: 0, y: 300, width: 1500, height: 800 },
  ];
  for (const crop of crops) {
    const expected = placeVideo(window, crop, UNCHANGED);
    const scale = expected.width / crop.width;
    const placement = placeCropped(crop)!;
    const near = (one: number, other: number): void =>
      assert.ok(Math.abs(one - other) < 1e-6, `${one} is not ${other}.`);

    const whole = placeVideo(window, crop.source, placement);
    near(whole.width / crop.source.width, scale);
    near(whole.x + crop.x * scale, expected.x);
    near(whole.y + crop.y * scale, expected.y);

    // Turned around, the part begins at the other side.
    const right = crop.source.width - crop.x - crop.width;
    near(placeVideo(window, crop.source, turn(placement)).x + right * scale, expected.x);
  }
  const small = { source: { width: 1000, height: 1000 }, x: 400, y: 400, width: 300, height: 300 };
  assert.equal(placeCropped(small), null);
});

test('keeps a change when the usual placement becomes another one', () => {
  const usual = { x: 0.1, y: 0.05, scale: 1.25, mirrored: false };
  assert.deepEqual(changeUsual(usual, usual, UNCHANGED), UNCHANGED);
  assert.deepEqual(changeUsual(turn(usual), usual, UNCHANGED), { ...UNCHANGED, mirrored: true });
  const larger = { x: 0, y: 0, scale: 1.5, mirrored: false };
  assert.deepEqual(changeUsual(larger, UNCHANGED, UNCHANGED), larger);
  assert.equal(changeUsual({ ...larger, scale: 0.8 }, UNCHANGED, usual).scale, 1);
});
