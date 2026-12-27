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

/** The part of the videos of a character that the background-removal tool keeps, in pixels. */
export interface Crop extends Size {
  /** The size of a whole video. */
  source: Size;
  x: number;
  y: number;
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

/**
 * Returns the placement that shows a whole video as if only `crop` of it were
 * there. Returns null when the scale is out of range.
 */
export function placeCropped({ source, x, y, width, height }: Crop): Placement | null {
  // Shares of the height of the window, whose shape is the same at every size.
  const window = { width: 16 / 9, height: 1 };
  const fit = (video: Size): number =>
    Math.min(window.width / video.width, window.height / video.height);
  const shown = fit({ width, height });
  const scale = shown / fit(source);
  if (scale < MIN_SCALE || scale > MAX_SCALE) return null;
  return {
    // From the middle of the crop to the one of the video, and the same for the bottom edges.
    x: (source.width / 2 - (x + width / 2)) * shown,
    y: (source.height - (y + height)) * shown,
    scale,
    mirrored: false,
  };
}

/** Returns the placement for the same place once the video is turned around. */
export function turn(placement: Placement): Placement {
  // Without an offset, this must not become -0.
  return { ...placement, x: 0 - placement.x, mirrored: !placement.mirrored };
}

/**
 * Keeps what a person changed when the video of an action is replaced by one
 * with another usual placement.
 */
export function changeUsual(placement: Placement, from: Placement, to: Placement): Placement {
  const { mirrored } = placement;
  const [before, after] = mirrored ? [turn(from), turn(to)] : [from, to];
  const scale = placement.scale / before.scale;
  return limitPlacement({
    x: placement.x - before.x * scale + after.x * scale,
    y: placement.y - before.y * scale + after.y * scale,
    scale: scale * after.scale,
    mirrored,
  });
}

export function isSamePlacement(one: Placement, other: Placement): boolean {
  return (
    one.x === other.x &&
    one.y === other.y &&
    one.scale === other.scale &&
    one.mirrored === other.mirrored
  );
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
