import { ipcMain, screen, type BrowserWindow, type IpcMainEvent } from 'electron';
import {
  CURSOR_CHANNEL,
  DRAG_CHANNEL,
  DRAG_MOVE_CHANNEL,
  HIT_CHANNEL,
  type Point,
} from '../shared/pet-bridge.ts';
import { relativePoint, type Size } from './geometry.ts';

const HOVER_INTERVAL_MS = 33;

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
  getSize: () => Size,
  onDrop: (position: Point) => void,
): void {
  let ignoring = true;
  // Where the window is relative to the cursor. Null unless dragging.
  let grabOffset: Point | null = null;
  window.setIgnoreMouseEvents(true);

  const setIgnoring = (ignore: boolean): void => {
    if (ignore === ignoring) return;
    ignoring = ignore;
    window.setIgnoreMouseEvents(ignore);
  };

  const hoverTimer = setInterval(() => {
    // The window must keep receiving the mouse until the button is released.
    if (grabOffset !== null) return;
    const point = relativePoint(window.getBounds(), screen.getCursorScreenPoint());
    if (point === null) {
      setIgnoring(true);
    } else {
      window.webContents.send(CURSOR_CHANNEL, point);
    }
  }, HOVER_INTERVAL_MS);

  const startDrag = (): void => {
    const { x, y } = window.getBounds();
    const cursor = screen.getCursorScreenPoint();
    grabOffset = { x: x - cursor.x, y: y - cursor.y };
  };

  const followCursor = (offset: Point): void => {
    const cursor = screen.getCursorScreenPoint();
    // Always passing the original size stops rounding at fractional display
    // scales from slowly resizing the window.
    window.setBounds({ x: cursor.x + offset.x, y: cursor.y + offset.y, ...getSize() });
  };

  const endDrag = (): void => {
    grabOffset = null;
    const { x, y } = window.getBounds();
    onDrop({ x, y });
  };

  const isFromPet = (event: IpcMainEvent): boolean =>
    !window.isDestroyed() && event.sender === window.webContents;

  const onHit = (event: IpcMainEvent, hit: unknown): void => {
    if (isFromPet(event) && grabOffset === null) setIgnoring(hit !== true);
  };
  const onDrag = (event: IpcMainEvent, dragging: unknown): void => {
    if (!isFromPet(event)) return;
    if (dragging === true && grabOffset === null) startDrag();
    if (dragging === false && grabOffset !== null) endDrag();
  };
  const onDragMove = (event: IpcMainEvent): void => {
    if (isFromPet(event) && grabOffset !== null) followCursor(grabOffset);
  };
  ipcMain.on(HIT_CHANNEL, onHit);
  ipcMain.on(DRAG_CHANNEL, onDrag);
  ipcMain.on(DRAG_MOVE_CHANNEL, onDragMove);

  window.once('closed', () => {
    clearInterval(hoverTimer);
    ipcMain.off(HIT_CHANNEL, onHit);
    ipcMain.off(DRAG_CHANNEL, onDrag);
    ipcMain.off(DRAG_MOVE_CHANNEL, onDragMove);
  });
}
