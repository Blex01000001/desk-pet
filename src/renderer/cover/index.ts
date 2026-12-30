import type { CoverBridge } from '../../shared/resize-bridge.ts';
import { afterPainting } from '../after-painting.ts';

declare global {
  interface Window {
    coverBridge: CoverBridge;
  }
}

const canvas = document.querySelector<HTMLCanvasElement>('#cover')!;
const context = canvas.getContext('2d')!;

window.coverBridge.onPicture(async (picture) => {
  // Setting the size also clears the canvas.
  canvas.width = picture?.width ?? 1;
  canvas.height = picture?.height ?? 1;
  if (picture !== null) {
    context.putImageData(new ImageData(picture.pixels, picture.width, picture.height), 0, 0);
  }
  await afterPainting();
});
document.title = 'desk-pet cover ready';
