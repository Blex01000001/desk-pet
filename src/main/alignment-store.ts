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
    // Most characters were never aligned.
    const text = await readFile(this.#path(character), 'utf8').catch(() => '');
    return parseAlignment(text, character);
  }

  async save(character: InstalledCharacter, alignment: Alignment): Promise<void> {
    const stored = await toStored(character, alignment);
    mkdirSync(this.#root, { recursive: true });
    saveJson(this.#path(character), stored);
  }

  /** Returns the alignment as the text of a file for a character pack. */
  async export(character: InstalledCharacter): Promise<string> {
    const stored = await toStored(character, await this.load(character));
    return `${JSON.stringify(stored, null, 2)}\n`;
  }

  /** Replaces the alignment with the one from a character pack. */
  async import(character: InstalledCharacter, text: string): Promise<void> {
    await this.save(character, await parseAlignment(text, character));
  }

  // Character ids are safe file names, and may be imported again in another case.
  #path({ id }: InstalledCharacter): string {
    return path.join(this.#root, `${id.toLowerCase()}.json`);
  }
}

/** Reads what fits the videos of `character`. Anything damaged counts as absent. */
async function parseAlignment(text: string, character: InstalledCharacter): Promise<Alignment> {
  let stored: { reference?: unknown; placements?: unknown } | null = null;
  try {
    stored = JSON.parse(text);
  } catch {
    // Handled like an empty file.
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

async function toStored(
  character: InstalledCharacter,
  { reference, placements }: Alignment,
): Promise<{ reference: string | null; placements: StoredPlacement[] }> {
  const stored: StoredPlacement[] = [];
  for (const [action, placement] of placements) {
    const bytes = await videoBytes(character, action);
    if (bytes !== null && !isUnchanged(placement)) stored.push({ action, bytes, ...placement });
  }
  return { reference, placements: stored };
}

async function videoBytes(character: InstalledCharacter, action: string): Promise<number | null> {
  const video = character.videos.get(action);
  if (video === undefined) return null;
  return stat(video).then(
    ({ size }) => size,
    () => null,
  );
}
