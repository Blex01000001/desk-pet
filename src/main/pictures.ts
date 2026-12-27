import { readdir } from 'node:fs/promises';
import path from 'node:path';
import type { PictureRange } from '../shared/add-action-bridge.ts';
import { ImportError } from './import-error.ts';

/** Pictures that are shown one after the other, as a video would. */
export interface PictureSequence {
  /** What to call it while it is worked on. */
  name: string;
  /** Paths in the order they are shown. */
  files: readonly string[];
  /** The place of the first one among all pictures of the folder, counted from 1. */
  first: number;
  /** Pictures per second. */
  rate: number;
}

const byNumber = new Intl.Collator('en', { numeric: true });

export function isPicture(filePath: string): boolean {
  return path.extname(filePath).toLowerCase() === '.png';
}

/** Lists all pictures in `folder`, ordered by the numbers in their names. */
export async function listPictures(folder: string): Promise<string[]> {
  const entries = await readdir(folder, { withFileTypes: true });
  const names = entries.filter((entry) => entry.isFile() && isPicture(entry.name));
  if (names.length < 2) {
    throw new ImportError('這個資料夾裡只有一張 PNG。請把同一個動作的圖片放在同一個資料夾。');
  }
  return names
    .map(({ name }) => name)
    .sort(byNumber.compare)
    .map((name) => path.join(folder, name));
}

/** Takes the pictures from `first` to `last`, which count from 1. Null when there are none. */
export function selectPictures(
  files: readonly string[],
  { first, last, rate }: PictureRange,
): PictureSequence | null {
  const isValid =
    [first, last, rate].every(Number.isInteger) &&
    first >= 1 &&
    first < last &&
    last <= files.length &&
    rate >= 1 &&
    rate <= 60;
  if (!isValid) return null;
  const name = path.basename(path.dirname(files[0]!));
  return { name, files: files.slice(first - 1, last), first, rate };
}
