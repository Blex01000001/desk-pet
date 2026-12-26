import { spawnSync } from 'node:child_process';

export type UpdateResult =
  | { status: 'updated' | 'current' | 'offline' | 'local-changes' }
  | { status: 'failed'; detail: string };

const FETCH_TIMEOUT_MS = 60_000;

function git(cwd: string, args: string[], timeout?: number) {
  const result = spawnSync('git', args, {
    cwd,
    timeout,
    encoding: 'utf8',
    // Fail instead of waiting for a password nobody is asked for visibly.
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
  });
  return {
    ok: result.status === 0,
    stdout: (result.stdout ?? '').trim(),
    detail: (result.stderr || result.error?.message || '').trim(),
  };
}

/**
 * Moves the checkout at `root` to the newest `main` on GitHub. It never
 * discards work: with local changes, or commits that are not on GitHub, the
 * files stay as they are.
 */
export function updateToLatestMain(root: string): UpdateResult {
  const changes = git(root, ['status', '--porcelain', '--untracked-files=no']);
  if (!changes.ok) return { status: 'failed', detail: changes.detail };
  if (changes.stdout !== '') return { status: 'local-changes' };

  if (!git(root, ['fetch', 'origin', 'main'], FETCH_TIMEOUT_MS).ok) {
    return { status: 'offline' };
  }

  const before = git(root, ['rev-parse', 'HEAD']).stdout;
  for (const args of [
    ['switch', 'main'],
    ['merge', '--ff-only', 'origin/main'],
  ]) {
    const step = git(root, args);
    if (!step.ok) return { status: 'failed', detail: step.detail };
  }
  const after = git(root, ['rev-parse', 'HEAD']).stdout;
  return { status: before === after ? 'current' : 'updated' };
}
