import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isUsableName, suggestActionName } from '../src/main/names.ts';

test('suggests the file name without the counter of ComfyUI', () => {
  assert.equal(suggestActionName('Lift Skirt 04_00001_', []), 'Lift Skirt 04');
  assert.equal(suggestActionName('tea time', ['idle']), 'tea time');
});

test('only suggests the name of an action for the file it came from', () => {
  assert.equal(suggestActionName('WAVE', ['wave']), 'wave');
  assert.equal(suggestActionName('wave_00001_', ['wave_00001_']), 'wave_00001_');
  assert.equal(suggestActionName('wave_00002_', ['Wave', 'wave 2']), 'wave 3');
});

test('always suggests a name that can be used', () => {
  for (const name of ['_00001_', 'x'.repeat(200), `${'x'.repeat(55)} . y`, 'con']) {
    assert.ok(isUsableName(suggestActionName(name, [])), name);
  }
});
