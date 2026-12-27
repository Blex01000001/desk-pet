import { mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import {
  changeUsual,
  isSamePlacement,
  placeCropped,
  readPlacement,
  UNCHANGED,
  type Alignment,
  type Crop,
  type Placement,
} from '../shared/placement.ts';
import { videoBytes, type InstalledCharacter } from './character-files.ts';
import { saveJson } from './json-file.ts';
import { readVideoSize } from './video-size.ts';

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
  readonly #findCrop: (character: InstalledCharacter) => Promise<Crop | null>;

  /** `findCrop` tells which part of its videos the background-removal tool keeps. */
  constructor(
    root: string,
    findCrop: (character: InstalledCharacter) => Promise<Crop | null> = async () => null,
  ) {
    this.#root = root;
    this.#findCrop = findCrop;
  }

  /**
   * Reads what still fits the videos of `character`. Anything damaged counts as
   * absent. Videos without a placement of their own get their usual one.
   */
  async load(character: InstalledCharacter): Promise<Alignment> {
    // Most characters were never aligned.
    const text = await readFile(this.#path(character), 'utf8').catch(() => '');
    const { reference, placements } = await parseAlignment(text, character);
    const usual = await this.findUsual(character);
    return { reference, placements: [...new Map([...usual, ...placements])] };
  }

  /**
   * Returns the placements of the videos that show the whole picture, while the
   * tool cuts the space around the character off. They make both the same size.
   */
  async findUsual(character: InstalledCharacter): Promise<Map<string, Placement>> {
    const usual = new Map<string, Placement>();
    const crop = await this.#findCrop(character);
    const placement = crop && placeCropped(crop);
    if (crop === null || placement === null) return usual;
    if (isSamePlacement(placement, UNCHANGED)) return usual;
    for (const [action, video] of character.videos) {
      const size = await readVideoSize(video);
      // The tool never makes a video this large, because it only shrinks what it cuts out.
      if (size?.width === crop.source.width && size.height === crop.source.height) {
        usual.set(action, placement);
      }
    }
    return usual;
  }

  /**
   * Saves what `alignment` had before the video of `action` was made again.
   * `usual` has the usual placements from that time.
   */
  async keep(
    character: InstalledCharacter,
    { reference, placements }: Alignment,
    action: string,
    usual: ReadonlyMap<string, Placement>,
  ): Promise<void> {
    const from = usual.get(action) ?? UNCHANGED;
    const to = (await this.findUsual(character)).get(action) ?? UNCHANGED;
    await this.save(character, {
      reference,
      placements: placements.map(([name, placement]) => [
        name,
        name === action ? changeUsual(placement, from, to) : placement,
      ]),
    });
  }

  async save(character: InstalledCharacter, alignment: Alignment): Promise<void> {
    const stored = await toStored(character, alignment, await this.findUsual(character));
    mkdirSync(this.#root, { recursive: true });
    saveJson(this.#path(character), stored);
  }

  /** Returns the alignment as the text of a file for a character pack. */
  async export(character: InstalledCharacter): Promise<string> {
    const stored = await toStored(
      character,
      await this.load(character),
      await this.findUsual(character),
    );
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
  usual: ReadonlyMap<string, Placement>,
): Promise<{ reference: string | null; placements: StoredPlacement[] }> {
  const stored: StoredPlacement[] = [];
  for (const [action, placement] of placements) {
    const bytes = await videoBytes(character, action);
    // Without an entry, a video with a usual placement would go back to that one.
    const isNeeded = usual.has(action) || !isSamePlacement(placement, UNCHANGED);
    if (bytes !== null && isNeeded) stored.push({ action, bytes, ...placement });
  }
  return { reference, placements: stored };
}
