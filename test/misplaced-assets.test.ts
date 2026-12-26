import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findMisplacedAssets } from '../scripts/misplaced-assets.ts';

test('allows code anywhere and artwork in the default pet folder', () => {
  assert.deepEqual(
    findMisplacedAssets(['src/main/index.ts', 'assets/default-pet/idle.webm']),
    [],
  );
});

test('reports artwork elsewhere and archives everywhere', () => {
  const misplaced = [
    'pet.png',
    'docs/Screenshot.PNG',
    'assets/other-pet/idle.webm',
    'assets/default-pet/pack.zip',
  ];
  assert.deepEqual(findMisplacedAssets(misplaced), misplaced);
});
