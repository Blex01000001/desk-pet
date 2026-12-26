// Starts the built app and waits until its window has loaded the app page.
// Set DESK_PET_EXECUTABLE to check an installed copy instead of the build.
// Extra arguments go to Electron, for example: npm run smoke -- --no-sandbox
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import electronPath from 'electron';

const PORT = 9333;
const TIMEOUT_MS = 60_000;

const installed = process.env.DESK_PET_EXECUTABLE;
const app = spawn(
  installed ?? electronPath,
  [`--remote-debugging-port=${PORT}`, ...process.argv.slice(2), ...(installed ? [] : ['.'])],
  { stdio: 'inherit' },
);
const exited = new Promise((resolve) => app.once('exit', resolve));

async function pageHasLoaded() {
  try {
    const response = await fetch(`http://127.0.0.1:${PORT}/json/list`);
    const targets = await response.json();
    // The page script sets this title, so it proves that the script ran.
    return targets.some(
      (target) =>
        target.url === 'app://desk-pet/index.html' &&
        target.title === 'desk-pet ready',
    );
  } catch {
    return false;
  }
}

const deadline = Date.now() + TIMEOUT_MS;
let loaded = false;
while (!loaded && app.exitCode === null && Date.now() < deadline) {
  loaded = await pageHasLoaded();
  if (!loaded) await delay(250);
}

if (app.exitCode === null) {
  app.kill();
  await exited;
}

if (loaded) {
  console.log('Smoke test passed: the window loaded.');
} else {
  console.error('Smoke test failed: the window did not load.');
  process.exitCode = 1;
}
