/**
 * Moves and scales the video of an action so that it lines up with the others.
 * The scale is applied around the middle of the bottom edge of the window. The
 * distances are shares of the height of the window, so they fit every size.
 */
export interface Placement {
  /** Positive moves right. */
  x: number;
  /** Positive moves down. */
  y: number;
  scale: number;
  /** Turns the video around, such as a walk that faces left. Done before placing it. */
  mirrored: boolean;
}

export const UNCHANGED: Placement = { x: 0, y: 0, scale: 1, mirrored: false };
export const MAX_DISTANCE = 1;
export const MIN_SCALE = 0.5;
export const MAX_SCALE = 2;
/** How many pixels a window at the original size of a video can be off by rounding. */
const ROUNDING = 3;

/** The alignment of a character. Actions that are not listed are unchanged. */
export interface Alignment {
  /** The action that the others are lined up with. Null until one is chosen. */
  reference: string | null;
  placements: [action: string, placement: Placement][];
}

interface Size {
  width: number;
  height: number;
}

/**
 * Returns where to draw a video in a window: fitted, on the bottom edge, then
 * placed. Mirroring turns the video around within this area.
 */
export function placeVideo(
  window: Size,
  video: Size,
  { x, y, scale }: Placement,
): Size & { x: number; y: number } {
  const fitted = Math.min(window.width / video.width, window.height / video.height) * scale;
  const width = video.width * fitted;
  const height = video.height * fitted;
  return {
    x: (window.width - width) / 2 + x * window.height,
    y: window.height - height + y * window.height,
    width,
    height,
  };
}

/**
 * Like `placeVideo`, but a video that comes out at almost its original size is
 * drawn pixel by pixel, which keeps it sharp.
 */
export function placeSharply(
  window: Size,
  video: Size,
  placement: Placement,
): Size & { x: number; y: number } {
  const placed = placeVideo(window, video, placement);
  const wider = placed.width - video.width;
  const higher = placed.height - video.height;
  if (Math.abs(wider) > ROUNDING || Math.abs(higher) > ROUNDING) return placed;
  // The feet stay where they are.
  return {
    x: Math.round(placed.x + wider / 2),
    y: Math.round(placed.y + higher),
    width: video.width,
    height: video.height,
  };
}

export function isUnchanged({ x, y, scale, mirrored }: Placement): boolean {
  return x === 0 && y === 0 && scale === 1 && !mirrored;
}

/** Brings a placement into the range that can be saved. */
export function limitPlacement({ x, y, scale, mirrored }: Placement): Placement {
  return {
    x: clamp(x, -MAX_DISTANCE, MAX_DISTANCE),
    y: clamp(y, -MAX_DISTANCE, MAX_DISTANCE),
    scale: clamp(scale, MIN_SCALE, MAX_SCALE),
    mirrored,
  };
}

/** Reads a placement from outside the program. Returns null when it is not usable. */
export function readPlacement(value: unknown): Placement | null {
  const { x, y, scale, mirrored } = (value ?? {}) as Partial<Placement>;
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(scale)) return null;
  return limitPlacement({ x: x!, y: y!, scale: scale!, mirrored: mirrored === true });
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}
