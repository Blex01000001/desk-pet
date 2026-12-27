export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Red, green and blue, from 0 to 255. */
export type Color = readonly [number, number, number];

/** Frames from `first` to `last`, which count from 1. */
export interface Span {
  first: number;
  last: number;
}

/**
 * An area at a fixed place that is covered with a color before the background is
 * removed. Its box is in shares of the whole picture, so it fits every resolution.
 */
export interface AreaPatch<S extends Span = Span> extends Box {
  shape: 'rectangle' | 'ellipse';
  /** Null for the color of the background, which makes the area transparent. */
  color: Color | null;
  /** The frames it is used for, in order. Null for all of them. */
  spans: S[] | null;
}

/** A place inside a spot, in shares of the whole picture. */
export interface SpotPoint {
  frame: number;
  x: number;
  y: number;
}

/**
 * A small area of one color that moves, such as a white speck. In each frame, the
 * connected area around the point is covered.
 */
export interface SpotPatch<P extends SpotPoint = SpotPoint> {
  shape: 'spot';
  /** The color that was clicked. */
  target: Color;
  /** How far red, green and blue may each be from it. */
  tolerance: number;
  /** Like that of an area. */
  color: Color | null;
  /** In the order of the frames, with one for each frame at most. Never empty. */
  points: P[];
}

export type Patch = AreaPatch | SpotPatch;

export const TOLERANCE = { min: 10, max: 150, usual: 70 } as const;

/** Tells which of the folders that a video is made from is meant. */
interface Placed {
  /** The place of the folder in its list, counted from 0. A video is a single one. */
  part: number;
}

export type PlacedSpan = Span & Placed;
export type PlacedPoint = SpotPoint & Placed;

/** A patch that stays with its pictures when the folders are arranged in another way. */
export type PlacedPatch = AreaPatch<PlacedSpan> | SpotPatch<PlacedPoint>;

/** The frames that a patch is used for. Null for all of them. */
export function spansOf(patch: Patch): Span[] | null {
  if (patch.shape !== 'spot') return patch.spans;
  const spans: Span[] = [];
  for (const { frame } of patch.points) {
    const previous = spans.at(-1);
    if (previous?.last === frame - 1) previous.last = frame;
    else spans.push({ first: frame, last: frame });
  }
  return spans;
}

export function isUsed(patch: Patch, frame: number): boolean {
  const spans = spansOf(patch);
  return spans === null || spans.some(({ first, last }) => frame >= first && frame <= last);
}

/** Reads what was saved or sent, and leaves out patches that make no sense. */
export function readPatches(value: unknown): Patch[] {
  return listOf(value, (entry) => readArea(entry, readSpan) ?? readSpot(entry, readPoint));
}

export function readPlacedPatches(value: unknown): PlacedPatch[] {
  return listOf(
    value,
    (entry) =>
      readArea(entry, (span) => readPlaced(span, readSpan)) ??
      readSpot(entry, (point) => readPlaced(point, readPoint)),
  );
}

export function readColor(value: unknown): Color | null {
  if (!Array.isArray(value) || value.length !== 3) return null;
  const isValid = value.every((part) => isCount(part) && part <= 255);
  return isValid ? (value as unknown as Color) : null;
}

function listOf<T>(value: unknown, readOne: (entry: unknown) => T | null): T[] {
  return (Array.isArray(value) ? value : []).map(readOne).filter((entry) => entry !== null);
}

function readArea<S extends Span>(
  value: unknown,
  readOne: (span: unknown) => S | null,
): AreaPatch<S> | null {
  const { shape, x, y, width, height, color, spans } = Object(value) as Partial<
    Record<keyof AreaPatch, unknown>
  >;
  if (shape !== 'rectangle' && shape !== 'ellipse') return null;
  if (!isShare(x) || !isShare(y) || !isShare(width) || !isShare(height)) return null;
  if (width === 0 || height === 0) return null;
  const known = Array.isArray(spans) ? listOf(spans, readOne) : null;
  // Without its frames, it must not cover all of them.
  if (known?.length === 0) return null;
  return { shape, x, y, width, height, color: readColor(color), spans: known };
}

function readSpot<P extends SpotPoint>(
  value: unknown,
  readOne: (point: unknown) => P | null,
): SpotPatch<P> | null {
  const { shape, target, tolerance, color, points } = Object(value) as Partial<
    Record<keyof SpotPatch, unknown>
  >;
  const known = readColor(target);
  const places = listOf(points, readOne);
  if (shape !== 'spot' || known === null || places.length === 0) return null;
  return {
    shape,
    target: known,
    tolerance: readTolerance(tolerance),
    color: readColor(color),
    points: places,
  };
}

export function readTolerance(value: unknown): number {
  const { min, max, usual } = TOLERANCE;
  return typeof value === 'number' && value >= min && value <= max ? value : usual;
}

function readPlaced<T>(value: unknown, readOne: (value: unknown) => T | null): (T & Placed) | null {
  const { part } = Object(value) as Partial<Record<keyof Placed, unknown>>;
  const known = readOne(value);
  return known !== null && isCount(part) ? { ...known, part } : null;
}

export function readPoint(value: unknown): SpotPoint | null {
  const { frame, x, y } = Object(value) as Partial<Record<keyof SpotPoint, unknown>>;
  return isCount(frame) && frame >= 1 && isShare(x) && isShare(y) ? { frame, x, y } : null;
}

function readSpan(value: unknown): Span | null {
  const { first, last } = Object(value) as Partial<Record<keyof Span, unknown>>;
  return isCount(first) && isCount(last) && first >= 1 && last >= first ? { first, last } : null;
}

function isShare(value: unknown): value is number {
  return typeof value === 'number' && value >= 0 && value <= 1;
}

function isCount(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}
