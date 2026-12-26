import { ipcMain, screen, type BrowserWindow, type IpcMainEvent } from 'electron';
import {
  CURSOR_CHANNEL,
  DRAG_CHANNEL,
  HIT_CHANNEL,
  type Point,
} from '../shared/pet-bridge.ts';
import { relativePoint, type Size } from './geometry.ts';

const HOVER_INTERVAL_MS = 33;
const DRAG_INTERVAL_MS = 16;

/**
 * Moves the window while the pet is dragged, and lets clicks on its transparent
 * parts reach whatever is behind it.
 *
 * The cursor is polled instead of using the `forward` option of
 * setIgnoreMouseEvents, because on Windows forwarding stops while a window
 * that runs as administrator is active.
 */
export function handleMouse(
  window: BrowserWindow,
  size: Size,
  onDrop: (position: Point) => void,
): void {
  let ignoring = true;
  let dragTimer: NodeJS.Timeout | undefined;
  window.setIgnoreMouseEvents(true);

  const setIgnoring = (ignore: boolean): void => {
    if (ignore === ignoring) return;
    ignoring = ignore;
    window.setIgnoreMouseEvents(ignore);
  };

  const hoverTimer = setInterval(() => {
    // The window must keep receiving the mouse until the button is released.
    if (dragTimer !== undefined) return;
    const point = relativePoint(window.getBounds(), screen.getCursorScreenPoint());
    if (point === null) {
      setIgnoring(true);
    } else {
      window.webContents.send(CURSOR_CHANNEL, point);
    }
  }, HOVER_INTERVAL_MS);

  const startDrag = (): void => {
    const start = window.getBounds();
    const grabbedAt = screen.getCursorScreenPoint();
    dragTimer = setInterval(() => {
      const cursor = screen.getCursorScreenPoint();
      // Always passing the original size stops rounding at fractional display
      // scales from slowly resizing the window.
      window.setBounds({
        x: start.x + cursor.x - grabbedAt.x,
        y: start.y + cursor.y - grabbedAt.y,
        ...size,
      });
    }, DRAG_INTERVAL_MS);
  };

  const endDrag = (): void => {
    clearInterval(dragTimer);
    dragTimer = undefined;
    const { x, y } = window.getBounds();
    onDrop({ x, y });
  };

  const isFromPet = (event: IpcMainEvent): boolean =>
    !window.isDestroyed() && event.sender === window.webContents;

  const onHit = (event: IpcMainEvent, hit: unknown): void => {
    if (isFromPet(event) && dragTimer === undefined) setIgnoring(hit !== true);
  };
  const onDrag = (event: IpcMainEvent, dragging: unknown): void => {
    if (!isFromPet(event)) return;
    if (dragging === true && dragTimer === undefined) startDrag();
    if (dragging === false && dragTimer !== undefined) endDrag();
  };
  ipcMain.on(HIT_CHANNEL, onHit);
  ipcMain.on(DRAG_CHANNEL, onDrag);

  window.once('closed', () => {
    clearInterval(hoverTimer);
    clearInterval(dragTimer);
    ipcMain.off(HIT_CHANNEL, onHit);
    ipcMain.off(DRAG_CHANNEL, onDrag);
  });
}
