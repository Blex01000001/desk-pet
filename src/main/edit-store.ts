import { mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { readActionEdit, type ActionEdit } from '../shared/action-edit.ts';
import { videoBytes, type InstalledCharacter } from './character-files.ts';
import { saveJson } from './json-file.ts';

interface StoredEdit extends ActionEdit {
  action: string;
  /** Size of the finished video. What is stored says nothing about a video that was replaced. */
  bytes: number;
}

/**
 * What the actions of each character were made from. This is kept apart from
 * the characters, because the paths only mean something on this computer.
 */
export class EditStore {
  readonly #root: string;

  constructor(root: string) {
    this.#root = root;
  }

  /** Reads what still fits the videos of `character`. Anything damaged counts as absent. */
  async load(character: InstalledCharacter): Promise<Map<string, ActionEdit>> {
    let stored: unknown = null;
    try {
      stored = JSON.parse(await readFile(this.#path(character), 'utf8'));
    } catch {
      // Most characters have none, and damaged ones are not worth stopping for.
    }
    const edits = new Map<string, ActionEdit>();
    for (const entry of Array.isArray(stored) ? stored : []) {
      const { action, bytes } = Object(entry) as Partial<StoredEdit>;
      const edit = readActionEdit(entry);
      if (typeof action !== 'string' || edit === null) continue;
      if (bytes === (await videoBytes(character, action))) edits.set(action, edit);
    }
    return edits;
  }

  async save(character: InstalledCharacter, edits: ReadonlyMap<string, ActionEdit>): Promise<void> {
    const stored: StoredEdit[] = [];
    for (const [action, edit] of edits) {
      const bytes = await videoBytes(character, action);
      if (bytes !== null) stored.push({ action, bytes, ...edit });
    }
    mkdirSync(this.#root, { recursive: true });
    saveJson(this.#path(character), stored);
  }

  /** Remembers what the video that `action` has now was made from. */
  async record(character: InstalledCharacter, action: string, edit: ActionEdit): Promise<void> {
    await this.save(character, (await this.load(character)).set(action, edit));
  }

  // Character ids are safe file names, and may be imported again in another case.
  #path({ id }: InstalledCharacter): string {
    return path.join(this.#root, `${id.toLowerCase()}.json`);
  }
}
