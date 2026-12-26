import { ipcMain, screen, type BrowserWindow } from 'electron';
import { CURSOR_CHANNEL, HIT_CHANNEL } from '../shared/pet-bridge.ts';
import { relativePoint } from './geometry.ts';

const POLL_INTERVAL_MS = 33;

/**
 * Lets clicks on the transparent parts of the window reach whatever is behind it.
 *
 * The cursor is polled instead of using the `forward` option of
 * setIgnoreMouseEvents, because on Windows forwarding stops while a window
 * that runs as administrator is active.
 */
export function enableClickThrough(window: BrowserWindow): void {
  let ignoring = true;
  window.setIgnoreMouseEvents(true);

  const setIgnoring = (ignore: boolean): void => {
    if (ignore === ignoring || window.isDestroyed()) return;
    ignoring = ignore;
    window.setIgnoreMouseEvents(ignore);
  };

  const timer = setInterval(() => {
    const point = relativePoint(window.getBounds(), screen.getCursorScreenPoint());
    if (point === null) {
      setIgnoring(true);
    } else {
      window.webContents.send(CURSOR_CHANNEL, point);
    }
  }, POLL_INTERVAL_MS);

  const onHit = (event: Electron.IpcMainEvent, hit: unknown): void => {
    if (window.isDestroyed() || event.sender !== window.webContents) return;
    setIgnoring(hit !== true);
  };
  ipcMain.on(HIT_CHANNEL, onHit);

  window.once('closed', () => {
    clearInterval(timer);
    ipcMain.off(HIT_CHANNEL, onHit);
  });
}
