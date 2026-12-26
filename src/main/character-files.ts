import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Character } from '../shared/character.ts';
import { classifyActions, parseCharacterConfig } from './character-config.ts';

const VIDEO_EXTENSION = '.webm';

export interface InstalledCharacter extends Character {
  /** File path of each action's video. */
  videos: ReadonlyMap<string, string>;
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
  return {
    id,
    name: config.name ?? id,
    actions: classifyActions(config, [...videos.keys()]),
    videos,
  };
}
