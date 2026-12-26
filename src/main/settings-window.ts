import path from 'node:path';
import { BrowserWindow } from 'electron';
import {
  SETTINGS_ALIGN_CHANNEL,
  SETTINGS_FINISH_FIRST_CHANNEL,
  SETTINGS_OPEN_CHANNEL,
  SETTINGS_SIZE_CHANNEL,
  type SettingsState,
} from '../shared/settings-bridge.ts';
import type { Pet } from './pet.ts';
import type { Pets } from './pets.ts';

const PRELOAD_PATH = path.join(__dirname, '../preload/settings.cjs');

/** The settings window. There is one, which shows the pet it was opened from last. */
export class SettingsWindow {
  readonly #pets: Pets;
  readonly #pageUrl: string;
  #open: { window: BrowserWindow; pet: Pet } | null = null;

  constructor(pets: Pets, pageUrl: string) {
    this.#pets = pets;
    this.#pageUrl = pageUrl;
  }

  async show(pet: Pet): Promise<void> {
    if (this.#open !== null) {
      const { window } = this.#open;
      if (this.#open.pet !== pet) {
        this.#open.pet = pet;
        window.webContents.reload();
      }
      window.focus();
      return;
    }

    const window = new BrowserWindow({
      width: 420,
      height: 410,
      useContentSize: true,
      show: false,
      resizable: false,
      maximizable: false,
      minimizable: false,
      fullscreenable: false,
      title: '設定',
      webPreferences: {
        preload: PRELOAD_PATH,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    const open = { window, pet };
    this.#open = open;
    window.removeMenu();
    // As high as the pets, or else a pet that grows could cover the slider.
    window.setAlwaysOnTop(true, 'screen-saver');

    const { ipc } = window.webContents;
    ipc.handle(
      SETTINGS_OPEN_CHANNEL,
      (): SettingsState => ({
        characterName: open.pet.character.name,
        size: open.pet.settings.size,
        finishActionFirst: this.#pets.finishActionFirst,
      }),
    );
    ipc.on(SETTINGS_SIZE_CHANNEL, (_event, size: unknown, isFinal: unknown) => {
      if (typeof size !== 'number' || !Number.isFinite(size)) return;
      open.pet.resize(size);
      if (isFinal === true) this.#pets.save();
    });
    ipc.on(SETTINGS_FINISH_FIRST_CHANNEL, (_event, finishFirst: unknown) => {
      this.#pets.setFinishActionFirst(finishFirst === true);
    });
    ipc.on(SETTINGS_ALIGN_CHANNEL, () => {
      open.pet.alignActions();
      // This window stays on top and would cover the other one.
      window.close();
    });

    window.once('closed', () => {
      this.#open = null;
    });
    window.once('ready-to-show', () => window.show());
    await window.loadURL(this.#pageUrl);
  }

  /** Shows the new character of `pet`, if the window belongs to it. */
  refresh(pet: Pet): void {
    if (this.#open?.pet === pet) this.#open.window.webContents.reload();
  }

  /** Closes the window if it belongs to `pet`. */
  closeFor(pet: Pet): void {
    if (this.#open?.pet === pet) this.#open.window.close();
  }
}
