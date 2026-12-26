import type { Point, WalkRoom } from '../shared/pet-bridge.ts';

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

/** Changes the size of `rect` while the middle of its bottom edge stays put. */
export function resizeFromFeet(rect: Rect, size: Size): Rect {
  return {
    x: Math.round(rect.x + (rect.width - size.width) / 2),
    y: rect.y + rect.height - size.height,
    ...size,
  };
}

/** Returns how far `rect` can move to each side without leaving `area`. */
export function roomToWalk(rect: Rect, area: Rect): WalkRoom {
  return {
    left: Math.max(rect.x - area.x, 0),
    right: Math.max(area.x + area.width - (rect.x + rect.width), 0),
  };
}

/**
 * Returns `rect` unchanged while its center is on one of the displays, and
 * otherwise moves the center to the nearest point of the nearest display.
 */
export function keepOnDisplays(rect: Rect, displays: readonly Rect[]): Rect {
  const centerX = rect.x + rect.width / 2;
  const centerY = rect.y + rect.height / 2;
  let nearest = rect;
  let shortest = Infinity;
  for (const display of displays) {
    const dx = clamp(centerX, display.x, display.x + display.width) - centerX;
    const dy = clamp(centerY, display.y, display.y + display.height) - centerY;
    const distance = Math.hypot(dx, dy);
    if (distance < shortest) {
      shortest = distance;
      nearest = { ...rect, x: Math.round(rect.x + dx), y: Math.round(rect.y + dy) };
    }
  }
  return nearest;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}
