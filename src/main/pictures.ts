import { readdir } from 'node:fs/promises';
import path from 'node:path';
import type { FrameAdjustment } from '../shared/adjustment.ts';
import type { Patch, PlacedPatch, PlacedSpan, Span } from '../shared/patch.ts';
import { ImportError } from './import-error.ts';
import { texts } from './texts.ts';

export interface PictureFolder {
  path: string;
  /** Paths of all pictures in order. */
  files: readonly string[];
}

/** Pictures of one folder that follow each other. */
export interface PicturePart {
  /** Path of the folder. */
  folder: string;
  /** Paths of the pictures that are used, in order. */
  files: readonly string[];
  /** The place of the first one among all pictures of the folder, counted from 1. */
  first: number;
}

/** Pictures that are shown one after the other, as a video would. */
export interface PictureSequence {
  parts: readonly PicturePart[];
  /** Pictures per second. */
  rate: number;
}

const byNumber = new Intl.Collator('en', { numeric: true });

export function isPicture(filePath: string): boolean {
  return path.extname(filePath).toLowerCase() === '.png';
}

/** Lists all pictures in `folder`, ordered by the numbers in their names. */
export async function listPictures(folder: string): Promise<PictureFolder> {
  const entries = await readdir(folder, { withFileTypes: true });
  const names = entries.filter((entry) => entry.isFile() && isPicture(entry.name));
  if (names.length === 0) {
    throw new ImportError(texts.errors.noPictures(path.basename(folder)));
  }
  const files = names
    .map(({ name }) => name)
    .sort(byNumber.compare)
    .map((name) => path.join(folder, name));
  return { path: folder, files };
}

/** Orders paths of folders by the numbers in their names. */
export function sortFolders(folders: readonly string[]): string[] {
  return [...folders].sort((a, b) => byNumber.compare(path.basename(a), path.basename(b)));
}

/** Takes the pictures from `first` to `last`, which count from 1. Null when there are none. */
export function selectPart(
  folder: PictureFolder,
  first: number,
  last: number,
): PicturePart | null {
  const isValid =
    [first, last].every(Number.isInteger) &&
    first >= 1 &&
    first <= last &&
    last <= folder.files.length;
  if (!isValid) return null;
  return { folder: folder.path, files: folder.files.slice(first - 1, last), first };
}

/** Joins the parts. Null when that makes no video. */
export function joinParts(
  parts: readonly (PicturePart | null)[],
  rate: number,
): PictureSequence | null {
  const known = parts.filter((part) => part !== null);
  if (known.length < parts.length || !Number.isInteger(rate) || rate < 1 || rate > 60) return null;
  const sequence = { parts: known, rate };
  return filesOf(sequence).length < 2 ? null : sequence;
}

export function filesOf({ parts }: PictureSequence): string[] {
  return parts.flatMap(({ files }) => files);
}

/** The names of the folders, for a title. */
export function nameOf({ parts }: PictureSequence): string {
  return parts.map(({ folder }) => path.basename(folder)).join(' ＋ ');
}

/**
 * Counts frames in the whole sequence. `framesOfParts` counts those of each part in
 * its folder. Frames that are not used are left out.
 */
export function joinFrames(
  { parts }: PictureSequence,
  framesOfParts: readonly (readonly FrameAdjustment[])[],
): FrameAdjustment[] {
  let before = 0;
  return parts.flatMap(({ files, first }, index) => {
    const start = before;
    before += files.length;
    return (framesOfParts[index] ?? [])
      .map(({ frame, adjustment }) => ({ frame: frame - first + 1, adjustment }))
      .filter(({ frame }) => frame >= 1 && frame <= files.length)
      .map(({ frame, adjustment }) => ({ frame: frame + start, adjustment }));
  });
}

/** The opposite of `joinFrames`. */
export function splitFrames(
  { parts }: PictureSequence,
  frames: readonly FrameAdjustment[],
): FrameAdjustment[][] {
  let before = 0;
  return parts.map(({ files, first }) => {
    const start = before;
    before += files.length;
    return frames
      .filter(({ frame }) => frame > start && frame <= before)
      .map(({ frame, adjustment }) => ({ frame: frame - start + first - 1, adjustment }));
  });
}

