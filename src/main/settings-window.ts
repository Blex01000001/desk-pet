import path from 'node:path';
import { BrowserWindow, dialog } from 'electron';
import { pageIn, readLanguage } from '../shared/language.ts';
import { MANAGE_PET_MODE_CHANNEL } from '../shared/manage-bridge.ts';
import {
  SETTINGS_CHARACTERS_CHANNEL,
  SETTINGS_CHOOSE_CHARACTER_CHANNEL,
  SETTINGS_CHOOSE_TOOL_CHANNEL,
  SETTINGS_FINISH_FIRST_CHANNEL,
  SETTINGS_FINISH_ON_LEAVE_CHANNEL,
  SETTINGS_KEEP_ON_GRAB_CHANNEL,
  SETTINGS_LANGUAGE_CHANNEL,
  SETTINGS_OPEN_CHANNEL,
  SETTINGS_SIZE_CHANGED_CHANNEL,
  SETTINGS_SIZE_CHANNEL,
  type ListedCharacter,
  type SettingsState,
  type ShownSize,
} from '../shared/settings-bridge.ts';
import { handleAlign } from './align.ts';
import type { InstalledCharacter } from './character-files.ts';
import { handleManage } from './manage.ts';
import type { Pet } from './pet.ts';
import { hasId, type Pets } from './pets.ts';
import { language, texts } from './texts.ts';
import { fitOnDisplay, LARGE_WINDOW } from './window-size.ts';

const PRELOAD_PATH = path.join(__dirname, '../preload/settings.cjs');

interface OpenSettings {
  window: BrowserWindow;
  pet: Pet;
  /** The character that the person chose instead of the one of the pet. */
  chosenId: string | null;
  /** Counts how often the window has turned to another pet or character. */
  visit: number;
  /** What the page shows. The pet may have been given another character since. */
  character: InstalledCharacter;
  /** Whether the page has an alignment that is not saved. */
  unsaved: boolean;
  /** The action with changes in the form that are not saved. */
  unsavedAction: string | null;
  /** The action that was changed last, until the page has shown it. */
  changed: string | null;
}

/** The settings window. There is one, which shows the pet it was opened from last. */
export class SettingsWindow {
  readonly #pets: Pets;
  readonly #pageUrl: string;
  #open: OpenSettings | null = null;

  constructor(pets: Pets, pageUrl: string) {
    this.#pets = pets;
    this.#pageUrl = pageUrl;
  }

  /** The character that the window shows, if it is open. */
  get character(): InstalledCharacter | undefined {
    return this.#open?.character;
  }

