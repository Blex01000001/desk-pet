import path from 'node:path';
import { BrowserWindow, dialog } from 'electron';
import type { ActionEdit } from '../shared/action-edit.ts';
import type { Adjustment, FrameAdjustment } from '../shared/adjustment.ts';
import { ACTION_USES } from '../shared/action-use.ts';
import {
  ADD_ACTION_FOLDERS_CHANNEL,
  ADD_ACTION_OPEN_CHANNEL,
  ADD_ACTION_SUBMIT_CHANNEL,
  type AddActionForm,
  type AddActionState,
  type PictureFolderState,
  type PictureSelection,
  type SelectedPart,
} from '../shared/add-action-bridge.ts';
import { pageIn } from '../shared/language.ts';
import { isArea, type Patch, type PlacedPatch } from '../shared/patch.ts';
import { findAction, type InstalledCharacter } from './character-files.ts';
import { checkNewAction } from './character-library.ts';
import { isGreenScreen, type NewAction, type Outcome } from './green-screen.ts';
import { ImportError } from './import-error.ts';
import { describeActions } from './manage.ts';
import { suggestActionName } from './names.ts';
import type { Pet } from './pet.ts';
import type { Pets } from './pets.ts';
import {
  joinFrames,
  joinParts,
  joinPatches,
  listPictures,
  selectPart,
  sortFolders,
  splitFrames,
  splitPatches,
  type PictureFolder,
  type PictureSequence,
} from './pictures.ts';
import { language, texts } from './texts.ts';
import { fitOnDisplay, LARGE_WINDOW } from './window-size.ts';

const PRELOAD_PATH = path.join(__dirname, '../preload/add-action.cjs');

/** Path of a video, or the folders with the pictures. */
export type NewSource = string | readonly PictureFolder[];

/** An existing action whose video is made again. */
export interface RemadeAction {
  action: string;
  /** Null when it is not known what the action was made from. */
  previous: ActionEdit | null;
}

interface OpenForm {
  window: BrowserWindow;
  pet: Pet;
  /** The pet may be given another one while the window is open. */
  character: InstalledCharacter;
  /** Path of the chosen video. Null for pictures. */
  video: string | null;
  /** The id of a folder is its place here, counted from 1. */
  folders: OpenFolder[];
  /** The pictures to start with. Null for all of them. */
  selection: PictureSelection | null;
  remade: RemadeAction | null;
  /** What was chosen before, when the person comes back from the next step. */
  filled: AddActionForm | null;
  /** The settings for all frames without their own. Null for the last ones of the character. */
  adjustment: Adjustment | null;
  /** The settings of single frames of a video. */
  videoFrames: FrameAdjustment[];
  /** The covered areas of a video. */
  videoPatches: Patch[];
  /** The covered areas of pictures, which know a folder by its place in `folders`. */
  patches: PlacedPatch[];
}

interface OpenFolder extends PictureFolder {
  /** The settings that single frames had before, counted in the whole folder. */
  frames: FrameAdjustment[];
}

/** The window that shows a chosen video and asks how to add it. There is one at a time. */
export class AddActionWindow {
  readonly #pets: Pets;
  readonly #pageUrl: string;
  #open: OpenForm | null = null;

  constructor(pets: Pets, pageUrl: string) {
    this.#pets = pets;
    this.#pageUrl = pageUrl;
  }

  /** Path of the video that the window shows, if there is one. */
  get video(): string | undefined {
    return this.#open?.video ?? undefined;
  }

  /** Path of a picture that the window shows, counted from 1 in the folder with this id. */
  findPicture(folder: number, number: number): string | undefined {
    return this.#open?.folders[folder - 1]?.files[number - 1];
  }

