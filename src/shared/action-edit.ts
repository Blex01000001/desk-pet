import type { PictureRange } from './add-action-bridge.ts';
import { readKeying, type Keying } from './adjustment.ts';

/**
 * What an action was made from, so that it can be made again with other settings.
 * Its frames are counted in the whole video or folder.
 */
export interface ActionEdit extends Keying {
  /** Path of the green-screen video, or of the folder with the pictures. */
  source: string;
  /** The pictures that were used. Null for a video. */
  range: PictureRange | null;
}

/** Reads what was saved. Returns null when it is damaged. */
export function readActionEdit(value: unknown): ActionEdit | null {
  const { source, range } = Object(value) as Partial<Record<keyof ActionEdit, unknown>>;
  if (typeof source !== 'string') return null;
  const pictures = readRange(range);
  if (pictures === null && range !== null) return null;
  return { source, range: pictures, ...readKeying(value) };
}

/** Whether the numbers fit the pictures is up to `selectPictures`. */
export function readRange(value: unknown): PictureRange | null {
  const { first, last, rate } = Object(value) as Partial<Record<keyof PictureRange, unknown>>;
  if (typeof first !== 'number' || typeof last !== 'number' || typeof rate !== 'number') {
    return null;
  }
  return { first, last, rate };
}