  /** Shows the settings of `pet`, and `section` of them unless that is null. */
  async show(pet: Pet, section: string | null = null): Promise<void> {
    if (this.#open !== null) {
      const { window } = this.#open;
      if (window.isMinimized()) window.restore();
      window.focus();
      if (section !== null) {
        // Loading the address again would lose what is not saved.
        await window.webContents.executeJavaScript(`location.hash = ${JSON.stringify(section)}`);
        if (this.#open?.window !== window) return;
      }
      const isSamePet = this.#open.pet === pet;
      // The menu asks for a section of what it shows, which belongs to the pet.
      if (isSamePet && (section === null || this.#open.chosenId === null)) return;
      if (mayDiscardAction(this.#open) && mayDiscard(this.#open)) {
        if (!isSamePet) this.#open.pet.releaseResize();
        this.#open.pet = pet;
        this.#open.chosenId = null;
        this.#open.visit++;
        window.webContents.reload();
      }
      return;
    }

    const window = new BrowserWindow({
      ...fitOnDisplay({ ...LARGE_WINDOW, width: 1320 }),
      minWidth: 920,
      minHeight: 480,
      show: false,
      title: texts.settings.title,
      webPreferences: {
        preload: PRELOAD_PATH,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    const open: OpenSettings = {
      window,
      pet,
      chosenId: null,
      visit: 0,
      character: pet.character,
      unsaved: false,
      unsavedAction: null,
      changed: null,
    };
    this.#open = open;
    window.removeMenu();
    this.#handlePage(open);

    // Asked synchronously, because closing may be part of quitting the app.
    window.on('close', (event) => {
      if (!mayDiscard(open)) event.preventDefault();
    });
    window.once('closed', () => {
      this.#open = null;
      open.pet.releaseResize();
    });
    window.once('ready-to-show', () => window.show());
    await window.loadURL(pageIn(language, this.#pageUrl) + (section === null ? '' : `#${section}`));
  }

  /**
   * Shows the character of `pet`, if the window belongs to it. `changed` is the
   * action that is new or different. Without `isAnother`, the character is only a
   * new version, and one that the person chose instead stays.
   */
  refresh(pet: Pet, changed: string | null, isAnother: boolean): void {
    if (this.#open?.pet !== pet) return;
    if (isAnother) {
      this.#open.chosenId = null;
      this.#open.visit++;
    }
    if (this.#open.chosenId === null) startAgain(this.#open, changed);
  }

  /** Shows the new version of `character`, if the person chose it in the window. */
  showChange(character: InstalledCharacter, changed: string | null): void {
    const chosenId = this.#open?.chosenId ?? null;
    if (chosenId !== null && hasId(character, chosenId)) startAgain(this.#open!, changed);
  }

  /** Replaces the character with a changed version, which the page reads itself. */
  takeOver(character: InstalledCharacter): void {
    if (this.#open?.character.id === character.id) this.#open.character = character;
  }

  /** Shows the actions in the mode of `pet`, if it is the one that tries them. */
  updateMode(pet: Pet): void {
    if (this.#open === null || this.#findPet(this.#open) !== pet) return;
    this.#open.window.webContents.send(MANAGE_PET_MODE_CHANNEL, pet.mode?.id ?? null);
  }

  /** Shows the size of `pet`, if the window belongs to it. */
  updateSize(pet: Pet): void {
    if (this.#open?.pet !== pet) return;
    this.#open.window.webContents.send(SETTINGS_SIZE_CHANGED_CHANNEL, sizeOf(pet));
  }

  /** Closes the window if it belongs to `pet`. Returns false when the person keeps it open. */
  closeFor(pet: Pet): boolean {
    if (this.#open?.pet !== pet) return true;
    if (!mayDiscard(this.#open)) return false;
    this.#open.window.close();
    return true;
  }

  /** Closes the window. Returns false when the person keeps it open. */
  close(): boolean {
    return this.#open === null || this.closeFor(this.#open.pet);
  }

  #handlePage(open: OpenSettings): void {
    const { ipc } = open.window.webContents;
    ipc.handle(SETTINGS_OPEN_CHANNEL, async (): Promise<SettingsState> => {
      open.pet.prepareResize();
      const [tool, characters] = await Promise.all([
        this.#pets.greenScreen.describeTool(),
        this.#listCharacters(),
      ]);
      const { chosenId } = open;
      const chosen = chosenId === null ? null : await this.#pets.findCharacter(chosenId);
      // Its folder may be gone.
      if (chosen === null) open.chosenId = null;
      open.character = chosen ?? open.pet.character;
      open.unsaved = false;
      open.unsavedAction = null;
      return {
        petName: open.pet.character.name,
        characters,
        characterId: open.character.id,
        ...sizeOf(open.pet),
        finishActionFirst: this.#pets.finishActionFirst,
        keepActionOnGrab: this.#pets.keepActionOnGrab,
        finishActionOnLeave: this.#pets.finishActionOnLeave,
        tool,
      };
    });
    ipc.handle(SETTINGS_CHARACTERS_CHANNEL, () => this.#listCharacters());
    ipc.handle(SETTINGS_CHOOSE_CHARACTER_CHANNEL, (_event, id: unknown) => {
      if (typeof id !== 'string' || !mayDiscardAction(open) || !mayDiscard(open)) return false;
      open.chosenId = hasId(open.pet.character, id) ? null : id;
      open.visit++;
      open.window.webContents.reload();
      return true;
    });
    ipc.on(SETTINGS_SIZE_CHANNEL, (_event, size: unknown, isFinal: unknown) => {
      if (typeof size !== 'number' || !Number.isFinite(size)) return;
      open.pet.resize(size);
      if (isFinal === true) this.#pets.save();
    });
    ipc.on(SETTINGS_FINISH_FIRST_CHANNEL, (_event, finishFirst: unknown) => {
      this.#pets.setFinishActionFirst(finishFirst === true);
    });
    ipc.on(SETTINGS_KEEP_ON_GRAB_CHANNEL, (_event, keep: unknown) => {
      this.#pets.setKeepActionOnGrab(keep === true);
    });
    ipc.on(SETTINGS_FINISH_ON_LEAVE_CHANNEL, (_event, finishFirst: unknown) => {
      this.#pets.setFinishActionOnLeave(finishFirst === true);
    });
    ipc.handle(SETTINGS_LANGUAGE_CHANNEL, (_event, value: unknown) => {
      const chosen = readLanguage(value);
      if (chosen === null || !mayDiscard(open) || !mayDiscardAction(open)) return false;
      this.#pets.setLanguage(chosen);
      const { hash } = new URL(open.window.webContents.getURL());
      open.window.loadURL(pageIn(chosen, this.#pageUrl) + hash).catch((error: unknown) => {
        console.error('Could not show the settings in another language:', error);
      });
      return true;
    });
    ipc.handle(SETTINGS_CHOOSE_TOOL_CHANNEL, async () => {
      await this.#pets.greenScreen.chooseTool();
      return this.#pets.greenScreen.describeTool();
    });
    handleAlign(
      open.window,
      this.#pets,
      () => open.character,
      (unsaved) => {
        open.unsaved = unsaved;
      },
      () => {
        // The person kept the alignment of the previous character until now.
        if (isBehind(open)) open.window.webContents.reload();
      },
    );
    handleManage(
      open.window,
      this.#pets,
      () => open.character,
      () => {
        const { changed } = open;
        open.changed = null;
        return changed;
      },
      () => {
        // A change starts the page again, which would lose the alignment.
        const { unsaved } = open;
        if (!mayDiscard(open)) return null;
        const isOld = isBehind(open);
        if (unsaved || isOld) open.window.webContents.reload();
        return isOld ? null : (this.#findPet(open) ?? open.pet);
      },
      () => this.#findPet(open),
      () => open.visit,
      (action) => {
        open.unsavedAction = action;
      },
    );
  }

  /** Finds a pet with the character that the page shows, which can try its actions. */
  #findPet({ pet, character }: OpenSettings): Pet | null {
    return this.#pets.findPet(character.id, pet);
  }

  async #listCharacters(): Promise<ListedCharacter[]> {
    return (await this.#pets.listCharacters()).map(({ id, name }) => ({ id, name }));
  }
}

/** Whether the page still shows a character because the person kept its alignment. */
function isBehind({ character, chosenId, pet }: OpenSettings): boolean {
  return !hasId(character, chosenId ?? pet.character.id);
}

/** Starts the page again, unless the person wants to keep what is not saved. */
function startAgain(open: OpenSettings, changed: string | null): void {
  if (!mayDiscard(open)) return;
  open.changed = changed;
  open.window.webContents.reload();
}

function sizeOf({ shownSize, maxSize }: Pet): ShownSize {
  return { size: shownSize, maxSize };
}

/** Asks before an alignment that is not saved gets lost. */
function mayDiscard(open: OpenSettings): boolean {
  if (!open.unsaved) return true;
  const { title, unsaved, discard, keep } = texts.align;
  open.unsaved = !confirmDiscard(open, title, unsaved(open.character.name), [discard, keep]);
  return !open.unsaved;
}

/** Asks before changes to an action that are not saved get lost. */
function mayDiscardAction(open: OpenSettings): boolean {
  if (open.unsavedAction === null) return true;
  const { title, unsaved, discard, keep } = texts.manage;
  return confirmDiscard(open, title, unsaved(open.unsavedAction), [discard, keep]);
}

function confirmDiscard(
  { window }: OpenSettings,
  title: string,
  message: string,
  buttons: [discard: string, keep: string],
): boolean {
  const response = dialog.showMessageBoxSync(window, {
    type: 'question',
    title,
    message,
    buttons,
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  });
  return response === 0;
}
