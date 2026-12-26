import assert from 'node:assert/strict';
import { test } from 'node:test';
import { classifyActions, parseCharacterConfig } from '../src/main/character-config.ts';

const empty = { name: null, idle: [], groups: [], clicks: [], drag: [], moves: [] };

function classify(animations: unknown, videos: string[]) {
  return classifyActions(parseCharacterConfig(JSON.stringify({ animations })), videos);
}

test('sorts each video into the first matching kind', () => {
  const actions = classify(
    {
      idle: ['stand'],
      drag: ['missing', 'hang', 'hang2'],
      clicks: ['hop'],
      impacts: ['bonk'],
      turn: ['turn'],
      moves: { actions: [{ name: 'walk' }, { name: 'missing' }] },
      categories: [
        { weight: 3, actions: ['read', 'hop', 'read', 'missing'] },
        { weight: 2, actions: ['hang', 'hop'] },
        { weight: 0, actions: ['never'] },
      ],
      sleep: [{ start: ['sleep_in'] }],
    },
    ['stand', 'hang', 'hang2', 'hop', 'bonk', 'turn', 'walk', 'read', 'never', 'sleep_in'],
  );
  assert.deepEqual(actions, {
    rest: ['stand'],
    random: [{ weight: 3, actions: ['read'] }],
    walk: ['walk'],
    drag: 'hang',
    click: ['hop', 'bonk'],
    other: ['turn', 'sleep_in'],
  });
});

test('always finds something to rest with', () => {
  assert.deepEqual(classify({ categories: [{ actions: ['read'] }] }, ['a', 'read']).rest, ['read']);
  assert.deepEqual(classify({ idle: ['missing'] }, ['a', 'b']).rest, ['a']);
  assert.deepEqual(classify({ idle: ['a'], drag: ['a'] }, ['a']).rest, ['a']);
});

test('treats missing fields and wrong types as absent', () => {
  for (const text of [
    '{}',
    'null',
    '[]',
    '"text"',
    '{"pets":{},"animations":[]}',
    '{"pets":[null],"animations":{"idle":"a","drag":{},"clicks":[1],"moves":[],"categories":{}}}',
    '{"pets":[{"name":5}],"animations":{"moves":{"actions":[null,{"name":1}]}}}',
  ]) {
    assert.deepEqual(parseCharacterConfig(text), empty, text);
  }
  assert.throws(() => parseCharacterConfig('{'));
});

test('uses an even weight when the weight is unusable', () => {
  const { groups } = parseCharacterConfig(
    '{"animations":{"categories":[{"weight":"9"},{"weight":-1},{},null,{"weight":0}]}}',
  );
  assert.deepEqual(groups.map((group) => group.weight), [1, 1, 1, 1, 0]);
});

test('accepts a byte order mark and shortens long names', () => {
  const read = (name: string) =>
    parseCharacterConfig(`\uFEFF${JSON.stringify({ pets: [{ name }] })}`).name;
  assert.equal(read('  小白 '), '小白');
  assert.equal(read('   '), null);
  assert.equal(read('a\n\u202Eb'), 'ab');
  assert.equal(read('🐟'.repeat(50)), '🐟'.repeat(40));
});
