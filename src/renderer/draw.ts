import { placeVideo, type Placement } from '../shared/placement.ts';

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Draws a frame of a video, as large as `size`, where its placement puts it. */
export function drawPlaced(
  context: Context,
  image: CanvasImageSource,
  size: { width: number; height: number },
  placement: Placement,
  place = placeVideo,
): void {
  const { x, y, width, height } = place(context.canvas, size, placement);
  context.save();
  context.translate(x + width / 2, y);
  if (placement.mirrored) context.scale(-1, 1);
  context.drawImage(image, -width / 2, 0, width, height);
  context.restore();
}
