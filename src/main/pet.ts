import { stat } from 'node:fs/promises';
import path from 'node:path';
import { app, BrowserWindow, dialog, Menu, screen, shell } from 'electron';
import type { ActionEdit, ActionSource } from '../shared/action-edit.ts';
import {
  ACTIONS_CHANNEL,
  APPEARANCE_CHANNEL,
  KEEP_ON_GRAB_CHANNEL,
  LEAVE_CHANNEL,
  LEFT_CHANNEL,
  MENU_CHANNEL,
  PLAY_CHANNEL,
  PREVIEW_CHANNEL,
  TRY_CHANNEL,
  type ActionsUpdate,
  type Appearance,
  type Point,
  type RenamedAction,
} from '../shared/pet-bridge.ts';
import type { CharacterActions, FlightAction, FlightUse } from '../shared/character.ts';
import type { Alignment } from '../shared/placement.ts';
import { limitSize, maxSize, windowSize } from '../shared/pet-size.ts';
import type { CharacterMode, InstalledCharacter } from './character-files.ts';
import { handleFlight, type Flight } from './flight.ts';
import { bottomRight, keepOnDisplays, resizeFromFeet, type Rect, type Size } from './geometry.ts';
import type { NewSource } from './add-action-window.ts';
import { isGreenScreen, type NewAction } from './green-screen.ts';
import { ImportError } from './import-error.ts';
import { menuTemplate, type MenuCommands } from './menu.ts';
import { handleMouse } from './mouse.ts';
import type { Pets } from './pets.ts';
import { isPicture, listPictures, type PictureFolder } from './pictures.ts';
import { Resizer } from './resizer.ts';
import { MAX_PETS, type PetSettings } from './settings.ts';
import { texts } from './texts.ts';
import { handleWalk } from './walk.ts';

const PRELOAD_PATH = path.join(__dirname, '../preload/index.cjs');

const MAX_LEAVE_MS = 20_000;
/** For an action that has to end before, or a pet that is being held. */
const MAX_WAIT_MS = 40_000;

const VIDEO_TYPES = ['webm', 'mp4'];
/** A dialog of Windows chooses either files or folders, so any picture stands for its folder. */
const ACTION_TYPES = [...VIDEO_TYPES, 'png'];
const GREEN_SCREEN_TYPES = ['mp4', 'mov', 'mkv', 'png'];

/** The addresses of the pages that a pet uses. */
export interface PetPages {
  url: string;
  flightUrl: string;
  coverUrl: string;
}

/** One pet on the desktop: its window, its character and its menu. */
export class Pet {
  readonly #pets: Pets;
  #settings: PetSettings;
  #character: InstalledCharacter;
  /** The size at which the character shows at its original resolution. */
  #original: number | null;
  /** In percent. Less than the size in the settings where that is too large. */
  #shownSize: number;
  #window!: BrowserWindow;
  #resizer!: Resizer;
  #flight!: Flight;
  #placements: Alignment['placements'] = [];
  /** Until the page has started for the first time. */
  #isArriving = true;
  /** Played when the page starts the next time. */
  #firstAction: string | null = null;
  /** The last change of size, and where the window was before it. */
  #lastResize: { from: Rect; to: Rect } | null = null;

  constructor(
    pets: Pets,
    character: InstalledCharacter,
    settings: PetSettings,
    original: number | null,
  ) {
    this.#pets = pets;
    this.#character = character;
    this.#settings = settings;
    this.#original = original;
    this.#shownSize = settings.size;
  }

  get character(): InstalledCharacter {
    return this.#character;
  }

  /** Null for the normal mode. */
  get mode(): CharacterMode | null {
    return this.#character.modes.find(({ id }) => id === this.#settings.mode) ?? null;
  }

  /** What the pet does in its mode. */
  get #actions(): CharacterActions {
    return (this.mode ?? this.#character).actions;
  }

  get settings(): PetSettings {
    return this.#settings;
  }

  get bounds(): Rect {
    return this.#resizer.bounds;
  }

  /** In percent. */
  get shownSize(): number {
    return this.#shownSize;
  }

  /** The largest size on the display that the pet is on, in percent. */
  get maxSize(): number {
    return this.#maxSizeAt(this.bounds);
  }

