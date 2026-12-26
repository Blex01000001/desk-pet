import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Character } from '../shared/character.ts';
import { categorizeActions, type ActionCategory } from './action-categories.ts';
import { classifyActions, parseCharacterConfig } from './character-config.ts';

export const VIDEO_EXTENSION = '.webm';
export const MAX_VIDEO_SIZE = 64 * 1024 * 1024;
export const MAX_VIDEOS = 300;

const WEBM_SIGNATURE = Buffer.from([0x1a, 0x45, 0xdf, 0xa3]);

export interface InstalledCharacter extends Character {
  /** File path of each action's video. */
  videos: ReadonlyMap<string, string>;
  /** Every action once, as the menu groups them. */
  categories: readonly ActionCategory[];
}

/** Tells whether a file that begins with `start` could be a WebM video. */
export function startsLikeWebm(start: Buffer): boolean {
  return start.subarray(0, WEBM_SIGNATURE.length).equals(WEBM_SIGNATURE);
}

/** Finds an action by name. Windows does not tell upper and lower case apart. */
export function findAction(character: InstalledCharacter, name: string): string | undefined {
  return [...character.videos.keys()].find(
    (action) => action.toLowerCase() === name.toLowerCase(),
  );
}

/** Loads the character `id` from the folder that holds its config file. */
export async function loadCharacter(
  directory: string,
  id: string,
): Promise<InstalledCharacter> {
  const animationDirectory = path.join(directory, `${id}-animation`);
  const entries = await readdir(animationDirectory, { withFileTypes: true });
  const videos = new Map(
    entries
      .filter((entry) => entry.isFile() && entry.name.endsWith(VIDEO_EXTENSION))
      .map((entry) => [
        entry.name.slice(0, -VIDEO_EXTENSION.length),
        path.join(animationDirectory, entry.name),
      ]),
  );
  if (videos.size === 0) throw new Error(`The character "${id}" has no animations.`);

  const config = parseCharacterConfig(
    await readFile(path.join(directory, `${id}-config.json`), 'utf8'),
  );
  const names = [...videos.keys()];
  const actions = classifyActions(config, names);
  return {
    id,
    name: config.name ?? id,
    actions,
    videos,
    categories: categorizeActions(names, actions, config.groups),
  };
}
