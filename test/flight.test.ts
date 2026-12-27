import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contactTime, heightShare } from '../src/shared/flight.ts';

test('uses the contact time that was set, within the video', () => {
  assert.equal(contactTime('start', 2.5, 4), 2.5);
  assert.equal(contactTime('start', 5, 4), 4);
  assert.equal(contactTime('start', 2.5, Infinity), 2.5);
  // A take-off needs some time for the way up.
  assert.equal(contactTime('end', 5, 4), 3.5);
});

test('assumes a contact time when nobody has set it', () => {
  assert.equal(contactTime('start', null, 4), 3);
  assert.equal(contactTime('start', null, NaN), 3);
  assert.equal(contactTime('end', null, 4), 1);
  assert.equal(contactTime('end', null, Infinity), 1);
});

test('comes down until the feet touch the ground', () => {
  const heights = [0, 1, 2, 3].map((time) => heightShare('start', { name: 'a', contact: 2 }, time, 4));
  assert.deepEqual(heights, [1, 0.25, 0, 0]);
});

test('goes up from when the feet leave the ground, and is away before the video ends', () => {
  const at = (time: number, contact = 1, duration = 4.1) =>
    Number(heightShare('end', { name: 'a', contact }, time, duration).toFixed(6));
  assert.deepEqual([at(0.5), at(1), at(2.5), at(4), at(4.1)], [0, 0, 0.25, 1, 1]);
  assert.equal(at(4, 9), 1);
  assert.equal(at(4, 1, Infinity), 1);
});
