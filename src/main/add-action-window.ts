import path from 'node:path';
import { BrowserWindow } from 'electron';
import { ACTION_USES } from '../shared/action-use.ts';
import {
  ADD_ACTION_OPEN_CHANNEL,
  ADD_ACTION_SUBMIT_CHANNEL,
  type AddActionForm,
  type AddActionState,
  type PictureRange,
} from '../shared/add-action-bridge.ts';
import { findAction, type InstalledCharacter } from './character-files.ts';
import { checkNewAction } from './character-library.ts';
import { isGreenScreen, type NewAction } from './green-screen.ts';
import { ImportError } from './import-error.ts';
import { describeActions } from './manage.ts';
import { suggestActionName } from './names.ts';
import type { Pet } from './pet.ts';
import type { Pets } from './pets.ts';
import { selectPictures, type PictureSequence } from './pictures.ts';

const PRELOAD_PATH = path.join(__dirname, '../preload/add-action.cjs');

interface OpenForm {
  window: BrowserWindow;
  pet: Pet;
  /** The pet may be given another one while the window is open. */
  character: InstalledCharacter;
  /** Path of the chosen video, or of one of the pictures. */
  video: string;
  /** Paths of all pictures in order. Null for a video. */
  pictures: string[] | null;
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
    return this.#open?.pictures === null ? this.#open.video : undefined;
  }

  /** Path of a picture that the window shows, counted from 1. */
  findPicture(number: number): string | undefined {
    return this.#open?.pictures?.[number - 1];
  }

  /** Brings the window to the front. Returns false when it is not open. */
  focus(): boolean {
    if (this.#open === null) return false;
    const { window } = this.#open;
    if (window.isMinimized()) window.restore();
    window.focus();
    return true;
  }

  /** Shows the video, or `pictures` when they are not null. */
  async show(
    pet: Pet,
    character: InstalledCharacter,
    video: string,
    pictures: string[] | null,
  ): Promise<void> {
    const window = new BrowserWindow({
      width: 880,
      // Pictures have more to set.
      height: pictures === null ? 600 : 720,
      minWidth: 720,
      minHeight: 400,
      useContentSize: true,
      fullscreenable: false,
      show: false,
      title: `新增動作：${character.name}`,
      webPreferences: {
        preload: PRELOAD_PATH,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    const open: OpenForm = { window, pet, character, video, pictures };
    this.#open = open;
    window.removeMenu();
    window.on('page-title-updated', (event) => event.preventDefault());

    const { ipc } = window.webContents;
    ipc.handle(ADD_ACTION_OPEN_CHANNEL, () => this.#describe(open));
    ipc.handle(ADD_ACTION_SUBMIT_CHANNEL, async (_event, value: unknown) => {
      const form = readForm(value);
      if (form !== null) await this.#add(open, form);
    });
    window.once('closed', () => {
      this.#open = null;
    });
    window.once('ready-to-show', () => window.show());
    await window.loadURL(this.#pageUrl);
  }

  async #describe({ character, video, pictures }: OpenForm): Promise<AddActionState> {
    const current = await this.#pets.reread(character);
    const folder = path.basename(path.dirname(video));
    const name = pictures === null ? path.parse(video).name : folder;
    return {
      characterName: current.name,
      file: pictures === null ? path.basename(video) : folder,
      pictures: pictures?.map((picture) => path.basename(picture)) ?? null,
      isGreenScreen: pictures !== null || isGreenScreen(video),
      suggestedName: suggestActionName(name, [...current.videos.keys()]),
      actions: describeActions(current),
    };
  }

  async #add(open: OpenForm, form: AddActionForm): Promise<void> {
    const { window, pet, character, video, pictures } = open;
    const { id } = character;
    let sequence: PictureSequence | null = null;
    if (pictures !== null) {
      sequence = form.range && selectPictures(pictures, form.range);
      // The page does not send such a range.
      if (sequence === null) return;
    }
    const { use, folder } = form;
    let isAccepted = false;
    let greenScreen: NewAction | null = null;
    await this.#pets.changeCharacter(
      '無法新增動作',
      async () => {
        // Closed while another change was under way.
        if (window.isDestroyed()) return;
        const current = await this.#pets.library.load(id);
        if (current === null) throw new ImportError('找不到這個角色的檔案。');
        const existing = findAction(current, form.name);
        // The action may have been added while the window was open.
        if (existing !== undefined && !form.replaces) {
          throw new ImportError(`已經有叫「${existing}」的動作，請換一個名稱。`);
        }
        const action = existing ?? form.name;
        if (sequence !== null || isGreenScreen(video)) {
          // Checked now, because removing the background takes minutes.
          checkNewAction(current, action, folder);
          // Asked for now, so that the form stays when there is none.
          if (!(await this.#pets.greenScreen.hasTool())) return;
          greenScreen = { character: current, action, use, folder, video: sequence ?? video };
        } else {
          const changed = await this.#pets.library.addAction(id, action, use, video, folder);
          this.#pets.showChange(changed, pet, action);
        }
        isAccepted = true;
      },
      true,
    );
    if (!isAccepted) return;
    if (!window.isDestroyed()) window.close();
    // Shows its own window, and other characters can be changed meanwhile.
    if (greenScreen !== null) void this.#pets.greenScreen.addAction(pet, greenScreen);
  }
}

function readForm(value: unknown): AddActionForm | null {
  const { name, use, folder, replaces, range } = Object(value) as Record<string, unknown>;
  const known = ACTION_USES.find((candidate) => candidate.use === use);
  if (typeof name !== 'string' || known === undefined) return null;
  return {
    name,
    use: known.use,
    folder: typeof folder === 'string' ? folder : null,
    replaces: replaces === true,
    range: readRange(range),
  };
}

function readRange(value: unknown): PictureRange | null {
  const { first, last, rate } = Object(value) as Record<string, unknown>;
  if (typeof first !== 'number' || typeof last !== 'number' || typeof rate !== 'number') {
    return null;
  }
  return { first, last, rate };
}
