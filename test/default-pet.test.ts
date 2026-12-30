import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadCharacter } from '../src/main/character-files.ts';

test('the default character has every kind of action the pet uses', async () => {
  const { name, actions, videos } = await loadCharacter('assets/default-pet', 'slime');
  assert.equal(name, '史萊姆');
  assert.deepEqual([...videos.keys()].sort(), ['drag', 'hop', 'idle', 'look', 'walk']);
  assert.deepEqual(actions, {
    rest: ['idle'],
    random: [
      { name: 'look', weight: 0.5 },
      { name: 'hop', weight: 0.5 },
    ],
    walk: ['walk'],
    drag: 'drag',
    click: [],
    start: [],
    end: [],
    other: [],
    weights: [],
  });
});

test('an unknown character is an error', async () => {
  await assert.rejects(loadCharacter('assets/default-pet', 'nobody'));
});
