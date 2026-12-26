import type { PetBridge, Point } from '../shared/pet-bridge.ts';

declare global {
  interface Window {
    petBridge: PetBridge;
  }
}

// Pixels fainter than this, such as soft edges, let the mouse through.
const MIN_VISIBLE_ALPHA = 32;

const canvas = document.querySelector<HTMLCanvasElement>('#pet')!;
const context = canvas.getContext('2d', { willReadFrequently: true })!;
const image = new Image();

function draw(): void {
  canvas.width = Math.round(window.innerWidth * window.devicePixelRatio);
  canvas.height = Math.round(window.innerHeight * window.devicePixelRatio);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
}

function isVisibleAt({ x, y }: Point): boolean {
  const pixel = context.getImageData(
    Math.floor(x * window.devicePixelRatio),
    Math.floor(y * window.devicePixelRatio),
    1,
    1,
  );
  return pixel.data[3]! >= MIN_VISIBLE_ALPHA;
}

image.src = 'default-pet/slime.svg';
await image.decode();
draw();
// Also fires when the display scale changes.
window.addEventListener('resize', draw);
window.petBridge.onCursor((point) => window.petBridge.reportHit(isVisibleAt(point)));

canvas.addEventListener('pointerdown', (event) => {
  if (event.button !== 0 || !isVisibleAt(event)) return;
  // Capturing keeps the release coming here even when the cursor gets ahead.
  canvas.setPointerCapture(event.pointerId);
  window.petBridge.setDragging(true);
});
// Mouse moves arrive once per display frame. A timer in the main process would
// be uneven instead, because Windows rounds timers to about 16 ms.
canvas.addEventListener('pointermove', (event) => {
  if (canvas.hasPointerCapture(event.pointerId)) window.petBridge.followCursor();
});
// Follows every way a drag can end: release, cancellation or lost capture.
canvas.addEventListener('lostpointercapture', () => window.petBridge.setDragging(false));

document.title = 'desk-pet ready';
