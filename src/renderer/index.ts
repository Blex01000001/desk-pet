import type { PetBridge } from '../shared/pet-bridge.ts';
import { Behavior } from './behavior.ts';
import { Player } from './player.ts';

declare global {
  interface Window {
    petBridge: PetBridge;
  }
}

const bridge = window.petBridge;
const canvas = document.querySelector<HTMLCanvasElement>('#pet')!;
const { character, placements, firstAction } = await bridge.getAppearance();
const player = new Player(canvas, character.id, new Map(placements));
const behavior = new Behavior(character.actions, player, bridge);

bridge.onCursor((point) => bridge.reportHit(player.isVisibleAt(point)));

canvas.addEventListener('pointerdown', (event) => {
  if (event.button !== 0 || !player.isVisibleAt(event)) return;
  // Capturing keeps the release coming here even when the cursor gets ahead.
  canvas.setPointerCapture(event.pointerId);
  // Ends a walk first, so that it cannot move the window during the drag.
  behavior.drag();
  bridge.setDragging(true);
});
// Mouse moves arrive once per display frame, so the pet moves at the refresh
// rate of the display. A timer would run out of step with it.
canvas.addEventListener('pointermove', (event) => {
  if (canvas.hasPointerCapture(event.pointerId)) bridge.followCursor();
});
// Follows every way a drag can end: release, cancellation or lost capture.
canvas.addEventListener('lostpointercapture', () => {
  bridge.setDragging(false);
  behavior.live();
});

canvas.addEventListener('contextmenu', (event) => {
  event.preventDefault();
  if (!player.isVisibleAt(event)) return;
  // The pet carries on with what it is doing while the menu is open.
  void bridge.openMenu();
});
bridge.onPlay((action, finishFirst) => {
  if (finishFirst) behavior.performNext(action);
  else behavior.perform(action);
});

if (firstAction === null) behavior.live();
else behavior.perform(firstAction);
await player.firstFrame;
document.title = 'desk-pet ready';