  /** Brings the window to the front. Returns false when it is not open. */
  focus(): boolean {
    if (this.#open === null) return false;
    const { window } = this.#open;
    if (window.isMinimized()) window.restore();
    window.focus();
    return true;
  }

  /**
   * Shows a video or pictures. With `remade`, only the pictures to use can be chosen,
   * and `source` has the folders of the previous parts in the same order if it has them.
   */
  async show(
    pet: Pet,
    character: InstalledCharacter,
    source: NewSource,
    remade: RemadeAction | null = null,
  ): Promise<void> {
    const window = new BrowserWindow({
      ...fitOnDisplay(LARGE_WINDOW),
      minWidth: 760,
      minHeight: 480,
      useContentSize: true,
      fullscreenable: false,
      show: false,
      title:
        remade === null
          ? texts.addAction.titleOf(character.name)
          : texts.addAction.remakeTitleOf(character.name),
      webPreferences: {
        preload: PRELOAD_PATH,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    const open: OpenForm = {
      window,
      pet,
      character,
      video: typeof source === 'string' ? source : null,
      ...(typeof source === 'string'
        ? { folders: [], selection: null, patches: [] }
        : startWith(source, remade?.previous ?? null)),
      remade,
      filled: null,
      adjustment: remade?.previous?.adjustment ?? null,
      videoFrames: [],
      videoPatches: [],
    };
    this.#open = open;
    window.removeMenu();
    window.on('page-title-updated', (event) => event.preventDefault());

    const { ipc } = window.webContents;
    ipc.handle(ADD_ACTION_OPEN_CHANNEL, () => this.#describe(open));
    ipc.handle(ADD_ACTION_SUBMIT_CHANNEL, async (_event, value: unknown) => {
      const form = readForm(value);
      if (form !== null) await this.#add(open, form);
    });
    ipc.handle(ADD_ACTION_FOLDERS_CHANNEL, () => this.#addFolders(open));
    window.once('closed', () => {
      if (this.#open === open) this.#open = null;
    });
    window.once('ready-to-show', () => window.show());
    await window.loadURL(pageIn(language, this.#pageUrl));
  }

  async #describe({
    character,
    video,
    folders,
    selection,
    remade,
    filled,
  }: OpenForm): Promise<AddActionState> {
    const current = await this.#pets.reread(character);
    const name = video === null ? path.basename(folders[0]!.path) : path.parse(video).name;
    return {
      characterName: current.name,
      file: video && path.basename(video),
      folders: folders.map(describeFolder),
      selection: filled?.selection ?? selection,
      isGreenScreen: video === null || isGreenScreen(video),
      suggestedName: suggestActionName(name, [...current.videos.keys()]),
      editedAction: remade?.action ?? null,
      filled,
      actions: describeActions(current),
    };
  }

  /** Asks for more folders and returns those that have pictures. */
  async #addFolders({ window, folders }: OpenForm): Promise<PictureFolderState[]> {
    const last = folders.at(-1);
    const { filePaths } = await dialog.showOpenDialog(window, {
      title: texts.addAction.addFoldersHint,
      ...(last !== undefined && { defaultPath: path.dirname(last.path) }),
      properties: ['openDirectory', 'multiSelections'],
    });
    const added: PictureFolderState[] = [];
    const problems: string[] = [];
    for (const folder of sortFolders(filePaths)) {
      try {
        folders.push({ ...(await listPictures(folder)), frames: [] });
        added.push(describeFolder(folders.at(-1)!, folders.length - 1));
      } catch (error) {
        console.error('Could not add a folder:', error);
        problems.push(
          error instanceof ImportError
            ? error.message
            : texts.addAction.unreadableFolder(path.basename(folder)),
        );
      }
    }
    if (problems.length > 0 && !window.isDestroyed()) {
      await dialog.showMessageBox(window, {
        type: 'error',
        title: texts.addAction.addFoldersTitle,
        message: texts.addAction.foldersLeftOut,
        detail: problems.join('\n'),
      });
    }
    return added;
  }

  async #add(open: OpenForm, form: AddActionForm): Promise<void> {
    const { window, pet, character, video, folders, remade } = open;
    const { id } = character;
    let sequence: PictureSequence | null = null;
    const parts = form.selection?.parts ?? [];
    if (video === null) {
      sequence = selectPictures(folders, form.selection);
      // The page does not send such a selection.
      if (sequence === null) return;
    }
    const use = remade === null ? form.use : null;
    const folder = remade === null ? form.folder : null;
    const name = remade?.action ?? form.name;
    let isAccepted = false;
    let greenScreen: NewAction | null = null;
    await this.#pets.changeCharacter(
      remade === null ? texts.addAction.failed : texts.actionSource.remakeFailed,
      async () => {
        // Closed while another change was under way.
        if (window.isDestroyed()) return;
        const current = await this.#pets.library.load(id);
        if (current === null) throw new ImportError(texts.errors.noCharacter);
        const existing = findAction(current, name);
        if (existing === undefined && remade !== null) {
          throw new ImportError(texts.errors.noAction(name));
        }
        // The action may have been added while the window was open.
        if (existing !== undefined && remade === null && !form.replaces) {
          throw new ImportError(texts.errors.actionTaken(existing));
        }
        const action = existing ?? name;
        const source = sequence ?? video!;
        if (typeof source !== 'string' || isGreenScreen(source)) {
          // Checked now, because removing the background takes minutes.
          checkNewAction(current, action, folder);
          // Asked for now, so that the form stays when there is none.
          if (!(await this.#pets.greenScreen.hasTool())) return;
          greenScreen = {
            character: current,
            action,
            use,
            folder,
            video: source,
            isRemade: remade !== null,
            keying: open.adjustment && {
              adjustment: open.adjustment,
              frames:
                sequence === null
                  ? open.videoFrames
                  : joinFrames(sequence, parts.map(({ folder }) => folders[folder - 1]!.frames)),
              patches:
                sequence === null
                  ? open.videoPatches
                  : joinPatches(sequence, open.patches, placesOf(parts)),
            },
          };
        } else {
          const changed = await this.#pets.library.addAction(id, action, use, source, folder);
          this.#pets.showChange(changed, pet, action);
        }
        isAccepted = true;
      },
      true,
    );
    if (!isAccepted) return;
    if (greenScreen === null) {
      if (!window.isDestroyed()) window.close();
      return;
    }
    // The next step is shown in this window, and other characters can be changed meanwhile.
    const outcome: Outcome = await this.#pets.greenScreen.addAction(pet, greenScreen, {
      window,
      onStart: () => {
        // From now on, another action can be chosen.
        if (this.#open === open) this.#open = null;
      },
    });
    if (outcome.kind !== 'back' || window.isDestroyed()) return;
    if (this.#open !== null && this.#open !== open) {
      // Another one was opened after the conversion had started, which then failed.
      window.close();
      return;
    }
    this.#open = open;
    open.filled = form;
    const { adjustment, frames, patches } = outcome.keying;
    open.adjustment = adjustment;
    if (sequence === null) {
      open.videoFrames = frames;
      open.videoPatches = patches;
    } else {
      const framesOfParts = splitFrames(sequence, frames);
      parts.forEach(({ folder }, index) => {
        folders[folder - 1]!.frames = framesOfParts[index]!;
      });
      open.patches = splitPatches(sequence, patches, placesOf(parts));
    }
    await window.loadURL(pageIn(language, this.#pageUrl));
  }
}

function readForm(value: unknown): AddActionForm | null {
  const { name, use, folder, replaces, selection } = Object(value) as Record<string, unknown>;
  const known = ACTION_USES.find((candidate) => candidate === use);
  if (typeof name !== 'string' || known === undefined) return null;
  return {
    name,
    use: known,
    folder: typeof folder === 'string' ? folder : null,
    replaces: replaces === true,
    selection: readSelection(selection),
  };
}

/** Whether the numbers fit the pictures is up to `selectPictures`. */
function readSelection(value: unknown): PictureSelection | null {
  const { parts, rate } = Object(value) as Record<string, unknown>;
  if (typeof rate !== 'number' || !Array.isArray(parts)) return null;
  const known = parts.flatMap((part): SelectedPart[] => {
    const { folder, first, last } = Object(part) as Record<string, unknown>;
    return typeof folder === 'number' && typeof first === 'number' && typeof last === 'number'
      ? [{ folder, first, last }]
      : [];
  });
  return known.length < parts.length ? null : { parts: known, rate };
}

/** The places of the folders of the parts, counted from 0. */
function placesOf(parts: readonly SelectedPart[]): number[] {
  return parts.map(({ folder }) => folder - 1);
}

function selectPictures(
  folders: readonly PictureFolder[],
  selection: PictureSelection | null,
): PictureSequence | null {
  if (selection === null) return null;
  const parts = selection.parts.map(({ folder, first, last }) => {
    const known = folders[folder - 1];
    return known === undefined ? null : selectPart(known, first, last);
  });
  return joinParts(parts, selection.rate);
}

/** Starts with what was used before, as far as it is still there. */
function startWith(
  folders: readonly PictureFolder[],
  previous: ActionEdit | null,
): Pick<OpenForm, 'folders' | 'selection' | 'patches'> {
  const source = previous?.source;
  const patches = previous?.patches ?? [];
  const parts = source?.kind === 'pictures' ? source.parts : [];
  if (source?.kind !== 'pictures' || parts.length !== folders.length) {
    return {
      folders: folders.map((folder) => ({ ...folder, frames: [] })),
      selection: null,
      // The others belong to pictures that are not known any more.
      patches: patches.filter((patch) => isArea(patch) && patch.spans === null),
    };
  }
  return {
    folders: folders.map((folder, index) => ({ ...folder, frames: parts[index]!.frames })),
    patches,
    selection: {
      parts: folders.map((folder, index) => {
        const { first, last } = parts[index]!;
        const isThere = selectPart(folder, first, last) !== null;
        const range = isThere ? { first, last } : { first: 1, last: folder.files.length };
        return { folder: index + 1, ...range };
      }),
      rate: source.rate,
    },
  };
}

function describeFolder({ path: folder, files }: PictureFolder, index: number): PictureFolderState {
  return {
    id: index + 1,
    name: path.basename(folder),
    pictures: files.map((file) => path.basename(file)),
  };
}