  async show(
    { url, flightUrl, coverUrl }: PetPages,
    onClosed: () => void,
  ): Promise<void> {
    const { position } = this.#settings;
    const wanted = this.#size;
    const wantedBounds = position
      ? { ...position, ...wanted }
      : bottomRight(screen.getPrimaryDisplay().workArea, wanted);
    this.#shownSize = Math.min(this.#shownSize, this.#maxSizeAt(wantedBounds));
    const bounds = position
      ? keepReachable(resizeFromFeet(wantedBounds, this.#size))
      : bottomRight(screen.getPrimaryDisplay().workArea, this.#size);
    const window = new BrowserWindow({
      ...bounds,
      show: false,
      frame: false,
      transparent: true,
      hasShadow: false,
      resizable: false,
      maximizable: false,
      minimizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      webPreferences: {
        preload: PRELOAD_PATH,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        // The pet keeps moving while other windows cover it.
        backgroundThrottling: false,
      },
    });
    this.#window = window;
    this.#resizer = new Resizer(window, coverUrl, () => this.#size);
    const move = (to: Rect): void => this.#resizer.move(to);
    // At fractional display scales Windows creates the window a few pixels off.
    window.setBounds(bounds);
    // Levels below 'pop-up-menu' would place the pet behind the Windows taskbar.
    window.setAlwaysOnTop(true, 'screen-saver');

    handleMouse(
      window,
      () => this.bounds,
      move,
      () => {
        // It may be on a display with another scale now.
        this.#fitSize();
        this.#update({ position: this.#positionToSave });
      },
    );
    handleWalk(
      window,
      () => this.bounds,
      move,
      () => !this.#settings.walkingPaused,
    );
    this.#flight = handleFlight(
      window,
      flightUrl,
      () => this.bounds,
      () => ({ id: this.#character.id, placements: this.#placements }),
    );
    window.webContents.ipc.handle(APPEARANCE_CHANNEL, async (): Promise<Appearance> => {
      // A page that starts again has lost its flight, and the size it was drawing.
      this.#flight.end();
      this.#resizer.finish();
      await this.#reread();
      const { id, name } = this.#character;
      const firstAction = this.#firstAction;
      this.#firstAction = null;
      const isArriving = this.#isArriving;
      this.#isArriving = false;
      const { placements, original } = await this.#pets.measure(this.#character);
      this.#original = original;
      this.#placements = placements;
      this.#fitSize();
      const { keepActionOnGrab } = this.#pets;
      return {
        character: { id, name, actions: this.#actions },
        placements,
        firstAction,
        isArriving,
        keepActionOnGrab,
      };
    });
    window.webContents.ipc.handle(MENU_CHANNEL, () => this.#openMenu());

    // A display was unplugged, rearranged or rescaled.
    const returnToDisplays = (): void => {
      // It reaches to the top of the previous displays.
      this.#flight.end();
      this.#resizer.finish();
      window.setBounds(keepReachable(this.bounds));
      this.#fitSize();
    };
    screen.on('display-removed', returnToDisplays);
    screen.on('display-metrics-changed', returnToDisplays);
    window.once('closed', () => {
      screen.off('display-removed', returnToDisplays);
      screen.off('display-metrics-changed', returnToDisplays);
      onClosed();
    });

    // Shown without focus, so starting the pet does not interrupt typing.
    window.once('ready-to-show', () => window.showInactive());
    await window.loadURL(url);
  }

  /**
   * Lets the pet leave with an action, if its character has one for that, and hides it.
   * The window has to be closed afterwards.
   */
  async leave(): Promise<void> {
    const window = this.#window;
    if (window.isDestroyed()) return;
    if (this.#actions.end.length > 0) {
      const finishFirst = this.#pets.finishActionOnLeave;
      const limit = finishFirst ? MAX_WAIT_MS + MAX_LEAVE_MS : MAX_LEAVE_MS;
      await new Promise<void>((resolve) => {
        // The page may have stopped working.
        const timer = setTimeout(resolve, limit);
        window.webContents.ipc.once(LEFT_CHANNEL, () => resolve());
        window.once('closed', () => {
          clearTimeout(timer);
          resolve();
        });
        window.webContents.send(LEAVE_CHANNEL, finishFirst);
      });
    }
    if (window.isDestroyed()) return;
    window.hide();
    this.#flight.end();
  }

  close(): void {
    if (!this.#window.isDestroyed()) this.#window.close();
  }

  /** Makes the pet start where it is now the next time. Does not save yet. */
  rememberPosition(): void {
    this.#settings = { ...this.#settings, position: this.#positionToSave };
  }

  get #size(): Size {
    return windowSize(this.#shownSize);
  }

  /** Where the window would be at the size in the settings. */
  get #positionToSave(): Point {
    const { x, y } = resizeFromFeet(this.bounds, windowSize(this.#settings.size));
    return { x, y };
  }

  #maxSizeAt(bounds: Rect): number {
    return maxSize(this.#original, screen.getDisplayMatching(bounds).scaleFactor);
  }

  /**
   * Shows the pet at the size in the settings, or as large as its character
   * can be on this display. The settings keep the size for when it fits again.
   */
  #fitSize(): void {
    if (this.#window.isDestroyed()) return;
    const size = Math.min(this.#settings.size, this.maxSize);
    if (size !== this.#shownSize) {
      this.#resizer.finish();
      const bounds = keepReachable(resizeFromFeet(this.bounds, windowSize(size)));
      this.#shownSize = size;
      this.#lastResize = null;
      this.#window.setBounds(bounds);
    }
    this.#pets.settingsWindow.updateSize(this);
  }

  #update(changes: Partial<PetSettings>): void {
    this.#settings = { ...this.#settings, ...changes };
    this.#pets.save();
  }

  /** Shows the menu and resolves when it has closed. */
  async #openMenu(): Promise<void> {
    const pets = this.#pets;
    await this.#reread();
    const characters = await pets.listCharacters();
    const withCharacter = (id: string, use: (character: InstalledCharacter) => void): void => {
      const character = characters.find((candidate) => candidate.id === id);
      if (character !== undefined) use(character);
    };
    const showSettings = (section: string | null = null): void => {
      pets.settingsWindow.show(this, section).catch((error: unknown) => {
        console.error('Could not show the settings:', error);
      });
    };
    const commands: MenuCommands = {
      selectCharacter: (id) => {
        if (id !== this.#character.id) withCharacter(id, (character) => this.switchTo(character));
      },
      callAnother: (id) =>
        withCharacter(id, (character) => {
          pets.call(character, this).catch((error: unknown) => {
            console.error('Could not show another pet:', error);
          });
        }),
      dismiss: () => pets.dismiss(this),
      createCharacter: () => void pets.greenScreen.createCharacter(this),
      importCharacter: () => void this.#importCharacter(),
      exportCharacter: () => void this.#exportCharacter(),
      addAction: () => void this.addAction(),
      openActionFolder: () => {
        void shell.openPath(pets.library.animationFolder(this.#character.id)).then((error) => {
          if (error !== '') console.error('Could not open the action folder:', error);
        });
      },
      playAction: (action) =>
        this.#window.webContents.send(PLAY_CHANNEL, action, pets.finishActionFirst),
      setWalkingPaused: (walkingPaused) => this.#update({ walkingPaused }),
      showSettings: () => showSettings(),
      selectMode: (mode) => {
        this.#update({ mode });
        this.#sendActions();
        pets.settingsWindow.updateMode(this);
      },
      manageModes: () => showSettings('manage'),
      showAbout: () => void this.#showAbout(),
      quit: () => void pets.quit(),
    };
    const menu = Menu.buildFromTemplate(
      menuTemplate(
        {
          characters,
          characterId: this.#character.id,
          isDefaultCharacter: this.#character === pets.defaultCharacter,
          petCount: pets.count,
          maxPets: MAX_PETS,
          categories: (this.mode ?? this.#character).categories,
          modes: this.#character.modes,
          modeId: this.mode?.id ?? null,
          walkingPaused: this.#settings.walkingPaused,
        },
        commands,
      ),
    );
    await new Promise<void>((resolve) => {
      menu.popup({ window: this.#window, callback: resolve });
    });
  }

  switchTo(character: InstalledCharacter, firstAction: string | null = null): void {
    // The pet may have been dismissed while a file was being chosen.
    if (this.#window.isDestroyed()) return;
    const characterId = this.#pets.idToSave(character);
    const isAnother = character.id !== this.#character.id;
    // A mode belongs to one character.
    const mode = isAnother ? null : this.#settings.mode;
    this.#character = character;
    this.#firstAction = firstAction;
    this.#update({ characterId, mode });
    // Starting the page again leaves nothing of the previous character behind.
    this.#window.webContents.reload();
    this.#pets.settingsWindow.refresh(this, firstAction, isAnother);
  }

  /** Shows once how the pet arrives or leaves, with choices that may not be saved. */
  previewFlight(use: FlightUse, flight: FlightAction): void {
    this.#window.webContents.send(PREVIEW_CHANNEL, use, flight);
  }

  /** Shows an action that is neither for arriving nor for leaving once. */
  tryAction(action: string, walks: boolean): void {
    this.#window.webContents.send(TRY_CHANNEL, action, walks);
  }

  setKeepActionOnGrab(keep: boolean): void {
    this.#window.webContents.send(KEEP_ON_GRAB_CHANNEL, keep);
  }

  /** Takes over the weights and modes of the changed character without interrupting the pet. */
  showWeights(character: InstalledCharacter): void {
    if (this.#window.isDestroyed()) return;
    this.#character = character;
    this.#sendActions();
  }

  /**
   * Takes over the changed actions of its character without interrupting the pet.
   * Their videos have to be the same as before.
   */
  async showEdit(character: InstalledCharacter, renamed: RenamedAction | null): Promise<void> {
    if (this.#window.isDestroyed()) return;
    this.#character = character;
    const { placements, original } = await this.#pets.measure(character);
    // The pet may have been given another character in the meantime.
    if (this.#window.isDestroyed() || this.#character.id !== character.id) return;
    this.#placements = placements;
    this.#original = original;
    this.#sendActions(renamed);
    this.#fitSize();
  }

  /** The pet follows from its next choice on. */
  #sendActions(renamed: RenamedAction | null = null): void {
    const update: ActionsUpdate = {
      actions: this.#actions,
      placements: this.#placements,
      renamed,
    };
    this.#window.webContents.send(ACTIONS_CHANNEL, update);
  }

  /** Starts the page again, which reads the alignment again. */
  refresh(): void {
    this.#window.webContents.reload();
  }

  async #reread(): Promise<void> {
    const before = this.#character;
    const character = await this.#pets.reread(before);
    // The pet may have been given another character in the meantime.
    if (this.#character === before) this.#character = character;
  }

  /** Changes the size, in percent. Does not save yet. */
  resize(wanted: number): void {
    // The settings can outlast the pet while the app is quitting.
    if (this.#window.isDestroyed()) return;
    const size = limitSize(wanted, this.maxSize);
    const now = this.bounds;
    const last = this.#lastResize;
    // A slider makes many small changes. Starting each of them from the same
    // place keeps rounding at fractional display scales from adding up.
    const from = last !== null && isSamePlace(now, last.to) ? last.from : now;
    const to = keepReachable(resizeFromFeet(from, windowSize(size)));
    this.#lastResize = { from, to };
    const before = this.#size;
    this.#shownSize = size;
    this.#resizer.resize(before, to, windowSize(this.maxSize));
    this.#settings = { ...this.#settings, size, position: { x: to.x, y: to.y } };
  }

  /** Called when the size may change soon. */
  prepareResize(): void {
    if (!this.#window.isDestroyed()) this.#resizer.prepare();
  }

  /** Called when the size will not change any more for now. */
  releaseResize(): void {
    this.#resizer.release();
  }

  async #importCharacter(): Promise<void> {
    await this.#pets.changeCharacter(texts.characterPack.importFailed, async () => {
      const zipPath = await chooseFile(texts.characterPack.import, {
        name: texts.characterPack.file,
        extensions: ['zip'],
      });
      if (zipPath === null) return;
      const { character: imported, alignment } = await this.#pets.library.import(zipPath);
      if (alignment !== null) await this.#pets.alignments.import(imported, alignment);
      this.switchTo(imported);
      this.#pets.updateOthers(imported, this);
    });
  }

  /** Packs the character that is showing, with its alignment, into a zip. */
  async #exportCharacter(): Promise<void> {
    const { name, id } = this.#character;
    let exportedPath: string | null = null;
    await this.#pets.changeCharacter(texts.characterPack.exportFailed, async () => {
      const zipPath = await chooseZipToSave(texts.characterPack.exportOf(name), `${id}-${today()}.zip`);
      if (zipPath === null) return;
      const character = await this.#pets.library.load(id);
      if (character === null) throw new ImportError(texts.errors.noCharacter);
      const alignment = await this.#pets.alignments.export(character);
      await this.#pets.library.export(character, alignment, zipPath);
      exportedPath = zipPath;
    });
    if (exportedPath === null) return;
    const { response } = await dialog.showMessageBox({
      type: 'info',
      title: texts.characterPack.export,
      message: texts.characterPack.exported(name),
      detail: exportedPath,
      buttons: [texts.characterPack.ok, texts.characterPack.openFolder],
      cancelId: 0,
      noLink: true,
    });
    if (response === 1) shell.showItemInFolder(exportedPath);
  }

  /**
   * Asks for a video and shows the window that adds it to `character`. This and the
   * next two play the result only if the pet has that character.
   */
  async addAction(character = this.#character): Promise<void> {
    if (character === this.#pets.defaultCharacter) {
      await dialog.showMessageBox({
        type: 'info',
        title: 'desk-pet',
        message: texts.addAction.defaultCharacter,
        detail: texts.addAction.defaultCharacterDetail,
      });
      return;
    }
    const { addActionWindow } = this.#pets;
    if (addActionWindow.focus()) return;
    let source: NewSource | null = null;
    await this.#pets.changeCharacter(texts.addAction.failed, async () => {
      source = await chooseSource(texts.addAction.headingOf(character.name), {
        name: texts.actionSource.actionFilter,
        extensions: ACTION_TYPES,
      });
    });
    if (source !== null) await addActionWindow.show(this, character, source);
  }

  /** Gives an action of `character` another video. */
  async replaceVideo(action: string, character: InstalledCharacter): Promise<void> {
    let greenScreen: NewAction | null = null;
    await this.#pets.changeCharacter(texts.actionSource.replaceFailed, async () => {
      const video = await chooseFile(texts.actionSource.replaceOf(action), {
        name: texts.actionSource.videoFilter,
        extensions: VIDEO_TYPES,
      });
      if (video === null) return;
      if (isGreenScreen(video)) {
        greenScreen = { character, action, use: null, folder: null, video };
        return;
      }
      const changed = await this.#pets.library.addAction(character.id, action, null, video);
      this.#pets.showChange(changed, this, action);
    });
    if (greenScreen !== null) await this.#pets.greenScreen.addAction(this, greenScreen);
  }

  /**
   * Makes the video of an action again, starting with the pictures and settings
   * of the last time. Asks for the source when it is not known or not there any more.
   */
  async remakeAction(action: string, character: InstalledCharacter): Promise<void> {
    const { addActionWindow, greenScreen, edits } = this.#pets;
    if (addActionWindow.focus()) return;
    let previous: ActionEdit | null = null;
    let source: NewSource | null = null;
    await this.#pets.changeCharacter(texts.actionSource.remakeFailed, async () => {
      previous = (await edits.load(character)).get(action) ?? null;
      source = await findSource(action, previous?.source ?? null);
    });
    // TypeScript does not see that the function above has set them.
    const video = source as NewSource | null;
    const edit = previous as ActionEdit | null;
    if (video === null) return;
    if (typeof video !== 'string') {
      await addActionWindow.show(this, character, video, { action, previous });
      return;
    }
    await greenScreen.addAction(this, {
      character,
      action,
      use: null,
      folder: null,
      video,
      isRemade: true,
      keying: edit && {
        adjustment: edit.adjustment,
        frames: edit.source.kind === 'video' ? edit.source.frames : [],
        patches: edit.patches,
      },
    });
  }

  async #showAbout(): Promise<void> {
    const isDefault = this.#character === this.#pets.defaultCharacter;
    await dialog.showMessageBox({
      type: 'info',
      title: texts.about.title,
      message: `desk-pet ${app.getVersion()}`,
      detail: [
        texts.about.license,
        texts.about.character(this.#character.name),
        texts.about.characterLicense(isDefault ? 'MIT' : texts.about.decidedByAuthor),
      ].join('\n'),
    });
  }
}

/**
 * Finds what an action was made from. Asks for it when it is not known or not there
 * any more. Returns null when the person cancels.
 */
async function findSource(
  action: string,
  previous: ActionSource | null,
): Promise<NewSource | null> {
  const title = texts.actionSource.remakeOf(action);
  const greenScreen = {
    name: texts.actionSource.greenScreenFilter,
    extensions: GREEN_SCREEN_TYPES,
  };
  const pictures = { name: texts.actionSource.pictureFilter, extensions: ['png'] };
  if (previous === null || previous.kind === 'video') {
    const file = previous?.file ?? null;
    if (file !== null && (await isFile(file))) return file;
    if (!(await confirmNewSource(action, file))) return null;
    return chooseSource(title, greenScreen);
  }

  const folders = new Map<string, PictureFolder>();
  for (const { folder } of previous.parts) {
    if (folders.has(folder)) continue;
    const found = await listPictures(folder).catch(() => null);
    if (found !== null) {
      folders.set(folder, found);
      continue;
    }
    if (!(await confirmNewSource(action, folder))) return null;
    const isOnlyOne = previous.parts.length === 1;
    const chosen = await chooseSource(title, isOnlyOne ? greenScreen : pictures);
    // A video can take the place of a single folder.
    if (chosen === null || typeof chosen === 'string') return chosen;
    folders.set(folder, chosen[0]!);
  }
  return previous.parts.map(({ folder }) => folders.get(folder)!);
}

async function isFile(file: string): Promise<boolean> {
  return stat(file).then((found) => found.isFile(), () => false);
}

async function confirmNewSource(action: string, missing: string | null): Promise<boolean> {
  const { response } = await dialog.showMessageBox({
    type: 'info',
    title: texts.actionSource.remake,
    message:
      missing === null
        ? texts.actionSource.unknown(action)
        : texts.actionSource.missing(action),
    detail:
      missing === null
        ? texts.actionSource.unknownDetail
        : texts.actionSource.missingDetail(missing),
    buttons: [texts.common.chooseFile, texts.common.cancel],
    cancelId: 1,
    noLink: true,
  });
  return response === 0;
}

/** Asks for a video, or for a picture that stands for its folder. */
async function chooseSource(title: string, filter: Electron.FileFilter): Promise<NewSource | null> {
  const file = await chooseFile(title, filter);
  return file !== null && isPicture(file) ? [await listPictures(path.dirname(file))] : file;
}

async function chooseFile(title: string, filter: Electron.FileFilter): Promise<string | null> {
  const { filePaths } = await dialog.showOpenDialog({
    title,
    filters: [filter],
    properties: ['openFile'],
  });
  return filePaths[0] ?? null;
}

async function chooseZipToSave(title: string, fileName: string): Promise<string | null> {
  const { canceled, filePath } = await dialog.showSaveDialog({
    title,
    defaultPath: fileName,
    filters: [{ name: texts.characterPack.file, extensions: ['zip'] }],
  });
  return canceled || filePath === '' ? null : filePath;
}

/** The local date, such as "2026-12-31". */
function today(): string {
  const now = new Date();
  const twoDigits = (value: number): string => String(value).padStart(2, '0');
  return [now.getFullYear(), twoDigits(now.getMonth() + 1), twoDigits(now.getDate())].join('-');
}

/** Whether two places differ by no more than rounding. */
function isSamePlace(a: Rect, b: Rect): boolean {
  return Math.abs(a.x - b.x) <= 2 && Math.abs(a.y - b.y) <= 2;
}

function keepReachable(bounds: Rect): Rect {
  return keepOnDisplays(
    bounds,
    screen.getAllDisplays().map((display) => display.bounds),
  );
}