/**
 * Counts the frames of patches in the whole sequence. `places` has the number by which
 * the patches know the folder of each part. Patches without any frame are left out.
 */
export function joinPatches(
  { parts }: PictureSequence,
  patches: readonly PlacedPatch[],
  places: readonly number[] = parts.map((_, index) => index),
): Patch[] {
  return patches.flatMap((patch): Patch[] => {
    if (patch.shape === 'spot') {
      const points = joinFramed(parts, patch.points, places);
      return points.length === 0 ? [] : [{ ...patch, points }];
    }
    if (patch.shape === 'brush') {
      const strokes = joinFramed(parts, patch.strokes, places);
      return strokes.length === 0 ? [] : [{ ...patch, strokes }];
    }
    if (patch.spans === null) return [{ ...patch, spans: null }];
    const spans: Span[] = [];
    let before = 0;
    parts.forEach(({ files, first: start }, index) => {
      const own = patch.spans!.filter(({ part }) => part === places[index]);
      for (const { first, last } of own.sort((a, b) => a.first - b.first)) {
        const from = Math.max(first - start + 1, 1) + before;
        const to = Math.min(last - start + 1, files.length) + before;
        if (from > to) continue;
        const previous = spans.at(-1);
        if (previous !== undefined && from <= previous.last + 1) {
          previous.last = Math.max(previous.last, to);
        } else spans.push({ first: from, last: to });
      }
      before += files.length;
    });
    return spans.length === 0 ? [] : [{ ...patch, spans }];
  });
}

/** The opposite of `joinPatches`. */
export function splitPatches(
  { parts }: PictureSequence,
  patches: readonly Patch[],
  places: readonly number[] = parts.map((_, index) => index),
): PlacedPatch[] {
  return patches.flatMap((patch): PlacedPatch[] => {
    if (patch.shape === 'spot') {
      const points = splitFramed(parts, patch.points, places);
      return points.length === 0 ? [] : [{ ...patch, points }];
    }
    if (patch.shape === 'brush') {
      const strokes = splitFramed(parts, patch.strokes, places);
      return strokes.length === 0 ? [] : [{ ...patch, strokes }];
    }
    if (patch.spans === null) return [{ ...patch, spans: null }];
    let before = 0;
    const spans = parts.flatMap(({ files, first: start }, index): PlacedSpan[] => {
      const offset = before;
      before += files.length;
      return patch.spans!
        .map(({ first, last }) => ({
          part: places[index]!,
          first: Math.max(first - offset, 1) + start - 1,
          last: Math.min(last - offset, files.length) + start - 1,
        }))
        .filter(({ first, last }) => first <= last);
    });
    return spans.length === 0 ? [] : [{ ...patch, spans }];
  });
}

/** Moves what belongs to single frames to the frames of the whole video. */
function joinFramed<T extends { frame: number }>(
  parts: readonly PicturePart[],
  framed: readonly (T & { part: number })[],
  places: readonly number[],
): Omit<T & { part: number }, 'part'>[] {
  let before = 0;
  return parts.flatMap(({ files, first }, index) => {
    const offset = before - first + 1;
    before += files.length;
    return framed
      .filter(({ part, frame }) => {
        return part === places[index] && frame >= first && frame < first + files.length;
      })
      .map(({ part: _, ...rest }) => ({ ...rest, frame: rest.frame + offset }))
      .sort((a, b) => a.frame - b.frame);
  });
}

function splitFramed<T extends { frame: number }>(
  parts: readonly PicturePart[],
  framed: readonly T[],
  places: readonly number[],
): (T & { part: number })[] {
  let before = 0;
  return parts.flatMap(({ files, first }, index) => {
    const start = before;
    before += files.length;
    return framed
      .filter(({ frame }) => frame > start && frame <= start + files.length)
      .map((one) => ({ ...one, part: places[index]!, frame: one.frame - start + first - 1 }));
  });
}
