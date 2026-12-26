import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bundledPackages, thirdPartyNotices } from '../scripts/third-party-notices.ts';

test('finds each bundled package once', () => {
  assert.deepEqual(
    bundledPackages([
      'src/main/index.ts',
      'node_modules/yauzl/index.js',
      'node_modules/yauzl/crc32.js',
      'node_modules/@scope/tool/a.js',
      'node_modules/yauzl/node_modules/pend/index.js',
    ]),
    ['@scope/tool', 'pend', 'yauzl'],
  );
});

test('includes the full license of a package', async () => {
  const notices = await thirdPartyNotices(['yauzl']);
  assert.match(notices, /yauzl 3\.\d+\.\d+ \(MIT\)/);
  assert.match(notices, /Permission is hereby granted, free of charge/);
});
