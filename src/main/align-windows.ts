import path from 'node:path';
import { BrowserWindow, dialog } from 'electron';
import {
  ALIGN_OPEN_CHANNEL,
  ALIGN_SAVE_CHANNEL,
  ALIGN_UNSAVED_CHANNEL,
  type AlignSubject,
} from '../shared/align-bridge.ts';
import { readPlacement, type Alignment } from '../shared/placement.ts';
import type { AlignmentStore } from './alignment-store.ts';
import type { InstalledCharacter } from './character-files.ts';

const PRELOAD_PATH = path.join(__dirname, '../preload/align.cjs');

/** The windows in which the actions of a character are lined up, one per character. */
export class AlignWindows {
  readonly #store: AlignmentStore;
  readonly #pageUrl: string;
  readonly #reread: (character: InstalledCharacter) => Promise<InstalledCharacter>;
  readonly #onSaved: (characterId: string) => void;
  readonly #open = new Map<string, { window: BrowserWindow; character: InstalledCharacter }>();

  constructor(
    store: AlignmentStore,
    pageUrl: string,
    reread: (character: InstalledCharacter) => Promise<InstalledCharacter>,
    onSaved: (characterId: string) => void,
  ) {
    this.#store = store;
    this.#pageUrl = pageUrl;
    this.#reread = reread;
    this.#onSaved = onSaved;
  }

  /** The characters that are being aligned. They may have left the desktop since. */
  get characters(): InstalledCharacter[] {
    return [...this.#open.values()].map(({ character }) => character);
  }

  async show(character: InstalledCharacter): Promise<void> {
    const key = character.id.toLowerCase();
    const existing = this.#open.get(key);
    if (existing !== undefined) {
      if (existing.window.isMinimized()) existing.window.restore();
      existing.window.focus();
      return;
    }

    const window = new BrowserWindow({
      width: 1000,
      height: 660,
      minWidth: 760,
      minHeight: 480,
      show: false,
      title: `對齊動作：${character.name}`,
      webPreferences: {
        preload: PRELOAD_PATH,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    this.#open.set(key, { window, character });
    window.removeMenu();

    let unsaved = false;
    const { ipc } = window.webContents;
    ipc.handle(ALIGN_OPEN_CHANNEL, () => this.#subject(character));
    ipc.handle(ALIGN_SAVE_CHANNEL, (_event, alignment: unknown) =>
      this.#save(character, alignment),
    );
    ipc.on(ALIGN_UNSAVED_CHANNEL, (_event, value: unknown) => {
      unsaved = value === true;
    });

    // Asked synchronously, because closing may be part of quitting the app.
    window.on('close', (event) => {
      if (unsaved && !confirmDiscard(window)) event.preventDefault();
    });
    window.once('closed', () => this.#open.delete(key));
    window.once('ready-to-show', () => window.show());
    await window.loadURL(this.#pageUrl);
  }

  async #subject(character: InstalledCharacter): Promise<AlignSubject> {
    const { reference, placements } = await this.#store.load(character);
    const actions = [...character.videos.keys()];
    return {
      id: character.id,
      name: character.name,
      actions,
      walk: character.actions.walk,
      reference: reference ?? character.actions.rest[0] ?? actions[0]!,
      placements,
    };
  }

  async #save(character: InstalledCharacter, alignment: unknown): Promise<boolean> {
    try {
      // A video that cannot be found would lose its placement.
      await this.#store.save(await this.#reread(character), readAlignment(alignment));
    } catch (error) {
      console.error('Could not save the alignment:', error);
      return false;
    }
    this.#onSaved(character.id);
    return true;
  }
}

function readAlignment(value: unknown): Alignment {
  const { reference, placements } = value as Alignment;
  return {
    reference: typeof reference === 'string' ? reference : null,
    placements: placements.flatMap(([action, placement]): Alignment['placements'] => {
      const usable = readPlacement(placement);
      return typeof action === 'string' && usable !== null ? [[action, usable]] : [];
    }),
  };
}

function confirmDiscard(window: BrowserWindow): boolean {
  const discard = 0;
  const response = dialog.showMessageBoxSync(window, {
    type: 'question',
    title: '對齊動作',
    message: '調整還沒儲存，要放棄嗎？',
    buttons: ['放棄調整', '繼續調整'],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  });
  return response === discard;
}
