import { limitPlacement, UNCHANGED, type Placement } from '../../shared/placement.ts';

/** The outline of a character in a window-sized picture. */
export interface Outline {
  width: number;
  height: number;
  /** One byte per pixel, 1 for the character and 0 for the rest. */
  pixels: Uint8Array;
  // Edges are in pixels. The right and bottom ones are just outside.
  left: number;
  right: number;
  top: number;
  bottom: number;
  area: number;
  centerX: number;
}

export interface Match {
  placement: Placement;
  /** False when the poses differ too much to be sure, so a person should look. */
  isSure: boolean;
}

interface Fit {
  placement: Placement;
  /** The shared part of both outlines, from 0 to 1. */
  overlap: number;
}

// Leaves out soft shadows and glows.
const MIN_BODY_ALPHA = 128;
// Smaller separate parts, such as sparkles or specks, are not the character.
const MIN_PART_SHARE = 0.2;
const MIN_BODY_PIXELS = 50;

const SURE_OVERLAP = 0.8;
// An action that starts this far off the ground may well start with a jump.
const SURE_DISTANCE = 0.15;
// The height is the best measure, so another one has to be clearly better.
const CLEARLY_BETTER = 0.02;
const SEARCH_SHARE = 0.2;
const COARSE_STEP = 4;

/** Finds the character in RGBA pixels. Returns null when nothing is visible. */
export function findOutline(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): Outline | null {
  const visible = new Uint8Array(width * height);
  for (let i = 0; i < visible.length; i++) {
    if (rgba[i * 4 + 3]! >= MIN_BODY_ALPHA) visible[i] = 1;
  }
  const parts = findParts(visible, width);
  const largest = parts.reduce((most, part) => Math.max(most, part.length), 0);
  if (largest < MIN_BODY_PIXELS) return null;

  const pixels = new Uint8Array(width * height);
  let [left, right, top, bottom, area, sumX] = [width, 0, height, 0, 0, 0];
  for (const part of parts) {
    if (part.length < largest * MIN_PART_SHARE) continue;
    for (const index of part) {
      const x = index % width;
      const y = (index - x) / width;
      pixels[index] = 1;
      left = Math.min(left, x);
      right = Math.max(right, x + 1);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y + 1);
      area++;
      sumX += x + 0.5;
    }
  }
  return { width, height, pixels, left, right, top, bottom, area, centerX: sumX / area };
}

/** Returns the outline as seen in a mirror. */
export function mirrorOutline(outline: Outline): Outline {
  const { width, height, left, right, centerX } = outline;
  const pixels = new Uint8Array(outline.pixels.length);
  for (let start = 0; start < width * height; start += width) {
    pixels.set(outline.pixels.slice(start, start + width).reverse(), start);
  }
  return {
    ...outline,
    pixels,
    left: width - right,
    right: width - left,
    centerX: width - centerX,
  };
}

/**
 * Finds the placement that puts `moving` onto `reference`: the same size, feet
 * at the same height and the bodies on top of each other. When the poses are
 * too different to compare sizes, `usualScale` is used, unless `isUpright`
 * tells that the character stands at its full height.
 */
export function matchOutline(
  reference: Outline,
  moving: Outline,
  isUpright: boolean,
  usualScale = 1,
): Match {
  const byHeight = (reference.bottom - reference.top) / (moving.bottom - moving.top);
  const byWidth = (reference.right - reference.left) / (moving.right - moving.left);
  const byArea = Math.sqrt(reference.area / moving.area);

  let best = fitAtScale(reference, moving, byHeight);
  for (const scale of [usualScale, byArea, byWidth]) {
    const fit = fitAtScale(reference, moving, scale);
    if (fit.overlap > best.overlap + CLEARLY_BETTER) best = fit;
  }
  const isSamePose = best.overlap >= SURE_OVERLAP;
  if (!isSamePose) best = fitAtScale(reference, moving, isUpright ? byHeight : usualScale);
  const { placement } = best;
  return { placement, isSure: isSamePose && Math.abs(placement.y) <= SURE_DISTANCE };
}

