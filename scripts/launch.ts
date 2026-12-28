// Run by update-and-start.bat: updates the checkout, then opens the pet.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { loadSettings } from '../src/main/settings.ts';
import { languageFor, TEXTS } from '../src/shared/language.ts';
import { updateToLatestMain } from './update.ts';

const ROOT = path.join(import.meta.dirname, '..');
const ELECTRON_EXE = path.join(ROOT, 'node_modules/electron/dist/electron.exe');
// npm ci empties node_modules first, so an interrupted install has no stamp.
const INSTALL_STAMP = path.join(ROOT, 'node_modules/.desk-pet-lock-hash');
const STARTUP_CHECK_MS = 3_000;

/** The language that the app uses. */
const { language } = loadSettings(
  path.join(process.env.APPDATA ?? '', 'desk-pet/settings.json'),
  languageFor(Intl.DateTimeFormat().resolvedOptions().locale),
);
const texts = TEXTS[language];

function update(): void {
  console.log(texts.launch.checking);
  const result = updateToLatestMain(ROOT);
  switch (result.status) {
    case 'updated':
      console.log(texts.launch.updated);
      break;
    case 'current':
      console.log(texts.launch.current);
      break;
    case 'offline':
      console.log(texts.launch.offline);
      break;
    case 'local-changes':
      console.log(texts.launch.localChanges);
      break;
    case 'failed':
      console.log(texts.launch.updateFailed(result.detail));
      break;
  }
}

function run(command: string): void {
  // npm is a .cmd file on Windows, which only starts through a shell.
  const { status } = spawnSync(command, { cwd: ROOT, shell: true, stdio: 'inherit' });
  if (status !== 0) throw new Error(texts.launch.commandFailed(command));
}

function installedLockHash(): string | null {
  try {
    return readFileSync(INSTALL_STAMP, 'utf8');
  } catch {
    return null;
  }
}

function installPackages(): void {
  const lockHash = createHash('sha256')
    .update(readFileSync(path.join(ROOT, 'package-lock.json')))
    .digest('hex');
  if (installedLockHash() === lockHash) return;
  console.log(texts.launch.installing);
  run('npm ci');
  writeFileSync(INSTALL_STAMP, lockHash);
}

/**
 * Closes a pet that is already open from this folder. Windows locks its files,
 * and the app allows one instance, so the new version could not open beside it.
 */
function closeRunningPet(): void {
  if (process.platform !== 'win32') return;
  spawnSync(
    'powershell',
    [
      '-NoProfile',
      '-Command',
      `$pet = @(Get-Process electron -ErrorAction SilentlyContinue |
        Where-Object { $_.Path -eq $env:DESK_PET_EXE })
      if ($pet) {
        $pet | Stop-Process -Force -ErrorAction SilentlyContinue
        $pet | Wait-Process -Timeout 10 -ErrorAction SilentlyContinue
      }`,
    ],
    { env: { ...process.env, DESK_PET_EXE: ELECTRON_EXE }, stdio: 'inherit' },
  );
}

async function openPet(): Promise<void> {
  console.log(texts.launch.opening);
  // Outside Electron, this package exports the path of its executable.
  const electronPath = (await import('electron')).default as unknown as string;
  // Detached, so the pet stays open after the command window closes.
  const pet = spawn(electronPath, ['.'], { cwd: ROOT, detached: true, stdio: 'ignore' });
  const stopped = new Promise<never>((_resolve, reject) => {
    pet.once('error', reject);
    pet.once('exit', () => reject(new Error(texts.launch.closedAtOnce)));
  });
  await Promise.race([stopped, delay(STARTUP_CHECK_MS)]);
  pet.unref();
}

try {
  update();
  closeRunningPet();
  installPackages();
  run('npm run build');
  await openPet();
} catch (error) {
  console.error(`\n${texts.launch.failed(error instanceof Error ? error.message : String(error))}`);
  process.exitCode = 1;
}
