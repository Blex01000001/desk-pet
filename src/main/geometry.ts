import type { Point } from '../shared/pet-bridge.ts';

export interface Size {
  width: number;
  height: number;
}

export type Rect = Point & Size;

/** Places a window of `size` in the bottom right corner of `area`. */
export function bottomRight(area: Rect, size: Size): Rect {
  return {
    x: area.x + area.width - size.width,
    y: area.y + area.height - size.height,
    ...size,
  };
}

/** Returns `point` relative to `rect`, or null when it lies outside. */
export function relativePoint(rect: Rect, point: Point): Point | null {
  const x = point.x - rect.x;
  const y = point.y - rect.y;
  return x >= 0 && y >= 0 && x < rect.width && y < rect.height ? { x, y } : null;
}
