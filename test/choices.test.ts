import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pick, pickWalk, pickWeighted } from '../src/renderer/choices.ts';

const always = (value: number) => () => value;
const almostOne = 1 - Number.EPSILON;

test('picks groups in proportion to their weight', () => {
  const groups = [
    { weight: 1, actions: ['a'] },
    { weight: 3, actions: ['b'] },
  ];
  assert.equal(pickWeighted(groups, always(0)), 'a');
  assert.equal(pickWeighted(groups, always(0.24)), 'a');
  assert.equal(pickWeighted(groups, always(0.25)), 'b');
  assert.equal(pickWeighted(groups, always(almostOne)), 'b');
  assert.equal(pickWeighted([], always(0)), undefined);
});

test('picks nothing from an empty list', () => {
  assert.equal(pick([], always(0)), undefined);
});

test('walks only where there is room', () => {
  assert.equal(pickWalk({ left: 0, right: 79 }, always(0)), null);
  for (const value of [0, 0.5, almostOne]) {
    const right = pickWalk({ left: 10, right: 100 }, always(value))!;
    assert.ok(right >= 80 && right <= 100, String(right));
    const left = pickWalk({ left: 100, right: 10 }, always(value))!;
    assert.ok(left <= -80 && left >= -100, String(left));
  }
});
