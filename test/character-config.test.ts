import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  classifyActions,
  parseCharacterConfig,
  removeAction,
  renameAction,
  renameMode,
  setActionUse,
  setFlight,
} from '../src/main/character-config.ts';

const empty = { name: null, idle: [], groups: [], clicks: [], drag: [], moves: [], weights: [], starts: [], ends: [], modes: [] };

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
    random: [{ name: 'read', weight: 3 }, { name: 'never', weight: 0 }],
    walk: ['walk'],
    drag: 'hang',
    click: ['hop', 'bonk'],
    start: [],
    end: [],
    other: ['turn', 'sleep_in'],
    weights: [],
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
    random: [{ name: 'read', weight: 3 }],
    walk: ['walk'],
    drag: 'hang',
    click: ['bonk'],
    start: [],
    end: [],
    other: [],
    weights: [],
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

test('knows start actions and when they land', () => {
  const text = JSON.stringify({
    animations: {
      idle: ['stand', 'fly'],
      clicks: ['hop'],
      start: [{ name: 'fly', landing: 3 }, { name: 'hop' }, { name: 'missing' }, 'fall', null],
    },
  });
  const read = (changed: string) =>
    classifyActions(parseCharacterConfig(changed), ['fly', 'stand', 'hop', 'fall']);

  assert.deepEqual(read(text).start, [{ name: 'fly', contact: 3, inPlace: false, direction: 'top' }]);
  assert.deepEqual(read(text).rest, ['stand']);
  // Adding it again, as with another video, keeps the landing time.
  assert.deepEqual(read(setActionUse(text, 'fly', 'start')).start, [{ name: 'fly', contact: 3, inPlace: false, direction: 'top' }]);
  const added = setActionUse('{}', 'fall', 'start');
  assert.deepEqual(read(added).start, [{ name: 'fall', contact: null, inPlace: false, direction: 'top' }]);
  assert.deepEqual(read(added).rest, ['fly']);
  assert.deepEqual(read(setFlight(added, 'fall', { contact: 1.5 })).start, [{ name: 'fall', contact: 1.5, inPlace: false, direction: 'top' }]);
  assert.deepEqual(read(setActionUse(text, 'fly', 'idle')).start, []);
  assert.deepEqual(read(renameAction(text, 'fly', 'fall')).start, [{ name: 'fall', contact: 3, inPlace: false, direction: 'top' }]);
  assert.deepEqual(read(removeAction(text, 'fly')).start, []);
  for (const landing of [0, -1, '3', null]) {
    const config = JSON.stringify({ animations: { start: [{ name: 'fly', landing }] } });
    assert.deepEqual(read(config).start, [{ name: 'fly', contact: null, inPlace: false, direction: 'top' }]);
  }
});

test('knows end actions and moves an action between the ends of a visit', () => {
  const read = (text: string) => classifyActions(parseCharacterConfig(text), ['fly', 'stand']);
  const start = JSON.stringify({ animations: { start: [{ name: 'fly', landing: 3 }] } });
  const end = setActionUse(start, 'fly', 'end');
  assert.deepEqual(read(end).start, []);
  assert.deepEqual(read(end).end, [{ name: 'fly', contact: null, inPlace: false, direction: 'top' }]);
  assert.deepEqual(read(end).rest, ['stand']);
  const timed = setFlight(end, 'fly', { contact: 1 });
  assert.deepEqual(JSON.parse(timed).animations.end, [{ name: 'fly', takeoff: 1 }]);
  assert.deepEqual(read(setActionUse(timed, 'fly', 'end')).end, [{ name: 'fly', contact: 1, inPlace: false, direction: 'top' }]);
  assert.deepEqual(read(removeAction(timed, 'fly')).end, []);
});

test('knows actions that play at the place of the pet', () => {
  const read = (text: string) => classifyActions(parseCharacterConfig(text), ['wave', 'stand']);
  const added = setFlight(setActionUse('{}', 'wave', 'end'), 'wave', { contact: 1 });
  const inPlace = setFlight(added, 'wave', { inPlace: true, direction: 'left' });
  assert.deepEqual(read(inPlace).end, [{ name: 'wave', contact: 1, inPlace: true, direction: 'left' }]);
  // Another video for it changes nothing.
  assert.deepEqual(read(setActionUse(inPlace, 'wave', 'end')).end, read(inPlace).end);
  assert.equal(setFlight(inPlace, 'wave', { inPlace: false, direction: 'top' }), added);
  const wrong = JSON.stringify({ animations: { start: [{ name: 'wave', inPlace: 'yes', direction: 'up' }] } });
  assert.deepEqual(read(wrong).start, [{ name: 'wave', contact: null, inPlace: false, direction: 'top' }]);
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

test('the weight of an action counts before its share of the group', () => {
  const animations = {
    idle: ['stand'],
    categories: [
      { weight: 6, actions: ['a', 'b', 'missing'] },
      { weight: 0, actions: ['c', 'd'] },
      { weight: 1, actions: ['b'] },
    ],
    weights: { a: 1.239, d: 5, stand: 3, missing: 2, b: 'no', c: -1 },
  };
  const { random, weights } = classify(animations, ['stand', 'a', 'b', 'c', 'd']);
  assert.deepEqual(random, [
    { name: 'a', weight: 1.24 },
    { name: 'b', weight: 4 },
    { name: 'c', weight: 0 },
    { name: 'd', weight: 5 },
  ]);
  assert.deepEqual(weights, [['a', 1.24], ['d', 5], ['stand', 3]]);
});

test('reads the modes that are usable, also without an id', () => {
  const modes = [
    { name: 'Work', weights: { a: 2, b: 'no' }, uses: { a: 'walk', b: 'start' }, categories: { a: ' Desk ', b: 1 } },
    { name: 'Work' },
    { id: 'x', weights: 7 },
    { id: '  ', name: '' },
    null,
  ];
  const config = parseCharacterConfig(JSON.stringify({ animations: { modes } }));
  assert.deepEqual(config.modes, [
    { id: 'Work', name: 'Work', weights: [['a', 2]], uses: [['a', 'walk']], categories: [['a', 'Desk']] },
    { id: 'x', name: 'x', weights: [], uses: [], categories: [] },
  ]);
  const many = Array.from({ length: 50 }, (_, index) => ({ name: String(index) }));
  const limited = parseCharacterConfig(JSON.stringify({ animations: { modes: many } }));
  assert.equal(limited.modes.length, 20);

  // Pets know a mode by its id, so a new name must not change it.
  const text = JSON.stringify({ animations: { modes: [{ name: 'Work' }] } });
  assert.deepEqual(parseCharacterConfig(renameMode(text, 'Work', 'Job')).modes, [
    { id: 'Work', name: 'Job', weights: [], uses: [], categories: [] },
  ]);
});
