import { mkdirSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import {
  isUnchanged,
  readPlacement,
  type Alignment,
  type Placement,
} from '../shared/placement.ts';
import type { InstalledCharacter } from './character-files.ts';
import { saveJson } from './json-file.ts';

interface StoredPlacement extends Placement {
  action: string;
  /** Size of the video file. A placement does not fit a video that was replaced. */
  bytes: number;
}

/**
 * How the actions of each character line up. This is kept apart from the
 * characters, so importing a character again does not lose it.
 */
export class AlignmentStore {
  readonly #root: string;

  constructor(root: string) {
    this.#root = root;
  }

  /** Reads what still fits the videos of `character`. Anything damaged counts as absent. */
  async load(character: InstalledCharacter): Promise<Alignment> {
    let stored: { reference?: unknown; placements?: unknown } | null = null;
    try {
      stored = JSON.parse(await readFile(this.#path(character), 'utf8'));
    } catch {
      // Most characters were never aligned.
    }
    const list = Array.isArray(stored?.placements) ? stored.placements : [];
    const placements: Alignment['placements'] = [];
    for (const entry of list) {
      const { action, bytes } = (entry ?? {}) as Partial<StoredPlacement>;
      const placement = readPlacement(entry);
      if (typeof action !== 'string' || placement === null) continue;
      if (bytes === (await videoBytes(character, action))) placements.push([action, placement]);
    }
    const reference = stored?.reference;
    return {
      reference:
        typeof reference === 'string' && character.videos.has(reference) ? reference : null,
      placements,
    };
  }

  async save(character: InstalledCharacter, { reference, placements }: Alignment): Promise<void> {
    const stored: StoredPlacement[] = [];
    for (const [action, placement] of placements) {
      const bytes = await videoBytes(character, action);
      if (bytes !== null && !isUnchanged(placement)) stored.push({ action, bytes, ...placement });
    }
    mkdirSync(this.#root, { recursive: true });
    saveJson(this.#path(character), { reference, placements: stored });
  }

  // Character ids are safe file names, and may be imported again in another case.
  #path({ id }: InstalledCharacter): string {
    return path.join(this.#root, `${id.toLowerCase()}.json`);
  }
}

async function videoBytes(character: InstalledCharacter, action: string): Promise<number | null> {
  const video = character.videos.get(action);
  if (video === undefined) return null;
  return stat(video).then(
    ({ size }) => size,
    () => null,
  );
}
