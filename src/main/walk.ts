import { screen, type BrowserWindow } from 'electron';
import { WALK_MOVE_CHANNEL, WALK_START_CHANNEL, type WalkRoom } from '../shared/pet-bridge.ts';
import { resizeFromFeet, roomToWalk, type Rect } from './geometry.ts';

/** Moves the pet of `window` sideways while the page plays a walking animation. */
export function handleWalk(
  window: BrowserWindow,
  getBounds: () => Rect,
  move: (bounds: Rect) => void,
  isAllowed: () => boolean,
): void {
  let walk: { start: Rect; area: Rect } | null = null;

  const { ipc } = window.webContents;
  ipc.handle(WALK_START_CHANNEL, (): WalkRoom => {
    if (!isAllowed()) return { left: 0, right: 0 };
    const start = getBounds();
    walk = { start, area: screen.getDisplayMatching(start).bounds };
    return roomToWalk(start, walk.area);
  });

  ipc.on(WALK_MOVE_CHANNEL, (_event, offset: unknown) => {
    if (walk === null || typeof offset !== 'number' || !Number.isFinite(offset)) return;
    // The size may have been changed on the way.
    const start = resizeFromFeet(walk.start, getBounds());
    const room = roomToWalk(start, walk.area);
    const distance = Math.min(Math.max(offset, -room.left), room.right);
    move({ ...start, x: Math.round(start.x + distance) });
  });

  // The measured area no longer applies once the displays change.
  const cancel = (): void => {
    walk = null;
  };
  screen.on('display-removed', cancel);
  screen.on('display-metrics-changed', cancel);

  window.once('closed', () => {
    screen.off('display-removed', cancel);
    screen.off('display-metrics-changed', cancel);
  });
}
