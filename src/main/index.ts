import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { app, BrowserWindow, protocol } from 'electron';
import { APP_HOST, APP_SCHEME, resolveAppFile } from './app-files.ts';

const RENDERER_ROOT = path.join(__dirname, '../renderer');

// The page is served from its own scheme instead of file://, which gives it a
// real origin. Reading video pixels back from a canvas will depend on that.
protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
  },
]);

async function serveAppFile(request: Request): Promise<Response> {
  const file = resolveAppFile(RENDERER_ROOT, request.url);
  if (file === null) return new Response(null, { status: 404 });
  try {
    return new Response(await readFile(file.path), {
      headers: { 'content-type': file.contentType },
    });
  } catch {
    return new Response(null, { status: 404 });
  }
}

async function createWindow(): Promise<void> {
  const window = new BrowserWindow({
    width: 480,
    height: 320,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  window.once('ready-to-show', () => window.show());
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
    .then(() => {
      protocol.handle(APP_SCHEME, serveAppFile);
      return createWindow();
    })
    .catch((error: unknown) => {
      console.error('Failed to start desk-pet:', error);
      app.exit(1);
    });
} else {
  app.quit();
}
