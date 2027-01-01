import type { PetBridge, Point } from '../shared/pet-bridge.ts';
import { afterPainting } from './after-painting.ts';
import { Behavior } from './behavior.ts';
import { PetSize } from './pet-size.ts';
import { Player } from './player.ts';
import { Press } from './press.ts';

declare global {
  interface Window {
    petBridge: PetBridge;
  }
}

const bridge = window.petBridge;
const canvas = document.querySelector<HTMLCanvasElement>('#pet')!;
const appearance = await bridge.getAppearance();
const { character, placements, firstAction, isArriving } = appearance;
let { keepActionOnGrab } = appearance;
bridge.onKeepActionOnGrab((keep) => {
  keepActionOnGrab = keep;
});
const player = new Player(canvas, character.id, new Map(placements));
const behavior = new Behavior(character.actions, player, bridge);

const petSize = new PetSize(canvas, () => player.fit());
bridge.onResize({
  drawSize: (size) => petSize.set(size),
  freeze: () => player.freeze(),
  goOn: () => player.goOn(),
  async hide(hidden) {
    // The player uses the visibility while the pet is in another window.
    canvas.style.opacity = hidden ? '0' : '';
    await afterPainting();
  },
});

bridge.onActions(({ actions, placements, renamed }) => {
  player.setPlacements(new Map(placements), renamed);
  behavior.setActions(actions, renamed);
});
bridge.onCursor((point) => bridge.reportHit(canTouch(point)));

/** While the pet flies or leaves, the mouse goes through it. */
function canTouch(point: Point): boolean {
  return !behavior.isOutOfReach && player.isVisibleAt(point);
}

/** The press of the left button that is going on. */
let press: Press | null = null;

canvas.addEventListener('pointerdown', (event) => {
  if (event.button !== 0 || !canTouch(event)) return;
  // Capturing keeps the release coming here even when the cursor gets ahead.
  canvas.setPointerCapture(event.pointerId);
  // Ends a walk first, so that it cannot move the window during the drag.
  behavior.hold();
  // Also keeps the window from letting the mouse through before the release.
  bridge.setDragging(true);
  press = new Press(onScreen(event), () => {
    // A paused pet is moved without going on.
    if (!keepActionOnGrab && !behavior.isPaused) behavior.drag();
  });
});
// Mouse moves arrive once per display frame, so the pet moves at the refresh
// rate of the display. A timer would run out of step with it.
canvas.addEventListener('pointermove', (event) => {
  if (press?.move(onScreen(event))) bridge.followCursor();
});
// Only a real release can be a click. It comes before the capture is lost.
canvas.addEventListener('pointerup', () => {
  const isClick = press?.end();
  press = null;
  // A click on a paused pet only makes its window receive the space bar again.
  if (isClick && !behavior.isPaused) behavior.click(keepActionOnGrab);
});
// Follows every way a drag can end: release, cancellation or lost capture.
canvas.addEventListener('lostpointercapture', () => {
  press?.end();
  press = null;
  bridge.setDragging(false);
  behavior.release();
});

// Only the active window receives keys, so this needs a click on the pet first.
// Typing in other programs never reaches it.
window.addEventListener('keydown', (event) => {
  if (event.code !== 'Space' || event.altKey || event.ctrlKey || event.metaKey) return;
  event.preventDefault();
  if (!event.repeat && press === null) behavior.togglePause();
});

/** The window moves with the cursor, so places in it would not tell a drag. */
function onScreen({ screenX, screenY }: PointerEvent): Point {
  return { x: screenX, y: screenY };
}

canvas.addEventListener('contextmenu', (event) => {
  event.preventDefault();
  if (!canTouch(event)) return;
  // The pet carries on with what it is doing while the menu is open.
  void bridge.openMenu();
});
bridge.onPlay((action, finishFirst) => {
  if (finishFirst) behavior.performNext(action);
  else behavior.perform(action);
});
bridge.onPreview((use, flight) => behavior.preview(use, flight));
bridge.onTry((action, walks) => behavior.tryOut(action, walks));
bridge.onLeave((finishFirst) => behavior.leave(finishFirst));

if (firstAction !== null) behavior.perform(firstAction);
else if (isArriving) behavior.arrive();
else behavior.live();
await player.firstFrame;
document.title = 'desk-pet ready';
