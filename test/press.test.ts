import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { Press } from '../src/renderer/press.ts';

function createPress(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const onGrab = t.mock.fn();
  const press = new Press({ x: 100, y: 100 }, onGrab);
  return { press, grabs: () => onGrab.mock.callCount() };
}

test('a short press is a click, even when the hand shakes', (t) => {
  const { press, grabs } = createPress(t);
  assert.equal(press.move({ x: 102, y: 98 }), false);
  t.mock.timers.tick(200);
  assert.equal(press.end(), true);
  t.mock.timers.tick(1000);
  assert.equal(grabs(), 0);
});

test('a press that moves is a drag, also back where it began', (t) => {
  const { press, grabs } = createPress(t);
  assert.equal(press.move({ x: 105, y: 100 }), true);
  assert.equal(press.move({ x: 100, y: 100 }), true);
  assert.equal(press.end(), false);
  t.mock.timers.tick(1000);
  assert.equal(grabs(), 1);
});

test('a long press grabs the pet, which follows once the cursor moves', (t) => {
  const { press, grabs } = createPress(t);
  t.mock.timers.tick(300);
  assert.equal(grabs(), 1);
  assert.equal(press.move({ x: 101, y: 100 }), false);
  assert.equal(press.move({ x: 110, y: 100 }), true);
  assert.equal(press.end(), false);
  assert.equal(grabs(), 1);
});
