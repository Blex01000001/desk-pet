import assert from 'node:assert/strict';
import { test } from 'node:test';
import { classifyActions, parseCharacterConfig, setActionUse } from '../src/main/character-config.ts';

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

test('lists an action for one use only and keeps everything else', () => {
  const text = `\uFEFF${JSON.stringify({
    pets: [{ name: '小白' }],
    whisperPrompt: 'kept',
    animations: {
      idle: ['stand', 'new'],
      drag: ['hang', 'new'],
      clicks: ['new'],
      impacts: ['new', 'bonk'],
      moves: { speed: 2, actions: [{ name: 'new' }, { name: 'walk', step: 1 }] },
      categories: [{ id: 'daily', weight: 3, actions: ['read', 'new'] }],
      sleep: [{ start: ['sleep_in'] }],
    },
  })}`;
  const videos = ['stand', 'hang', 'bonk', 'walk', 'read', 'new'];
  const actionsFor = (use: Parameters<typeof setActionUse>[2]) =>
    classifyActions(parseCharacterConfig(setActionUse(text, 'new', use)), videos);

  const others = {
    rest: ['stand'],
    random: [{ weight: 3, actions: ['read'] }],
    walk: ['walk'],
    drag: 'hang',
    click: ['bonk'],
    other: [],
  };
  assert.deepEqual(actionsFor('idle'), { ...others, rest: ['stand', 'new'] });
  assert.deepEqual(actionsFor('click'), { ...others, click: ['bonk', 'new'] });
  assert.deepEqual(actionsFor('walk'), { ...others, walk: ['walk', 'new'] });
  // The earlier drag action stays listed, but only the first one is played.
  assert.deepEqual(actionsFor('drag'), { ...others, drag: 'new' });

  const changed = JSON.parse(setActionUse(text, 'new', 'walk'));
  assert.equal(changed.whisperPrompt, 'kept');
  assert.deepEqual(changed.pets, [{ name: '小白' }]);
  assert.deepEqual(changed.animations.sleep, [{ start: ['sleep_in'] }]);
  assert.deepEqual(changed.animations.moves, {
    speed: 2,
    actions: [{ name: 'walk', step: 1 }, { name: 'new' }],
  });
});

test('keeps the place of an idle action that is replaced', () => {
  const text = JSON.stringify({ animations: { idle: ['stand', 'sit'] } });
  const idleAfter = (action: string, use: Parameters<typeof setActionUse>[2]) =>
    JSON.parse(setActionUse(text, action, use)).animations.idle;

  assert.deepEqual(idleAfter('stand', 'idle'), ['stand', 'sit']);
  assert.deepEqual(idleAfter('new', 'idle'), ['stand', 'sit', 'new']);
  assert.deepEqual(idleAfter('stand', 'click'), ['sit']);
});

test('adds an action to a config with missing or wrong fields', () => {
  for (const text of ['{}', '[]', 'null', '{"animations":{"idle":"a","moves":[],"categories":{}}}']) {
    const { rest } = classifyActions(parseCharacterConfig(setActionUse(text, 'b', 'idle')), ['a', 'b']);
    assert.deepEqual(rest, ['b'], text);
  }
});
