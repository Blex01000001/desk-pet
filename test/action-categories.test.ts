import assert from 'node:assert/strict';
import { test } from 'node:test';
import { categorizeActions, nameOfCategory } from '../src/main/action-categories.ts';
import { classifyActions, parseCharacterConfig } from '../src/main/character-config.ts';

function categorize(animations: unknown, names: string[]): Record<string, string[]> {
  const config = parseCharacterConfig(JSON.stringify({ animations }));
  const categories = categorizeActions(names, classifyActions(config, names), config.groups);
  return Object.fromEntries(
    categories.map(({ actions, ...category }) => [nameOfCategory(category), actions]),
  );
}

test('sorts actions by what their names say', () => {
  const names = [
    'idle-东张西望',
    'idle-吃惊',
    'idle-餘額-吃土',
    'idle-赏月吃月饼',
    'idle-bubble-tea',
    'idle-steady',
    'idle-優雅跳舞',
    'Dance_2',
    'idle-打哈欠',
    'idle-看書',
    'idle-下五子棋',
  ];
  assert.deepEqual(categorize({ idle: names }, names), {
    日常: ['idle-东张西望', 'idle-吃惊', 'idle-steady'],
    餘額: ['idle-餘額-吃土'],
    吃東西: ['idle-赏月吃月饼', 'idle-bubble-tea'],
    跳舞: ['idle-優雅跳舞', 'Dance_2'],
    休息: ['idle-打哈欠'],
    讀書工作: ['idle-看書'],
    玩耍: ['idle-下五子棋'],
  });
});

test('knows its categories by their names in every language', () => {
  const animations = { categories: [{ id: 'dancing', actions: ['a'] }, { id: '跳舞', actions: ['b'] }] };
  assert.deepEqual(categorize(animations, ['a', 'b']), { 跳舞: ['a', 'b'] });
});

test('puts the use first, then the config file, then the name', () => {
  const animations = {
    idle: ['stand'],
    drag: ['hang'],
    clicks: ['click-dance'],
    moves: { actions: [{ name: 'walk' }] },
    categories: [
      { id: '節慶', actions: ['eat cake', 'click-dance'] },
      { id: ' ', actions: ['dance'] },
    ],
  };
  const names = ['turn', 'walk', 'hang', 'click-dance', 'dance', 'eat cake', 'stand'];
  const categories = categorize(animations, names);
  assert.deepEqual(categories, {
    日常: ['stand'],
    節慶: ['eat cake'],
    跳舞: ['dance'],
    互動反應: ['hang', 'click-dance'],
    走動: ['walk'],
    其他: ['turn'],
  });
  assert.deepEqual(Object.keys(categories), ['日常', '節慶', '跳舞', '互動反應', '走動', '其他']);
});
