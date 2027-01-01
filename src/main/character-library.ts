import { randomBytes } from 'node:crypto';
import { mkdir, open, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { ActionUse } from '../shared/action-use.ts';
import type { ActionChanges } from '../shared/manage-bridge.ts';
import { isSameModeName, MAX_MODES } from '../shared/mode.ts';
import {
  addMode,
  readableName,
  removeAction,
  removeMode,
  renameAction,
  renameMode,
  setActionUse,
  setActionWeight,
  setFlight,
  setInMode,
} from './character-config.ts';
import {
  findAction,
  loadCharacter,
  MAX_VIDEO_SIZE,
  MAX_VIDEOS,
  startsLikeWebm,
  VIDEO_EXTENSION,
  type InstalledCharacter,
} from './character-files.ts';
import { ALIGNMENT_SUFFIX, MAX_ZIP_SIZE, withCharacterZip } from './character-zip.ts';
import { ImportError } from './import-error.ts';
import { isCharacterId, isUsableName } from './names.ts';
import { texts } from './texts.ts';
import { ZipWriter } from './zip-writer.ts';

/** Marks the folders made by an import, which a later import may replace. */
const MARKER = 'imported.json';
// Neither prefix can start a character id.
const INCOMING_PREFIX = '.incoming-';
const REPLACED_PREFIX = '.replaced-';
/** The action that a new character starts with. */
export const FIRST_ACTION = 'idle';

export interface ImportedCharacter {
  character: InstalledCharacter;
  /** The text of the pack's alignment file, not checked. Null when it has none. */
  alignment: string | null;
}

/** The imported characters, each in a folder named after its id. */
export class CharacterLibrary {
  readonly #root: string;
  readonly #builtInIds: ReadonlySet<string>;

  constructor(root: string, builtInIds: readonly string[]) {
    this.#root = root;
    this.#builtInIds = new Set(builtInIds.map((id) => id.toLowerCase()));
  }

  /** Cleans up after an import that was cut off, such as by a power failure. */
  async recover(): Promise<void> {
    const names = await this.#folders();
    for (const name of names) {
      const folder = path.join(this.#root, name);
      if (name.startsWith(INCOMING_PREFIX)) await remove(folder);
      if (!name.startsWith(REPLACED_PREFIX)) continue;
      const id = name.slice(REPLACED_PREFIX.length);
      if (names.some((other) => other.toLowerCase() === id.toLowerCase())) await remove(folder);
      else await rename(folder, path.join(this.#root, id));
    }
  }

  /** Loads every character that can be read. */
  async list(): Promise<InstalledCharacter[]> {
    const ids = (await this.#folders()).filter(
      (name) => isCharacterId(name) && !this.#builtInIds.has(name.toLowerCase()),
    );
    const loaded = await Promise.all(ids.map((id) => this.load(id)));
    return loaded.filter((character) => character !== null);
  }

  /** Returns null when the character is missing or damaged. */
  async load(id: string): Promise<InstalledCharacter | null> {
    if (!isCharacterId(id)) return null;
    try {
      return await loadCharacter(path.join(this.#root, id), id);
    } catch (error) {
      console.warn(`Could not load the character "${id}":`, error);
      return null;
    }
  }

  /** The folder that holds the videos of an imported character. */
  animationFolder(id: string): string {
    return path.join(this.#root, id, `${id}-animation`);
  }

  /**
   * Imports a zip and returns what it holds. A character with the same id
   * is replaced as a whole, or left as it was when anything goes wrong.
   */
  async import(zipPath: string): Promise<ImportedCharacter> {
    return withCharacterZip(zipPath, async (zip) => {
      if (this.#builtInIds.has(zip.id.toLowerCase())) {
        throw new ImportError(texts.errors.defaultId(zip.id));
      }
      const existing = await this.#findExisting(zip.id);

      await mkdir(this.#root, { recursive: true });
      // In the same folder, so that moving it into place never copies files.
      const incoming = path.join(this.#root, `${INCOMING_PREFIX}${zip.id}`);
      await remove(incoming);
      try {
        const animations = path.join(incoming, `${zip.id}-animation`);
        await mkdir(animations, { recursive: true });
        for (const { action, folder } of zip.videos) {
          const parent = path.join(animations, folder ?? '');
          await mkdir(parent, { recursive: true });
          await writeFile(path.join(parent, `${action}.webm`), await zip.readVideo(action));
        }
        await writeFile(path.join(incoming, `${zip.id}-config.json`), zip.config);
        await writeFile(path.join(incoming, MARKER), '{}\n');
        await loadCharacter(incoming, zip.id);
        await this.#replace(existing, incoming, zip.id);
      } finally {
        await remove(incoming);
      }
      return {
        character: await loadCharacter(path.join(this.#root, zip.id), zip.id),
        alignment: zip.alignment,
      };
    });
  }

  /** Creates a character whose only action, for now, is the idle `videoPath`. */
  async create(name: string, videoPath: string): Promise<InstalledCharacter> {
    // Importing a pack replaces the character with the same id. The random part
    // keeps characters that different people made from replacing each other.
    const word = name.toLowerCase().match(/[a-z0-9]+/g)?.join('-').slice(0, 40) ?? 'character';
    const id = `${word}-${randomBytes(4).toString('hex')}`;
    const config = { pets: [{ name }], animations: { idle: [FIRST_ACTION] } };

    const incoming = path.join(this.#root, `${INCOMING_PREFIX}${id}`);
    try {
      await mkdir(path.join(incoming, `${id}-animation`), { recursive: true });
      await writeFile(path.join(incoming, `${id}-config.json`), `${JSON.stringify(config, null, 2)}\n`);
      await writeFile(
        path.join(incoming, `${id}-animation`, `${FIRST_ACTION}${VIDEO_EXTENSION}`),
        await readVideo(videoPath),
      );
      await writeFile(path.join(incoming, MARKER), '{}\n');
      await move(incoming, path.join(this.#root, id));
    } finally {
      await remove(incoming);
    }
    return loadCharacter(path.join(this.#root, id), id);
  }

  /**
   * Writes an imported character to a zip that can be imported again. An
   * existing file at `zipPath` is replaced once the new one is complete.
   */
  async export(
    { id, videos }: InstalledCharacter,
    alignment: string,
    zipPath: string,
  ): Promise<void> {
    const sizes = await Promise.all([...videos.values()].map(async (video) => (await stat(video)).size));
    if (sizes.reduce((total, size) => total + size, 0) > MAX_ZIP_SIZE) {
      throw new ImportError(texts.errors.largeExport);
    }
    const incoming = `${zipPath}.tmp`;
    try {
      const file = await open(incoming, 'w');
      try {
        const zip = new ZipWriter(file, new Date());
        const config = `${id}-config.json`;
        await zip.add(config, await readFile(path.join(this.#root, id, config)));
        await zip.add(`${id}${ALIGNMENT_SUFFIX}`, Buffer.from(alignment));
        for (const video of videos.values()) {
          const name = path.relative(path.join(this.#root, id), video);
          await zip.add(name.split(path.sep).join('/'), await readFile(video));
        }
        await zip.finish();
      } finally {
        await file.close();
      }
      // People can put anything into the folder. A backup that cannot be
      // imported would only be noticed when it is needed.
      await withCharacterZip(incoming, async () => {});
      await move(incoming, zipPath);
    } finally {
      await remove(incoming);
    }
  }

  /**
   * Copies a video into an imported character as `action`, replacing the video
   * of an action with that name, and returns the changed character. Without a
   * `use`, the action must exist and is played when it was before. A new action
   * goes into `subfolder`, and one that is replaced stays where it is.
   */
  async addAction(
    id: string,
    action: string,
    use: ActionUse | null,
    videoPath: string,
    subfolder: string | null = null,
  ): Promise<InstalledCharacter> {
    const folder = path.join(this.#root, id);
    const character = await loadCharacter(folder, id);
    if (use === null) findVideo(character, action);
    checkNewAction(character, action, subfolder);
    const video = await readVideo(videoPath);
    const configPath = path.join(folder, `${id}-config.json`);
    const before = await readFile(configPath, 'utf8');
    const config = use === null ? before : setActionUse(before, action, use);

    // Both files are complete before either one is put into place.
    const incomingVideo = path.join(folder, `${INCOMING_PREFIX}video`);
    const incomingConfig = path.join(folder, `${INCOMING_PREFIX}config`);
    try {
      await writeFile(incomingVideo, video);
      await writeFile(incomingConfig, config);
      const target =
        character.videos.get(action) ??
        path.join(this.animationFolder(id), subfolder ?? '', `${action}${VIDEO_EXTENSION}`);
      await mkdir(path.dirname(target), { recursive: true });
      await move(incomingVideo, target);
      await move(incomingConfig, configPath);
    } finally {
      await remove(incomingVideo);
      await remove(incomingConfig);
    }
    return loadCharacter(folder, id);
  }

  /**
   * Renames an action, moves it to another folder or changes when it is played. What
   * is in `mode` changes for that mode alone.
   */
  async editAction(
    id: string,
    action: string,
    { name = action, use, folder, mode, ...flight }: ActionChanges,
  ): Promise<InstalledCharacter> {
    const root = path.join(this.#root, id);
    const character = await loadCharacter(root, id);
    const video = findVideo(character, action);
    if (name !== action) {
      checkName(name, texts.errors.badActionName);
      const taken = findAction(character, name);
      if (taken !== undefined && taken !== action) {
        throw new ImportError(texts.errors.actionTaken(taken));
      }
    }
    if (typeof folder === 'string') checkName(folder, texts.errors.badCategory);
    const parent =
      folder === undefined ? path.dirname(video) : path.join(this.animationFolder(id), folder ?? '');
    const target = path.join(parent, `${name}${VIDEO_EXTENSION}`);
    // The app leaves out a second video with the same name, but it is still there.
    if (target.toLowerCase() !== video.toLowerCase() && (await exists(target))) {
      throw new ImportError(texts.errors.fileTaken);
    }

    const configPath = path.join(root, `${id}-config.json`);
    let config = await readFile(configPath, 'utf8');
    if (name !== action) config = renameAction(config, action, name);
    if (use !== undefined) config = setActionUse(config, name, use);
    config = setFlight(config, name, flight);
    if (mode !== undefined) {
      findMode(character, mode.id);
      config = setInMode(config, mode.id, name, mode);
    }

    const incomingConfig = path.join(root, `${INCOMING_PREFIX}config`);
    try {
      await writeFile(incomingConfig, config);
      await mkdir(parent, { recursive: true });
      await move(video, target);
      try {
        await move(incomingConfig, configPath);
      } catch (error) {
        await move(target, video);
        throw error;
      }
    } finally {
      await remove(incomingConfig);
    }
    return loadCharacter(root, id);
  }

  /**
   * Sets how often an action is picked, only in the mode `modeId` unless that is
   * null. Its video and the others stay as they are.
   */
  async setWeight(
    id: string,
    action: string,
    weight: number,
    modeId: string | null = null,
  ): Promise<InstalledCharacter> {
    return this.#changeConfig(id, (config, character) => {
      findVideo(character, action);
      if (modeId !== null) findMode(character, modeId);
      return setActionWeight(config, action, weight, modeId);
    });
  }

  /** Adds a mode that starts like the mode `copiedId`, or sets nothing if that is null. */
  async addMode(id: string, name: string, copiedId: string | null): Promise<InstalledCharacter> {
    return this.#changeConfig(id, (config, character) => {
      if (character.modes.length >= MAX_MODES) {
        throw new ImportError(texts.errors.tooManyModes(MAX_MODES));
      }
      if (copiedId !== null) findMode(character, copiedId);
      const readable = checkModeName(character, name, null);
      return addMode(config, randomBytes(4).toString('hex'), readable, copiedId);
    });
  }

  async renameMode(id: string, modeId: string, name: string): Promise<InstalledCharacter> {
    return this.#changeConfig(id, (config, character) => {
      findMode(character, modeId);
      return renameMode(config, modeId, checkModeName(character, name, modeId));
    });
  }

  /** Deletes a mode with what it sets. The actions and their videos stay. */
  async deleteMode(id: string, modeId: string): Promise<InstalledCharacter> {
    return this.#changeConfig(id, (config, character) => {
      findMode(character, modeId);
      return removeMode(config, modeId);
    });
  }

  /** Changes only the config file, in one step. */
  async #changeConfig(
    id: string,
    change: (config: string, character: InstalledCharacter) => string,
  ): Promise<InstalledCharacter> {
    const root = path.join(this.#root, id);
    const character = await loadCharacter(root, id);
    const configPath = path.join(root, `${id}-config.json`);
    const config = change(await readFile(configPath, 'utf8'), character);
    const incomingConfig = path.join(root, `${INCOMING_PREFIX}config`);
    try {
      await writeFile(incomingConfig, config);
      await move(incomingConfig, configPath);
    } finally {
      await remove(incomingConfig);
    }
    return loadCharacter(root, id);
  }

  /** Takes an action out of an imported character. `discard` gets rid of its video. */
  async deleteAction(
    id: string,
    action: string,
    discard: (videoPath: string) => Promise<void>,
  ): Promise<InstalledCharacter> {
    const root = path.join(this.#root, id);
    const character = await loadCharacter(root, id);
    const video = findVideo(character, action);
    if (character.videos.size === 1) {
      throw new ImportError(texts.errors.lastAction);
    }
    const configPath = path.join(root, `${id}-config.json`);
    const config = removeAction(await readFile(configPath, 'utf8'), action);

    const incomingConfig = path.join(root, `${INCOMING_PREFIX}config`);
    try {
      await writeFile(incomingConfig, config);
      // Goes first: a config file may list an action that has no video.
      await discard(video);
      await move(incomingConfig, configPath);
    } finally {
      await remove(incomingConfig);
    }
    return loadCharacter(root, id);
  }

  async #replace(existing: string | null, incoming: string, id: string): Promise<void> {
    const target = path.join(this.#root, id);
    if (existing === null) return move(incoming, target);

    const replaced = path.join(this.#root, `${REPLACED_PREFIX}${existing}`);
    await remove(replaced);
    await move(path.join(this.#root, existing), replaced);
    try {
      await move(incoming, target);
    } catch (error) {
      await move(replaced, path.join(this.#root, existing));
      throw error;
    }
    // The import has succeeded. What cannot be deleted now goes at the next start.
    await remove(replaced).catch((error: unknown) => console.warn(error));
  }

  /** Finds the folder of an earlier import, whose id may differ in case. */
  async #findExisting(id: string): Promise<string | null> {
    const existing = (await this.#folders()).find(
      (name) => name.toLowerCase() === id.toLowerCase(),
    );
    if (existing === undefined) return null;
    const marker = await stat(path.join(this.#root, existing, MARKER)).catch(() => null);
    if (marker === null) {
      throw new ImportError(texts.errors.ownCharacter(existing));
    }
    return existing;
  }

  async #folders(): Promise<string[]> {
    try {
      const entries = await readdir(this.#root, { withFileTypes: true });
      return entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw error;
    }
  }
}

function findVideo(character: InstalledCharacter, action: string): string {
  const video = character.videos.get(action);
  if (video === undefined) {
    throw new ImportError(texts.errors.noAction(action));
  }
  return video;
}

function findMode({ modes }: InstalledCharacter, id: string): void {
  if (!modes.some((mode) => mode.id === id)) throw new ImportError(texts.errors.noMode);
}

/** Returns the name as it is shown. Throws when `modeId`, or a new mode, cannot have it. */
function checkModeName(
  { modes }: InstalledCharacter,
  name: string,
  modeId: string | null,
): string {
  const readable = readableName(name);
  if (readable === null) throw new ImportError(texts.errors.emptyModeName);
  const others = modes.filter(({ id }) => id !== modeId).map((mode) => mode.name);
  if ([texts.modes.normal, ...others].some((other) => isSameModeName(other, readable))) {
    throw new ImportError(texts.errors.modeTaken(readable));
  }
  return readable;
}

/** Throws when `action` is new to the character and cannot be added to it. */
export function checkNewAction(
  character: InstalledCharacter,
  action: string,
  folder: string | null,
): void {
  if (findAction(character, action) !== undefined) return;
  if (character.videos.size >= MAX_VIDEOS) {
    throw new ImportError(texts.errors.tooManyActions(MAX_VIDEOS));
  }
  checkName(action, texts.errors.badActionName);
  if (folder !== null) checkName(folder, texts.errors.badCategory);
}

function checkName(name: string, explain: (name: string) => string): void {
  if (!isUsableName(name)) throw new ImportError(explain(name));
}

function exists(target: string): Promise<boolean> {
  return stat(target).then(
    () => true,
    () => false,
  );
}

async function readVideo(videoPath: string): Promise<Buffer> {
  if ((await stat(videoPath)).size > MAX_VIDEO_SIZE) throw new ImportError(texts.errors.largeVideo);
  const video = await readFile(videoPath);
  if (!startsLikeWebm(video)) {
    throw new ImportError(texts.errors.notWebm);
  }
  return video;
}

function remove(target: string): Promise<void> {
  return rm(target, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}

/** Renames a file or folder. Virus scanners on Windows can hold new files for a moment. */
async function move(from: string, to: string): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await rename(from, to);
    } catch (error) {
      const { code } = error as NodeJS.ErrnoException;
      if (attempt === 10 || (code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES')) throw error;
      await delay(100);
    }
  }
}
