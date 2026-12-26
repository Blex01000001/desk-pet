import { ipcMain, screen, type BrowserWindow } from 'electron';
import { WALK_MOVE_CHANNEL, WALK_START_CHANNEL, type WalkRoom } from '../shared/pet-bridge.ts';
import { roomToWalk, type Rect, type Size } from './geometry.ts';

/** Moves the window sideways while the page plays a walking animation. */
export function handleWalk(
  window: BrowserWindow,
  getSize: () => Size,
  isAllowed: () => boolean,
): void {
  let walk: { start: Rect; room: WalkRoom } | null = null;

  ipcMain.handle(WALK_START_CHANNEL, (event): WalkRoom => {
    if (event.sender !== window.webContents || !isAllowed()) return { left: 0, right: 0 };
    const start = { ...window.getBounds(), ...getSize() };
    walk = { start, room: roomToWalk(start, screen.getDisplayMatching(start).bounds) };
    return walk.room;
  });

  const onMove = (event: Electron.IpcMainEvent, offset: unknown): void => {
    if (window.isDestroyed() || event.sender !== window.webContents) return;
    if (walk === null || typeof offset !== 'number' || !Number.isFinite(offset)) return;
    const { start, room } = walk;
    const distance = Math.min(Math.max(offset, -room.left), room.right);
    window.setBounds({ ...start, x: Math.round(start.x + distance) });
  };
  ipcMain.on(WALK_MOVE_CHANNEL, onMove);

  // The measured room no longer applies once the displays change.
  const cancel = (): void => {
    walk = null;
  };
  screen.on('display-removed', cancel);
  screen.on('display-metrics-changed', cancel);

  window.once('closed', () => {
    ipcMain.removeHandler(WALK_START_CHANNEL);
    ipcMain.off(WALK_MOVE_CHANNEL, onMove);
    screen.off('display-removed', cancel);
    screen.off('display-metrics-changed', cancel);
  });
}
