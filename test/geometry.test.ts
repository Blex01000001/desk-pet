import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  topAbove,
  bottomRight,
  flightArea,
  keepOnDisplays,
  placeBeside,
  relativePoint,
  resizeFromFeet,
  roomToWalk,
} from '../src/main/geometry.ts';

test('places the window inside the corner of a display with an offset', () => {
  const area = { x: -1920, y: 40, width: 1920, height: 1040 };
  assert.deepEqual(bottomRight(area, { width: 320, height: 180 }), {
    x: -320,
    y: 900,
    width: 320,
    height: 180,
  });
});

test('converts screen points to window points and rejects points outside', () => {
  const rect = { x: -100, y: 50, width: 20, height: 10 };
  assert.deepEqual(relativePoint(rect, { x: -100, y: 50 }), { x: 0, y: 0 });
  assert.deepEqual(relativePoint(rect, { x: -81, y: 59 }), { x: 19, y: 9 });
  assert.equal(relativePoint(rect, { x: -80, y: 55 }), null);
  assert.equal(relativePoint(rect, { x: -90, y: 60 }), null);
  assert.equal(relativePoint(rect, { x: -101, y: 55 }), null);
});

const main = { x: 0, y: 0, width: 1920, height: 1080 };
const left = { x: -1280, y: 0, width: 1280, height: 720 };
const pet = { width: 320, height: 180 };

test('leaves a window alone while its center is on a display', () => {
  for (const position of [
    { x: 100, y: 100 },
    { x: -160, y: 500 },
    { x: -1400, y: -90 },
  ]) {
    const rect = { ...position, ...pet };
    assert.deepEqual(keepOnDisplays(rect, [main, left]), rect);
  }
});

test('brings a window back to the nearest display', () => {
  assert.deepEqual(keepOnDisplays({ x: -1000, y: 300, ...pet }, [main]), {
    x: -160,
    y: 300,
    ...pet,
  });
  assert.deepEqual(keepOnDisplays({ x: 5000, y: 5000, ...pet }, [left, main]), {
    x: 1760,
    y: 990,
    ...pet,
  });
});

test('measures the room to walk on a display', () => {
  assert.deepEqual(roomToWalk({ x: -1180, y: 0, ...pet }, left), { left: 100, right: 860 });
  assert.deepEqual(roomToWalk({ x: 1700, y: 0, ...pet }, main), { left: 1700, right: 0 });
});

test('resizes around the feet', () => {
  assert.deepEqual(resizeFromFeet({ x: 100, y: 100, ...pet }, { width: 480, height: 270 }), {
    x: 20,
    y: 10,
    width: 480,
    height: 270,
  });
});

test('places another window at the nearest free spot of the same display', () => {
  const corner = { x: 1600, y: 900, ...pet };
  assert.deepEqual(placeBeside(corner, [corner], main), { ...corner, x: 1280 });
  const next = { ...corner, x: 1280 };
  assert.deepEqual(placeBeside(corner, [corner, next], main), { ...corner, x: 960 });
  const middle = { x: 700, y: 900, ...pet };
  assert.deepEqual(placeBeside(middle, [middle], main), { ...middle, x: 1020 });
});

test('leaves every window partly visible on a crowded display', () => {
  const large = { y: 810, width: 480, height: 270 };
  const small = { x: 1160, y: 945, width: 240, height: 135 };
  const taken = [{ x: 1520, y: 810, width: 400, height: 270 }, small];
  for (const x of [680, 200]) taken.push({ x, ...large });
  const spot = placeBeside({ x: 1440, ...large }, taken, main);
  assert.ok(spot.x >= 0 && spot.x + spot.width <= 1920);
  const hidden = taken.filter(({ x, width }) => spot.x <= x && spot.x + spot.width >= x + width);
  assert.deepEqual(hidden, []);
});

test('finds the top of the displays above a window', () => {
  const window = { x: 100, y: 800, width: 300, height: 200 };
  const main = { x: 0, y: 0, width: 1920, height: 1080 };
  const beside = { x: 1920, y: -500, width: 1920, height: 1080 };
  const above = { x: 0, y: -1080, width: 1920, height: 1080 };
  const below = { x: 0, y: 1080, width: 1920, height: 1080 };
  assert.equal(topAbove(window, [main, beside, below]), 0);
  assert.equal(topAbove(window, [main, above]), -1080);
  assert.equal(topAbove({ ...window, y: -50 }, []), -50);
});

test('a flight reaches from the pet to the edge of its display', () => {
  const rect = { x: 1000, y: 700, width: 300, height: 300 };
  const main = { x: 0, y: 0, width: 1920, height: 1080 };
  const displays = [
    main,
    { x: -1920, y: 0, width: 1920, height: 1080 },
    { x: 1920, y: 0, width: 1920, height: 1080 },
    { x: 0, y: -1080, width: 1920, height: 1080 },
  ];
  const area = (direction: Parameters<typeof flightArea>[1]) =>
    Object.values(flightArea(rect, direction, main, displays));
  assert.deepEqual(area('top'), [1000, -1080, 300, 2080]);
  assert.deepEqual(area('bottom'), [1000, 700, 300, 380]);
  assert.deepEqual(area('left'), [0, 700, 1300, 300]);
  assert.deepEqual(area('right'), [1000, 700, 920, 300]);
  assert.deepEqual(area('top-left'), [0, 0, 1300, 1000]);
  assert.deepEqual(area('top-right'), [1000, 0, 920, 1000]);
  // Never smaller than a pet that hangs over the edge.
  const over = { ...rect, x: -100, y: 900 };
  assert.deepEqual(flightArea(over, 'left', main, displays), over);
});
