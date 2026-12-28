// Runs the built app with menu-driver.cjs loaded before it.
// Extra arguments go to Electron, for example: npm run test:menu -- --no-sandbox
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import electronPath from 'electron';
import { makeZip } from '../zip-writer.ts';

// The steps of the first start take about a minute on the CI machine.
const TIMEOUT_MS = 150_000;

const directory = await mkdtemp(path.join(tmpdir(), 'desk-pet-menu-'));
const video = (name) => readFile(`assets/default-pet/slime-animation/${name}.webm`);
await writeFile(
  path.join(directory, 'good.zip'),
  makeZip([
    {
      name: 'tester-config.json',
      data: JSON.stringify({
        pets: [{ name: 'Salt & Pepper' }],
        animations: { idle: ['stand'], clicks: ['jump'] },
      }),
    },
    { name: 'tester-animation/stand.webm', data: await video('idle') },
    { name: 'tester-animation/jump.webm', data: await video('hop') },
  ]),
);
await writeFile(path.join(directory, 'tea time.webm'), await video('look'));
await writeFile(path.join(directory, 'nap.webm'), await video('look'));
await writeFile(path.join(directory, 'bad.zip'), makeZip([{ name: 'readme.txt', data: 'hi' }]));

const tool = path.join(directory, 'tool');
await mkdir(tool);
await copyFile('test/green-screen-tool.mjs', path.join(tool, 'tool.mjs'));
const describeTool = () =>
  writeFile(
    path.join(tool, 'interface.json'),
    JSON.stringify({
      interface: 1,
      frames: true,
      languages: ['zh-Hant', 'en'],
      command: [process.execPath, 'tool.mjs'],
      update: [process.execPath, 'update.mjs'],
    }),
  );
await describeTool();
// The first start does not know the folder of the tool yet, but the second one does.
const updates = path.join(tool, 'updates.txt');
await writeFile(
  path.join(tool, 'update.mjs'),
  `import { appendFileSync } from 'node:fs';
  appendFileSync('updates.txt', 'x');
  console.log('{"event": "none"}');`,
);
await writeFile(path.join(tool, 'known.json'), '["Known"]');
await copyFile('assets/default-pet/icon.png', path.join(tool, 'preview.png'));
await writeFile(path.join(tool, 'result.webm'), await video('look'));

// The steps read the Chinese texts. One of them changes the language and back.
const profile = path.join(directory, 'profile');
await mkdir(profile);
await writeFile(path.join(profile, 'settings.json'), '{"language":"zh-Hant"}');

/** Runs the app until the driver quits it. Returns whether every step passed. */
async function run(environment) {
  const app = spawn(
    electronPath,
    [
      ...process.argv.slice(2),
      `--user-data-dir=${profile}`,
      '-r',
      path.resolve('test/electron/menu-driver.cjs'),
      '.',
    ],
    {
      stdio: 'inherit',
      env: { ...process.env, DESK_PET_TEST_DIRECTORY: directory, ...environment },
    },
  );
  const timer = setTimeout(() => {
    console.error('The menu test took too long.');
    app.kill();
  }, TIMEOUT_MS);
  const [code] = await once(app, 'exit');
  clearTimeout(timer);
  return code === 0;
}

// A step of the first run deletes the description of the tool.
let passed = await run({});
await describeTool();
passed &&= await run({ DESK_PET_TEST_RESTARTED: '1' });
if (passed && (await readFile(updates, 'utf8').catch(() => '')) !== 'x') {
  console.error('The app has to update the tool once at its second start.');
  passed = false;
}
await rm(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });

console.log(passed ? 'Menu test passed.' : 'Menu test failed.');
process.exitCode = passed ? 0 : 1;
