import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { app, BrowserWindow, ipcMain, protocol, screen } from 'electron';
import { APP_HOST, APP_SCHEME, resolveAppFile, type AppFile } from './app-files.ts';
import type { Character } from '../shared/character.ts';
import { CHARACTER_CHANNEL } from '../shared/pet-bridge.ts';
import { parseVideoPath } from '../shared/video-url.ts';
import { bottomRight, keepOnDisplays, type Rect } from './geometry.ts';
import { loadCharacter, type InstalledCharacter } from './character-files.ts';
import { handleMouse } from './mouse.ts';
import { loadSettings, saveSettings } from './settings.ts';
import { handleWalk } from './walk.ts';

const RENDERER_ROOT = path.join(__dirname, '../renderer');
const PRELOAD_PATH = path.join(__dirname, '../preload/index.cjs');
const DEFAULT_CHARACTER = {
  directory: path.join(__dirname, '../default-pet'),
  id: 'slime',
};
const PET_SIZE = { width: 320, height: 180 };

// The page is served from its own scheme instead of file://, which gives it a
// real origin. Reading video pixels back from a canvas will depend on that.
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
      headers: { 'content-type': file.contentType },
    });
  } catch {
    return new Response(null, { status: 404 });
  }
}

function keepReachable(bounds: Rect): Rect {
  return keepOnDisplays(
    bounds,
    screen.getAllDisplays().map((display) => display.bounds),
  );
}

async function createWindow(character: InstalledCharacter): Promise<void> {
  const settingsPath = path.join(app.getPath('userData'), 'settings.json');
  const { position } = loadSettings(settingsPath);
  const bounds = position
    ? keepReachable({ ...position, ...PET_SIZE })
    : bottomRight(screen.getPrimaryDisplay().workArea, PET_SIZE);
  const window = new BrowserWindow({
    ...bounds,
    show: false,
    frame: false,
    transparent: true,
    hasShadow: false,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    webPreferences: {
      preload: PRELOAD_PATH,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // Otherwise Chromium downloads dictionaries the pet never uses.
      spellcheck: false,
      // The pet keeps moving while other windows cover it.
      backgroundThrottling: false,
    },
  });
  // At fractional display scales Windows creates the window a few pixels off.
  window.setBounds(bounds);
  // Levels below 'pop-up-menu' would place the pet behind the Windows taskbar.
  window.setAlwaysOnTop(true, 'screen-saver');
  handleMouse(window, PET_SIZE, (droppedAt) => {
    try {
      saveSettings(settingsPath, { position: droppedAt });
    } catch (error) {
      console.error('Could not save the pet position:', error);
    }
  });

  handleWalk(window, PET_SIZE);
  ipcMain.handle(CHARACTER_CHANNEL, (): Character => {
    const { id, name, actions } = character;
    return { id, name, actions };
  });

  // A display was unplugged, rearranged or rescaled.
  const returnToDisplays = (): void => {
    const { x, y } = window.getBounds();
    window.setBounds(keepReachable({ x, y, ...PET_SIZE }));
  };
  screen.on('display-removed', returnToDisplays);
  screen.on('display-metrics-changed', returnToDisplays);
  window.once('closed', () => {
    screen.off('display-removed', returnToDisplays);
    screen.off('display-metrics-changed', returnToDisplays);
  });

  // Shown without focus, so starting the pet does not interrupt typing.
  window.once('ready-to-show', () => window.showInactive());
  await window.loadURL(`${APP_SCHEME}://${APP_HOST}/index.html`);
}

app.on('web-contents-created', (_event, contents) => {
  contents.on('will-navigate', (event) => event.preventDefault());
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
});

app.on('window-all-closed', () => app.quit());

if (app.requestSingleInstanceLock()) {
  app
    .whenReady()
    .then(async () => {
      const character = await loadCharacter(DEFAULT_CHARACTER.directory, DEFAULT_CHARACTER.id);
      protocol.handle(APP_SCHEME, (request) => serve(character, request));
      await createWindow(character);
    })
    .catch((error: unknown) => {
      console.error('Failed to start desk-pet:', error);
      app.exit(1);
    });
} else {
  app.quit();
}
