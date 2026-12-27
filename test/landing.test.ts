import assert from 'node:assert/strict';
import { test } from 'node:test';
import { landingTime } from '../src/shared/landing.ts';

test('lands when it was set to, but within the video', () => {
  assert.equal(landingTime(2.5, 4), 2.5);
  assert.equal(landingTime(5, 4), 4);
  assert.equal(landingTime(2.5, Infinity), 2.5);
});

test('assumes a landing time when nobody has set it', () => {
  assert.equal(landingTime(null, 4), 3);
  assert.equal(landingTime(null, NaN), 3);
  assert.equal(landingTime(null, Infinity), 3);
});
