import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bottomRight, relativePoint } from '../src/main/geometry.ts';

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
