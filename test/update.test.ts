import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { updateToLatestMain } from '../scripts/update.ts';

function git(cwd: string, ...args: string[]): void {
  const identity = ['-c', 'user.name=test', '-c', 'user.email=test@example.com'];
  execFileSync('git', [...identity, ...args], { cwd, stdio: 'pipe' });
}

function setUp(t: TestContext) {
  const folder = mkdtempSync(path.join(tmpdir(), 'desk-pet-update-'));
  t.after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 5 }));
  const origin = path.join(folder, 'origin');
  const checkout = path.join(folder, 'my checkout');

  const publish = (version: string) => {
    writeFileSync(path.join(origin, 'version.txt'), version);
    git(origin, 'add', '.');
    git(origin, 'commit', '-m', version);
  };
  git(folder, 'init', '-b', 'main', origin);
  publish('1');
  git(folder, 'clone', origin, checkout);

  const file = path.join(checkout, 'version.txt');
  return { origin, checkout, publish, file, version: () => readFileSync(file, 'utf8') };
}

test('updates main, then reports that it is current', (t) => {
  const { checkout, publish, version } = setUp(t);
  publish('2');
  assert.deepEqual(updateToLatestMain(checkout), { status: 'updated' });
  assert.equal(version(), '2');
  assert.deepEqual(updateToLatestMain(checkout), { status: 'current' });
});

test('moves from another branch to the newest main', (t) => {
  const { checkout, publish, version } = setUp(t);
  git(checkout, 'switch', '-c', 'feature');
  publish('2');
  assert.deepEqual(updateToLatestMain(checkout), { status: 'updated' });
  assert.equal(version(), '2');
});

test('keeps uncommitted changes', (t) => {
  const { checkout, publish, file, version } = setUp(t);
  publish('2');
  writeFileSync(file, 'mine');
  assert.deepEqual(updateToLatestMain(checkout), { status: 'local-changes' });
  assert.equal(version(), 'mine');
});

test('keeps local commits that are not on GitHub', (t) => {
  const { checkout, publish, file, version } = setUp(t);
  publish('2');
  writeFileSync(file, 'mine');
  git(checkout, 'commit', '-am', 'mine');
  assert.equal(updateToLatestMain(checkout).status, 'failed');
  assert.equal(version(), 'mine');
});

test('keeps the current version when GitHub cannot be reached', (t) => {
  const { origin, checkout, version } = setUp(t);
  rmSync(origin, { recursive: true, force: true, maxRetries: 5 });
  assert.deepEqual(updateToLatestMain(checkout), { status: 'offline' });
  assert.equal(version(), '1');
});
