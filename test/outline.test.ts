import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  combine,
  findOutline,
  isCutOff,
  matchOutline,
  mirrorOutline,
  type Outline,
} from '../src/renderer/align/outline.ts';
import { UNCHANGED, type Placement } from '../src/shared/placement.ts';

const WIDTH = 640;
const HEIGHT = 360;
type Shape = (x: number, y: number) => boolean;

// Coordinates start at the middle of the feet, and up is positive.
const standing: Shape = (x, y) =>
  Math.hypot(x, y - 190) < 50 ||
  (Math.abs(x) < 35 && y >= 60 && y < 160) ||
  (x > 0 && x < 90 && y > 110 && y < 130) ||
  (Math.abs(Math.abs(x) - 20) < 10 && y >= 0 && y < 70);
const lying: Shape = (x, y) => Math.hypot(x / 140, (y - 40) / 40) < 1;

function picture(shape: Shape, feetX: number, feetY: number, scale: number, extra?: Shape) {
  const rgba = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
  for (let row = 0; row < HEIGHT; row++) {
    for (let column = 0; column < WIDTH; column++) {
      const isBody = shape((column + 0.5 - feetX) / scale, (feetY - row - 0.5) / scale);
      if (isBody || extra?.(column, row)) rgba[(row * WIDTH + column) * 4 + 3] = 255;
    }
  }
  return rgba;
}

function outline(...values: Parameters<typeof picture>): Outline {
  return findOutline(picture(...values), WIDTH, HEIGHT)!;
}

function assertClose(actual: Placement, expected: Placement): void {
  for (const key of ['x', 'y', 'scale'] as const) {
    const difference = Math.abs(actual[key] - expected[key]);
    assert.ok(difference < 0.015, `${key} is ${actual[key]} instead of ${expected[key]}`);
  }
}

const reference = outline(standing, 320, 350, 1);

test('lines up the same pose at another size and place', () => {
  const { placement, isSure } = matchOutline(reference, outline(standing, 380, 330, 0.8), false);
  // 1.25 around (320, 360) brings the feet to (395, 322.5).
  assertClose(placement, { ...UNCHANGED, x: -75 / 360, y: 27.5 / 360, scale: 1.25 });
  assert.equal(isSure, true);
});

test('leaves an action alone that already fits', () => {
  const { placement, isSure } = matchOutline(reference, reference, false);
  assert.deepEqual(placement, UNCHANGED);
  assert.equal(isSure, true);
});

test('ignores small parts away from the character', () => {
  const speck: Shape = (x, y) => x > 600 && x < 620 && y < 20;
  const { placement } = matchOutline(reference, outline(standing, 320, 350, 1, speck), false);
  assertClose(placement, UNCHANGED);
});

test('does not enlarge another pose to full height, and asks for a look', () => {
  const { placement, isSure } = matchOutline(reference, outline(lying, 320, 340, 1), false);
  assert.equal(placement.scale, 1);
  assertClose(placement, { ...placement, y: 10 / 360 });
  assert.equal(isSure, false);
});

test('uses the full height of a walk that looks different', () => {
  const sideways: Shape = (x, y) => Math.abs(x) < 25 && y >= 0 && y < 240;
  const { placement } = matchOutline(reference, outline(sideways, 320, 350, 0.75), true);
  assert.ok(Math.abs(placement.scale - 4 / 3) < 0.02);
});

test('asks for a look at an action that starts high above the ground', () => {
  assert.equal(matchOutline(reference, outline(standing, 320, 280, 1), false).isSure, false);
});

test('mirrors an outline', () => {
  const mirrored = mirrorOutline(outline(standing, 200, 350, 1));
  const expected = outline((x, y) => standing(-x, y), 440, 350, 1);
  for (const key of ['left', 'right', 'top', 'bottom', 'area'] as const) {
    assert.equal(mirrored[key], expected[key], key);
  }
  assert.deepEqual(mirrored.pixels, expected.pixels);
});

test('finds nothing in an empty or faint picture', () => {
  const faint = picture(standing, 320, 350, 1).map((value) => value / 4);
  assert.equal(findOutline(faint, WIDTH, HEIGHT), null);
  assert.equal(findOutline(new Uint8ClampedArray(WIDTH * HEIGHT * 4), WIDTH, HEIGHT), null);
});

test('follows a reference that has been moved itself', () => {
  assert.deepEqual(
    combine(
      { x: 0.1, y: -0.2, scale: 0.5, mirrored: true },
      { x: 0.2, y: 0.2, scale: 1.5, mirrored: false },
    ),
    { x: 0.2, y: -0.1, scale: 0.75, mirrored: false },
  );
});

test('notices when a part leaves the window', () => {
  assert.equal(isCutOff(reference, UNCHANGED), false);
  assert.equal(isCutOff(reference, { ...UNCHANGED, scale: 1.6 }), true);
  assert.equal(isCutOff(reference, { ...UNCHANGED, x: 1 }), true);
  assert.equal(isCutOff(reference, { ...UNCHANGED, y: 0.1 }), true);
});
