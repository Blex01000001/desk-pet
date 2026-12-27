import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadCharacter } from '../src/main/character-files.ts';

test('the default character has every kind of action the pet uses', async () => {
  const { name, actions, videos } = await loadCharacter('assets/default-pet', 'slime');
  assert.equal(name, '史萊姆');
  assert.deepEqual([...videos.keys()].sort(), ['drag', 'hop', 'idle', 'look', 'walk']);
  assert.deepEqual(actions, {
    rest: ['idle'],
    random: [{ weight: 1, actions: ['look', 'hop'] }],
    walk: ['walk'],
    drag: 'drag',
    click: [],
    start: [],
    end: [],
    other: [],
  });
});

test('an unknown character is an error', async () => {
  await assert.rejects(loadCharacter('assets/default-pet', 'nobody'));
});