/**
 * Returns the placement that has the effect of `inner` followed by `outer`.
 * Mirroring is not combined: it comes before both and stays as in `inner`.
 */
export function combine(outer: Placement, inner: Placement): Placement {
  return limitPlacement({
    x: outer.x + inner.x * outer.scale,
    y: outer.y + inner.y * outer.scale,
    scale: outer.scale * inner.scale,
    mirrored: inner.mirrored,
  });
}

/** Tells whether a part of the character lies outside the window once placed. */
export function isCutOff(outline: Outline, { x, y, scale }: Placement): boolean {
  const { width, height } = outline;
  const tolerance = height / 200;
  const placedX = (value: number): number => width / 2 + (value - width / 2) * scale + x * height;
  const placedY = (value: number): number => height + (value - height) * scale + y * height;
  return (
    placedX(outline.left) < -tolerance ||
    placedX(outline.right) > width + tolerance ||
    placedY(outline.top) < -tolerance ||
    placedY(outline.bottom) > height + tolerance
  );
}

/** Puts the feet together, then finds the sideways position with the most overlap. */
function fitAtScale(reference: Outline, moving: Outline, wantedScale: number): Fit {
  const { width, height } = reference;
  const { scale } = limitPlacement({ ...UNCHANGED, scale: wantedScale });
  const y = (reference.bottom - height - (moving.bottom - height) * scale) / height;
  const fitAt = (shift: number): Fit => {
    const placement = limitPlacement({ ...UNCHANGED, x: shift / height, y, scale });
    return { placement, overlap: overlapOf(reference, moving, placement) };
  };

  let bestShift = Math.round(
    reference.centerX - width / 2 - (moving.centerX - width / 2) * scale,
  );
  let best = fitAt(bestShift);
  const searchAround = (middle: number, step: number, count: number): void => {
    for (let i = -count; i <= count; i++) {
      const fit = fitAt(middle + i * step);
      if (fit.overlap <= best.overlap) continue;
      best = fit;
      bestShift = middle + i * step;
    }
  };
  const reach = (reference.bottom - reference.top) * SEARCH_SHARE;
  searchAround(bestShift, COARSE_STEP, Math.ceil(reach / COARSE_STEP));
  searchAround(bestShift, 1, COARSE_STEP - 1);
  return best;
}

/** Looks at every other pixel in both directions, which is exact enough. */
function overlapOf(reference: Outline, moving: Outline, { x, y, scale }: Placement): number {
  const { width, height } = reference;
  let shared = 0;
  let inReference = 0;
  for (let row = 0; row < height; row += 2) {
    const sourceY = Math.floor(height + (row + 0.5 - height - y * height) / scale);
    for (let column = 0; column < width; column += 2) {
      if (reference.pixels[row * width + column] !== 1) continue;
      inReference++;
      const sourceX = Math.floor(width / 2 + (column + 0.5 - width / 2 - x * height) / scale);
      if (sourceX < 0 || sourceX >= width || sourceY < 0 || sourceY >= height) continue;
      shared += moving.pixels[sourceY * width + sourceX]!;
    }
  }
  const inMoving = (moving.area * scale * scale) / 4;
  return shared / (inReference + inMoving - shared);
}

/** Groups the visible pixels that touch each other. */
function findParts(visible: Uint8Array, width: number): number[][] {
  const remaining = visible.slice();
  const parts: number[][] = [];
  for (let start = 0; start < remaining.length; start++) {
    if (remaining[start] !== 1) continue;
    remaining[start] = 0;
    const part = [start];
    // The list grows while it is read.
    for (const index of part) {
      const x = index % width;
      const neighbors = [index - width, index + width];
      if (x > 0) neighbors.push(index - 1);
      if (x < width - 1) neighbors.push(index + 1);
      for (const neighbor of neighbors) {
        if (remaining[neighbor] !== 1) continue;
        remaining[neighbor] = 0;
        part.push(neighbor);
      }
    }
    parts.push(part);
  }
  return parts;
}
