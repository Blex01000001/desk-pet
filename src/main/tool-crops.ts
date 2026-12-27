import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Crop } from '../shared/placement.ts';

/** Where the tool keeps what it measured. The second one is there until it measures something. */
const FILES = ['characters.json', path.join('app', 'first-characters.json')];

/**
 * Reads which part of its videos the background-removal tool keeps for a
 * character. Returns null when the tool does not know the character.
 */
export async function readCrop(toolFolder: string, name: string): Promise<Crop | null> {
  for (const file of FILES) {
    try {
      const text = await readFile(path.join(toolFolder, file), 'utf8');
      const characters: unknown = JSON.parse(text.replace(/^\uFEFF/, ''));
      if (!Array.isArray(characters)) return null;
      const known = characters.find((character) => Object(character).name === name);
      return known === undefined ? null : parseCrop(known);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
      console.warn('Could not read the characters of the background-removal tool:', error);
      return null;
    }
  }
  return null;
}

function parseCrop({ source, crop }: { source?: unknown; crop?: unknown }): Crop | null {
  const isList = (value: unknown, length: number): value is number[] =>
    Array.isArray(value) && value.length === length && value.every(Number.isFinite);
  if (!isList(source, 2) || !isList(crop, 4)) return null;
  const [sourceWidth, sourceHeight] = source as [number, number];
  const [x, y, width, height] = crop as [number, number, number, number];
  if (Math.min(sourceWidth, sourceHeight, width, height) <= 0) return null;
  return { source: { width: sourceWidth, height: sourceHeight }, x, y, width, height };
}
