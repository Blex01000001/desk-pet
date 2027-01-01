import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import type { Character, CharacterActions } from '../shared/character.ts';
import { categorizeActions, type ActionCategory } from './action-categories.ts';
import {
  classifyActions,
  configIn,
  parseCharacterConfig,
  readableName,
  type ConfigMode,
} from './character-config.ts';

export const VIDEO_EXTENSION = '.webm';
export const MAX_VIDEO_SIZE = 64 * 1024 * 1024;
export const MAX_VIDEOS = 300;

const WEBM_SIGNATURE = Buffer.from([0x1a, 0x45, 0xdf, 0xa3]);

/** What a pet does in a mode, and how its menu groups the actions then. */
export interface CharacterMode {
  id: string;
  name: string;
  actions: CharacterActions;
  categories: readonly ActionCategory[];
  /** What is set for this mode alone. */
  own: ConfigMode;
}

export interface InstalledCharacter extends Character {
  /** File path of each action's video. */
  videos: ReadonlyMap<string, string>;
  /** Every action once, as the menu groups them. */
  categories: readonly ActionCategory[];
  /** What people can choose instead of the actions and categories above. */
  modes: readonly CharacterMode[];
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

interface VideoFile {
  action: string;
  path: string;
  /** The folder inside the animation folder. Null for a video that is in none. */
  folder: string | null;
}

/** Finds the videos in the animation folder and in the folders directly inside it. */
async function findVideos(directory: string): Promise<VideoFile[]> {
  const videosIn = async (folder: string | null): Promise<VideoFile[]> => {
    const parent = path.join(directory, folder ?? '');
    return (await readdir(parent, { withFileTypes: true }))
      .filter((entry) => entry.isFile() && entry.name.endsWith(VIDEO_EXTENSION))
      .map(({ name }) => ({
        action: name.slice(0, -VIDEO_EXTENSION.length),
        path: path.join(parent, name),
        folder,
      }));
  };
  const folders = (await readdir(directory, { withFileTypes: true })).filter((entry) =>
    entry.isDirectory(),
  );
  const found = await Promise.all([null, ...folders.map(({ name }) => name)].map(videosIn));

  // Actions are known by name, so a second video with the same name is left out.
  const seen = new Set<string>();
  return found.flat().filter((video) => {
    const key = video.action.toLowerCase();
    if (seen.has(key)) console.warn(`Ignored "${video.path}", because its name is taken.`);
    return !seen.has(key) && seen.add(key);
  });
}

/** Loads the character `id` from the folder that holds its config file. */
export async function loadCharacter(
  directory: string,
  id: string,
): Promise<InstalledCharacter> {
  const animationDirectory = path.join(directory, `${id}-animation`);
  const files = await findVideos(animationDirectory);
  const videos = new Map(files.map((video) => [video.action, video.path]));
  if (videos.size === 0) throw new Error(`The character "${id}" has no animations.`);

  const config = parseCharacterConfig(
    await readFile(path.join(directory, `${id}-config.json`), 'utf8'),
  );
  const names = [...videos.keys()];
  const actions = classifyActions(config, names);
  const folders = new Map<string, string>();
  for (const { action, folder } of files) {
    const label = readableName(folder);
    if (label !== null) folders.set(action, label);
  }
  return {
    id,
    name: config.name ?? id,
    actions,
    videos,
    categories: categorizeActions(names, actions, config.groups, folders),
    modes: config.modes.map((mode) => {
      const flights = new Set([...actions.start, ...actions.end].map(({ name }) => name));
      const own = { ...mode, uses: mode.uses.filter(([action]) => !flights.has(action)) };
      const inMode = classifyActions(configIn(config, own), names, actions.rest);
      const labels = new Map([...folders, ...own.categories]);
      return {
        id: mode.id,
        name: mode.name,
        actions: inMode,
        categories: categorizeActions(names, inMode, config.groups, labels),
        own,
      };
    }),
  };
}

/** Returns the size of the video of an action. Null when there is none. */
export async function videoBytes(character: InstalledCharacter, action: string): Promise<number | null> {
  const video = character.videos.get(action);
  if (video === undefined) return null;
  return stat(video).then(
    ({ size }) => size,
    () => null,
  );
}
