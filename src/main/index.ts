import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { app, protocol, session } from 'electron';
import { parseVideoPath } from '../shared/video-url.ts';
import { APP_HOST, APP_SCHEME, resolveAppFile, type AppFile } from './app-files.ts';
import { loadCharacter, type InstalledCharacter } from './character-files.ts';
import { CharacterLibrary } from './character-library.ts';
import { Pet } from './pet.ts';

const RENDERER_ROOT = path.join(__dirname, '../renderer');
const DEFAULT_CHARACTER = {
  directory: path.join(__dirname, '../default-pet'),
  id: 'slime',
};

// The page is served from its own scheme instead of file://, which gives it a
// real origin. Reading video pixels back from a canvas depends on that.
protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
  },
]);

function resolveVideo(character: InstalledCharacter, requestUrl: string): AppFile | null {
  const url = new URL(requestUrl);
  const video = url.host === APP_HOST ? parseVideoPath(url.pathname) : null;
  // Looking the action up, instead of building a path, keeps requests to known files.
  const filePath =
    video?.characterId === character.id ? character.videos.get(video.action) : undefined;
  return filePath === undefined ? null : { path: filePath, contentType: 'video/webm' };
}

async function serve(character: InstalledCharacter, request: Request): Promise<Response> {
  const file =
    resolveVideo(character, request.url) ?? resolveAppFile(RENDERER_ROOT, request.url);
  if (file === null) return new Response(null, { status: 404 });
  try {
    return new Response(await readFile(file.path), {
      // An updated character keeps its addresses, so nothing may be cached.
      headers: { 'content-type': file.contentType, 'cache-control': 'no-store' },
    });
  } catch {
    return new Response(null, { status: 404 });
  }
}

async function start(): Promise<void> {
  // Otherwise Chromium downloads a dictionary at the first start.
  session.defaultSession.setSpellCheckerLanguages([]);
  session.defaultSession.setSpellCheckerEnabled(false);

  const userData = app.getPath('userData');
  const library = new CharacterLibrary(path.join(userData, 'characters'), [DEFAULT_CHARACTER.id]);
  await library.recover().catch((error: unknown) => {
    console.error('Could not clean up after an earlier import:', error);
  });
  const pet = await Pet.create(
    await loadCharacter(DEFAULT_CHARACTER.directory, DEFAULT_CHARACTER.id),
    library,
    path.join(userData, 'settings.json'),
  );
  protocol.handle(APP_SCHEME, (request) => serve(pet.character, request));
  await pet.show(`${APP_SCHEME}://${APP_HOST}/index.html`);
}

app.on('web-contents-created', (_event, contents) => {
  contents.on('will-navigate', (event) => event.preventDefault());
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
});

app.on('window-all-closed', () => app.quit());

if (app.requestSingleInstanceLock()) {
  app
    .whenReady()
    .then(start)
    .catch((error: unknown) => {
      console.error('Failed to start desk-pet:', error);
      app.exit(1);
    });
} else {
  app.quit();
}
