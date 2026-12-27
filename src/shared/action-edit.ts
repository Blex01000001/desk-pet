import { readAdjustment, readFrames, type Adjustment, type FrameAdjustment } from './adjustment.ts';
import { readPlacedPatches, type PlacedPatch } from './patch.ts';

/** What an action was made from, so that it can be made again with other settings. */
export interface ActionEdit {
  /** The settings of all frames that have none of their own. */
  adjustment: Adjustment;
  /** Areas that were covered. Frames are counted in the video or in the whole folder. */
  patches: PlacedPatch[];
  source: ActionSource;
}

export type ActionSource =
  | {
      kind: 'video';
      /** Path of the green-screen video. */
      file: string;
      frames: FrameAdjustment[];
    }
  | {
      kind: 'pictures';
      /** Pictures per second. */
      rate: number;
      /** In the order they are shown. A folder can be there more than once. */
      parts: EditedPart[];
    };

/** The pictures from `first` to `last` of a folder, which count from 1. */
export interface EditedPart {
  /** Path of the folder. */
  folder: string;
  first: number;
  last: number;
  /** Counted in the whole folder. */
  frames: FrameAdjustment[];
}

/** Reads what was saved. Returns null when it is damaged. */
export function readActionEdit(value: unknown): ActionEdit | null {
  const { adjustment, patches, source, range, frames } = Object(value) as Record<string, unknown>;
  const known =
    typeof source === 'string' ? readOldSource(source, range, frames) : readSource(source);
  return (
    known && {
      adjustment: readAdjustment(adjustment),
      patches: readPlacedPatches(patches),
      source: known,
    }
  );
}

function readSource(value: unknown): ActionSource | null {
  const { kind, file, frames, rate, parts } = Object(value) as Record<string, unknown>;
  if (kind === 'video') {
    return typeof file === 'string' ? { kind, file, frames: readFrames(frames) } : null;
  }
  if (kind !== 'pictures' || typeof rate !== 'number' || !Array.isArray(parts)) return null;
  const known = parts.map(readPart).filter((part) => part !== null);
  return known.length === 0 || known.length < parts.length ? null : { kind, rate, parts: known };
}

/** Whether the numbers fit the pictures is up to `selectPart`. */
function readPart(value: unknown): EditedPart | null {
  const { folder, first, last, frames } = Object(value) as Record<string, unknown>;
  if (typeof folder !== 'string' || typeof first !== 'number' || typeof last !== 'number') {
    return null;
  }
  return { folder, first, last, frames: readFrames(frames) };
}

/** Earlier versions knew one folder only, with its numbers in `range`. */
function readOldSource(source: string, range: unknown, frames: unknown): ActionSource | null {
  if (range === null) return { kind: 'video', file: source, frames: readFrames(frames) };
  const { rate, ...part } = Object(range) as Record<string, unknown>;
  return readSource({ kind: 'pictures', rate, parts: [{ ...part, folder: source, frames }] });
}
