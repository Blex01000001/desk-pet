import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bottomRight, keepOnDisplays, relativePoint, resizeFromFeet, roomToWalk } from '../src/main/geometry.ts';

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
