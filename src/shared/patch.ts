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
export interface Patch<S extends Span = Span> extends Box {
  shape: 'rectangle' | 'ellipse';
  /** Null for the color of the background, which makes the area transparent. */
  color: Color | null;
  /** The frames it is used for, in order. Null for all of them. */
  spans: S[] | null;
}

/** Frames of one of the folders that a video is made from. */
export interface PlacedSpan extends Span {
  /** The place of the folder in its list, counted from 0. A video is a single one. */
  part: number;
}

/** A patch that stays with its pictures when the folders are arranged in another way. */
export type PlacedPatch = Patch<PlacedSpan>;

export function isUsed({ spans }: Patch, frame: number): boolean {
  return spans === null || spans.some(({ first, last }) => frame >= first && frame <= last);
}

/** Reads what was saved or sent, and leaves out patches that make no sense. */
export function readPatches(value: unknown): Patch[] {
  return read(value, readSpan);
}

export function readPlacedPatches(value: unknown): PlacedPatch[] {
  return read(value, (span) => {
    const { part } = Object(span) as Partial<Record<keyof PlacedSpan, unknown>>;
    const known = readSpan(span);
    return known !== null && isCount(part) ? { ...known, part } : null;
  });
}

function read<S extends Span>(value: unknown, readOne: (span: unknown) => S | null): Patch<S>[] {
  const patches: Patch<S>[] = [];
  for (const entry of Array.isArray(value) ? value : []) {
    const { shape, x, y, width, height, color, spans } = Object(entry) as Partial<
      Record<keyof Patch, unknown>
    >;
    if (shape !== 'rectangle' && shape !== 'ellipse') continue;
    if (!isShare(x) || !isShare(y) || !isShare(width) || !isShare(height)) continue;
    if (width === 0 || height === 0) continue;
    const known = Array.isArray(spans) ? spans.map(readOne).filter((span) => span !== null) : null;
    // Without its frames, it must not cover all of them.
    if (known?.length === 0) continue;
    patches.push({ shape, x, y, width, height, color: readColor(color), spans: known });
  }
  return patches;
}

function readSpan(value: unknown): Span | null {
  const { first, last } = Object(value) as Partial<Record<keyof Span, unknown>>;
  return isCount(first) && isCount(last) && first >= 1 && last >= first ? { first, last } : null;
}

function readColor(value: unknown): Color | null {
  if (!Array.isArray(value) || value.length !== 3) return null;
  const isValid = value.every((part) => isCount(part) && part <= 255);
  return isValid ? (value as unknown as Color) : null;
}

function isShare(value: unknown): value is number {
  return typeof value === 'number' && value >= 0 && value <= 1;
}

function isCount(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}
