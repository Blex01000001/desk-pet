import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { app, protocol, session } from 'electron';
import { NEW_VIDEO_URL, parsePicturePath } from '../shared/add-action-bridge.ts';
import { parseVideoPath } from '../shared/video-url.ts';
import { APP_HOST, APP_SCHEME, resolveAppFile } from './app-files.ts';
import { loadCharacter } from './character-files.ts';
import { CharacterLibrary } from './character-library.ts';
import { isGreenScreen } from './green-screen.ts';
import { Pets } from './pets.ts';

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

/** Returns null when the request is not for a video of a character in use. */
async function readVideo(pets: Pets, requestUrl: string): Promise<Buffer | null> {
  const url = new URL(requestUrl);
  const video = url.host === APP_HOST ? parseVideoPath(url.pathname) : null;
  if (video === null) return null;
  // Looking the action up, instead of building a path, keeps requests to known files.
  const filePath = pets.findVideo(video.characterId, video.action);
  if (filePath === undefined) return null;
  try {
    return await readFile(filePath);
  } catch (error) {
    // It may have been moved to another folder of the character.
    const moved = (await pets.library.load(video.characterId))?.videos.get(video.action);
    if (moved === undefined) throw error;
    return readFile(moved);
  }
}

/** Finds the video that is about to be added. Returns undefined for any other address. */
function findNewVideo(pets: Pets, requestUrl: string): string | undefined {
  const { host, pathname } = new URL(requestUrl);
  const isWanted = host === APP_HOST && pathname === `/${NEW_VIDEO_URL}`;
  return isWanted ? pets.addActionWindow.video : undefined;
}

/** Finds one of the pictures that are about to be added. */
function findNewPicture(pets: Pets, requestUrl: string): string | undefined {
  const { host, pathname } = new URL(requestUrl);
  const picture = host === APP_HOST ? parsePicturePath(pathname) : null;
  return picture === null
    ? undefined
    : pets.addActionWindow.findPicture(picture.folder, picture.number);
}

async function serve(pets: Pets, request: Request): Promise<Response> {
  // An updated character keeps its addresses, so nothing may be cached.
  const respond = (content: Buffer, contentType: string): Response =>
    new Response(new Uint8Array(content), {
      headers: { 'content-type': contentType, 'cache-control': 'no-store' },
    });
  try {
    const video = await readVideo(pets, request.url);
    if (video !== null) return respond(video, 'video/webm');
    const newVideo = findNewVideo(pets, request.url);
    if (newVideo !== undefined) {
      const contentType = isGreenScreen(newVideo) ? 'video/mp4' : 'video/webm';
      return respond(await readFile(newVideo), contentType);
    }
    const picture = findNewPicture(pets, request.url);
    if (picture !== undefined) return respond(await readFile(picture), 'image/png');
    const file = resolveAppFile(RENDERER_ROOT, request.url);
    if (file !== null) return respond(await readFile(file.path), file.contentType);
  } catch {
    // Answered like a file that does not exist.
  }
  return new Response(null, { status: 404 });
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
  const pets = new Pets(
    await loadCharacter(DEFAULT_CHARACTER.directory, DEFAULT_CHARACTER.id),
    library,
    userData,
    `${APP_SCHEME}://${APP_HOST}`,
  );
  protocol.handle(APP_SCHEME, (request) => serve(pets, request));
  await pets.start();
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
