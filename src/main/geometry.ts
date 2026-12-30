import type { Direction } from '../shared/character.ts';
import { WAYS } from '../shared/flight.ts';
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
export function resizeFromFeet(rect: Rect, { width, height }: Size): Rect {
  return {
    x: Math.round(rect.x + (rect.width - width) / 2),
    y: rect.y + rect.height - height,
    width,
    height,
  };
}

/**
 * Places a window of the same size on one side of `rect`, inside `area`. Takes
 * the nearest spot that covers no window in `taken`, or else the one that
 * leaves the most of every window uncovered.
 */
export function placeBeside(rect: Rect, taken: readonly Rect[], area: Rect): Rect {
  const room = roomToWalk(rect, area);
  const sides = room.left > room.right ? [-1, 1] : [1, -1];
  const step = rect.width / 4;
  let best = rect;
  let leastCovered = Infinity;
  for (let distance = step; distance <= area.width; distance += step) {
    for (const side of sides) {
      const spot = { ...rect, x: Math.round(rect.x + side * distance) };
      if (spot.x < area.x || spot.x + spot.width > area.x + area.width) continue;
      const covered = Math.max(0, ...taken.map((other) => coveredShare(other, spot)));
      if (covered < leastCovered) {
        leastCovered = covered;
        best = spot;
      }
    }
  }
  return best;
}

/** Returns how far `rect` can move to each side without leaving `area`. */
export function roomToWalk(rect: Rect, area: Rect): WalkRoom {
  return {
    left: Math.max(rect.x - area.x, 0),
    right: Math.max(area.x + area.width - (rect.x + rect.width), 0),
  };
}

/** Returns the upper edge of the highest display that `rect` meets on its way up. */
export function topAbove(rect: Rect, displays: readonly Rect[]): number {
  const met = displays.filter(
    ({ x, y, width }) =>
      x < rect.x + rect.width && x + width > rect.x && y < rect.y + rect.height,
  );
  return Math.min(rect.y, ...met.map(({ y }) => y));
}

/**
 * Returns the area from `rect` to the edge of its display where a flight goes to
 * or comes from. Only a flight straight up goes on over the displays above: the
 * ones beside it can have another scale, which would change the size of the pet.
 */
export function flightArea(
  rect: Rect,
  direction: Direction,
  display: Rect,
  displays: readonly Rect[],
): Rect {
  const way = WAYS[direction];
  const right = rect.x + rect.width;
  const bottom = rect.y + rect.height;
  const x1 = way.x < 0 ? Math.min(rect.x, display.x) : rect.x;
  const x2 = way.x > 0 ? Math.max(right, display.x + display.width) : right;
  const y2 = way.y > 0 ? Math.max(bottom, display.y + display.height) : bottom;
  let y1 = rect.y;
  if (direction === 'top') y1 = topAbove(rect, displays);
  else if (way.y < 0) y1 = Math.min(rect.y, display.y);
  return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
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

/** Returns how much of `rect` lies under `cover`, from 0 to 1. */
function coveredShare(rect: Rect, cover: Rect): number {
  const width = Math.min(rect.x + rect.width, cover.x + cover.width) - Math.max(rect.x, cover.x);
  const height =
    Math.min(rect.y + rect.height, cover.y + cover.height) - Math.max(rect.y, cover.y);
  return (Math.max(width, 0) * Math.max(height, 0)) / (rect.width * rect.height);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}
