import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { dialog, type BrowserWindow } from 'electron';
import { DEFAULT_ADJUSTMENT, moveFrames, type Adjustment, type Keying } from '../shared/adjustment.ts';
import type { ActionEdit } from '../shared/action-edit.ts';
import type { ActionUse } from '../shared/action-use.ts';
import type { GreenScreenView } from '../shared/green-screen-bridge.ts';
import type { ToolState } from '../shared/settings-bridge.ts';
import { readableName } from './character-config.ts';
import type { InstalledCharacter } from './character-files.ts';
import { FIRST_ACTION } from './character-library.ts';
import {
  findTool,
  runTool,
  writePictureList,
  type GreenScreenTool,
  type Standard,
  type ToolResult,
} from './green-screen-tool.ts';
import { GreenScreenWindow } from './green-screen-window.ts';
import { ImportError } from './import-error.ts';
import type { Pet } from './pet.ts';
import type { Pets } from './pets.ts';
import type { PictureSequence } from './pictures.ts';
import type { GreenScreenSettings } from './settings.ts';

export interface NewAction {
  character: InstalledCharacter;
  action: string;
  /** Null for a new video of an existing action, which keeps its use. */
  use: ActionUse | null;
  /** The folder of a new action. Null when it goes into none. */
  folder: string | null;
  /** Path of a video, or pictures. */
  video: string | PictureSequence;
  /**
   * What the action was made from before, when it is made again. It starts with
   * the same settings and stays lined up with the other actions.
   */
  previous?: ActionEdit | null;
  /** What to start with instead, after going back. Its frames are counted like those of an edit. */
  keying?: Keying | null;
}

/** The window of an earlier step, which this work continues in. */
export interface EarlierStep {
  window: BrowserWindow;
  /** Called when the person can no longer go back. */
  onStart(): void;
}

/** How the work on an action ended. */
export type Outcome =
  /** Nothing has happened to the window of the earlier step. */
  | { kind: 'refused' }
  /** The window of the earlier step has to show that step again. */
  | { kind: 'back'; keying: Keying }
  | { kind: 'ended' };

/** What a run of the tool led to, with the path of the finished video. */
type Conversion =
  | Exclude<ToolResult, { kind: 'done' }>
  | { kind: 'back' }
  | { kind: 'done'; warnings: string[]; video: string };

/** Turns green-screen videos into characters and actions, one at a time. */
export class GreenScreen {
  readonly #pets: Pets;
  readonly #pageUrl: string;
  /** Holds the video while the tool writes it. */
  readonly #workFolder: string;
  #settings: GreenScreenSettings = { toolFolder: null, toolNames: {}, adjustments: {} };
  #window: GreenScreenWindow | null = null;

  constructor(pets: Pets, pageUrl: string, workFolder: string) {
    this.#pets = pets;
    this.#pageUrl = pageUrl;
    this.#workFolder = workFolder;
  }

  get settings(): GreenScreenSettings {
    return this.#settings;
  }

  restore(settings: GreenScreenSettings): void {
    this.#settings = settings;
  }

  async describeTool(): Promise<ToolState> {
    const { toolFolder } = this.#settings;
    if (toolFolder === null) return { folder: null, problem: null };
    const problem = await findTool(toolFolder).then(() => null, explain);
    return { folder: toolFolder, problem };
  }

  /** Whether there is a tool to use, after asking for its folder when it is needed. */
  async hasTool(): Promise<boolean> {
    return (await this.#getTool()) !== null;
  }

  /** Lets the person choose the folder of the tool. Returns null when none was accepted. */
  async chooseTool(): Promise<GreenScreenTool | null> {
    const { filePaths } = await dialog.showOpenDialog({
      title: '選擇去背工具的資料夾',
      properties: ['openDirectory'],
    });
    const folder = filePaths[0];
    if (folder === undefined) return null;
    try {
      const tool = await findTool(folder);
      this.#update({ toolFolder: tool.folder });
      return tool;
    } catch (error) {
      await dialog.showMessageBox({
        type: 'error',
        title: '去背工具',
        message: '無法使用這個資料夾',
        detail: explain(error),
      });
      return null;
    }
  }

  /** Asks for a name and an idle video, creates the character and gives it to `pet`. */
  async createCharacter(pet: Pet): Promise<void> {
    await this.#work('新增角色', { kind: 'create' }, async (tool, window) => {
      // Kept for another try after a failure.
      let keying: Keying = { adjustment: DEFAULT_ADJUSTMENT, frames: [] };
      const convert = (video: string, standard: Standard): Promise<Conversion | null> =>
        this.#convert(tool, window, '無法新增角色', video, standard, {
          keying,
          canGoBack: true,
          keep: (chosen) => {
            keying = chosen;
          },
        });
      while (true) {
        const answer = await window.ask({ kind: 'create' });
        if (answer === null) return;
        const name = readableName(answer.name);
        const { video } = answer;
        if (name === null || video === null) continue;
        if (await this.#isTaken(name)) {
          await this.#explain(window, '無法新增角色', `已經有叫「${name}」的角色，請換一個名稱。`);
          continue;
        }

        const standard: Standard = { kind: 'new', name, measure: video, replace: false };
        let result = await convert(video, standard);
        if (result?.kind === 'taken') {
          const choice = await askAboutTaken(window, name);
          if (choice === null) continue;
          result = await convert(
            video,
            choice === 'reuse' ? { kind: 'known', name } : { ...standard, replace: true },
          );
        }
        if (result?.kind === 'cancelled') return;
        if (result?.kind !== 'done') continue;

        const { video: finished, warnings } = result;
        let created = false;
        await this.#pets.changeCharacter(
          '無法新增角色',
          async () => {
            const character = await this.#pets.library.create(name, finished);
            created = true;
            await this.#pets.edits
              .record(character, FIRST_ACTION, describeEdit(video, keying))
              .catch((error: unknown) => console.error('Could not save the edit:', error));
            this.#remember(character, name, keying.adjustment);
            pet.switchTo(character);
          },
          true,
        );
        if (created) await this.#finish(window, `已新增「${name}」`, warnings);
        return;
      }
    });
  }

  /**
   * Adds a video to a character and plays it on `pet` if it still shows that character.
   * With an earlier step, the person can go back to it until the conversion starts.
   */
  async addAction(
    pet: Pet,
    { character, action, use, folder, video, previous = null, keying: chosen = null }: NewAction,
    step: EarlierStep | null = null,
  ): Promise<Outcome> {
    const { id, name: characterName } = character;
    const title = use === null ? '更換影片' : '新增動作';
    let keying: Keying = chosen ??
      previous ?? { adjustment: this.#settings.adjustments[id] ?? DEFAULT_ADJUSTMENT, frames: [] };
    let isBack = false;
    const goBack = (window: GreenScreenWindow): void => {
      if (step === null || window.signal.aborted) return;
      isBack = true;
      window.release();
    };
    const start = adjusting(video, keying, step !== null);
    const isDone = await this.#work(title, start, async (tool, window) => {
      const failure = `無法${title}`;
      const known = this.#settings.toolNames[id] ?? characterName;
      let standard: Standard = { kind: 'known', name: known };
      let form: GreenScreenView | null = null;
      while (true) {
        const result = await this.#convert(tool, window, failure, video, standard, {
          keying,
          canGoBack: step !== null,
          keep: (kept, isStarting) => {
            keying = kept;
            if (isStarting) step?.onStart();
          },
        });
        if (result?.kind === 'cancelled') return;
        if (result?.kind === 'back') return goBack(window);
        if (result?.kind === 'done') {
          const { video: finished, warnings } = result;
          let added = false;
          await this.#pets.changeCharacter(
            failure,
            async () => {
              const { library, alignments } = this.#pets;
              const before = previous === null ? null : await library.load(id);
              const alignment = before === null ? null : await alignments.load(before);
              const changed = await library.addAction(id, action, use, finished, folder);
              added = true;
              // The new video is already in use, so a failure here must not look like one of it.
              try {
                if (alignment !== null) await alignments.save(changed, alignment);
                await this.#pets.edits.record(changed, action, describeEdit(video, keying));
              } catch (error) {
                console.error('Could not save what belongs to the action:', error);
              }
              this.#remember(changed, standard.name, keying.adjustment);
              if (pet.character.id === id) pet.switchTo(changed, action);
              this.#pets.updateOthers(changed, pet);
            },
            true,
          );
          if (added) {
            const message =
              use === null
                ? `已更換「${characterName}」的「${action}」`
                : `已把「${action}」加到「${characterName}」`;
            await this.#finish(window, message, warnings, pet.character.id !== id);
          }
          return;
        }

        if (result?.kind === 'unknown') {
          form = { kind: 'measure', characterName, known: result.known };
        }
        // Nothing was asked here, so only the earlier step can correct it.
        if (form === null) return goBack(window);
        const answer = await window.ask(form);
        if (answer === null) return;
        if (answer.sameAs !== null) standard = { kind: 'known', name: answer.sameAs };
        else if (answer.video !== null) {
          // Only a name that the tool does not know gets this far.
          standard = { kind: 'new', name: known, measure: answer.video, replace: true };
        }
      }
    }, step?.window);
    if (isBack) return { kind: 'back', keying };
    return { kind: isDone ? 'ended' : 'refused' };
  }

  /**
   * Runs one piece of work at a time, with the tool and a window, which is `host` if
   * given. Returns false when it could not begin.
   */
  async #work(
    title: string,
    view: GreenScreenView,
    work: (tool: GreenScreenTool, window: GreenScreenWindow) => Promise<void>,
    host: BrowserWindow | null = null,
  ): Promise<boolean> {
    if (this.#window !== null) {
      this.#window.focus();
      await this.#explain(
        this.#window,
        '還在處理另一支影片',
        '一次只能處理一支。請等它完成，或先取消它。',
        'info',
      );
      return false;
    }
    const tool = await this.#getTool();
    // Another one may have started while the folder was being chosen.
    if (tool === null || this.#window !== null || host?.isDestroyed()) return false;
    const window = new GreenScreenWindow(this.#pageUrl, title, view, host);
    this.#window = window;
    try {
      await work(tool, window);
    } catch (error) {
      console.error('Could not finish the work on a green-screen video:', error);
      await this.#explain(window, `無法${title}`, explain(error));
    } finally {
      if (!window.isReleased) window.close();
      await this.#cleanUp().catch((error: unknown) => console.warn(error));
      this.#window = null;
    }
    return true;
  }

  /** Returns the tool, and asks for its folder when it is not known or not there any more. */
  async #getTool(): Promise<GreenScreenTool | null> {
    const { toolFolder } = this.#settings;
    let detail = '用綠幕影片時，桌寵會執行另外下載的去背工具。請選它解壓縮後的資料夾，只需要選一次。';
    if (toolFolder !== null) {
      try {
        return await findTool(toolFolder);
      } catch (error) {
        detail = `${explain(error)}\n\n目前的資料夾：${toolFolder}`;
      }
    }
    const { response } = await dialog.showMessageBox({
      type: 'info',
      title: '去背工具',
      message: '請選擇去背工具的資料夾',
      detail,
      buttons: ['選擇資料夾…', '取消'],
      cancelId: 1,
      noLink: true,
    });
    return response === 0 ? this.chooseTool() : null;
  }

  /**
   * Lets the person adjust the result, starting with `keying`, then runs the tool and
   * shows how far it is. `keep` gets what they chose, also when they go back. Returns
   * null after explaining a failure.
   */
  async #convert(
    tool: GreenScreenTool,
    window: GreenScreenWindow,
    failure: string,
    video: string | PictureSequence,
    standard: Standard,
    {
      keying,
      canGoBack,
      keep,
    }: {
      keying: Keying;
      canGoBack: boolean;
      keep: (keying: Keying, isStarting: boolean) => void;
    },
  ): Promise<Conversion | null> {
    // Only measuring takes long enough to show how far it is.
    window.show(
      standard.kind === 'new' ? working(video, 'measure') : adjusting(video, keying, canGoBack),
    );
    const signal = window.startRun();
    try {
      await this.#cleanUp();
      await mkdir(this.#workFolder, { recursive: true });
      let input = video;
      if (typeof input !== 'string') {
        const list = path.join(this.#workFolder, 'pictures.json');
        await writePictureList(list, input);
        input = list;
      }
      const output = path.join(this.#workFolder, 'video.webm');
      const result = await runTool(
        tool,
        { video: input, output, standard },
        signal,
        async (trial) => {
          const view = adjusting(video, keying, canGoBack, trial.total);
          const picture = path.join(this.#workFolder, 'preview.png');
          const chosen = await window.adjust(view, trial, picture);
          if (chosen !== null) {
            keep(moveFrames(chosen, framesBefore(video)), true);
            window.show(working(video, 'convert'));
          }
          return chosen;
        },
        ({ stage, fraction }) => window.show(working(video, stage, fraction)),
      );
      if (window.leftWith !== null) {
        keep(moveFrames(window.leftWith, framesBefore(video)), false);
        return { kind: 'back' };
      }
      if (result.kind !== 'done') return result;
      window.show(working(video, 'save'));
      return { ...result, video: output };
    } catch (error) {
      console.error('Could not convert a green-screen video:', error);
      await this.#explain(window, failure, explain(error));
      return null;
    }
  }

  async #finish(
    window: GreenScreenWindow,
    message: string,
    warnings: readonly string[],
    always = false,
  ): Promise<void> {
    window.close();
    if (warnings.length === 0 && !always) return;
    await dialog.showMessageBox({
      type: warnings.length === 0 ? 'info' : 'warning',
      title: '去背工具',
      message: warnings.length === 0 ? message : `${message}，但請檢查一下`,
      detail: warnings.join('\n'),
    });
  }

  async #explain(
    window: GreenScreenWindow,
    message: string,
    detail: string,
    type: 'error' | 'info' = 'error',
  ): Promise<void> {
    await window.message({ type, title: '去背工具', message, detail });
  }

  async #isTaken(name: string): Promise<boolean> {
    const characters = [this.#pets.defaultCharacter, ...(await this.#pets.library.list())];
    return characters.some((character) => character.name === name);
  }

  /**
   * Keeps what the next action of a character starts with. The tool knows characters
   * by name, and a pack can have another one than the tool.
   */
  #remember({ id }: InstalledCharacter, toolName: string, adjustment: Adjustment): void {
    const { toolNames, adjustments } = this.#settings;
    this.#update({
      toolNames: { ...toolNames, [id]: toolName },
      adjustments: { ...adjustments, [id]: adjustment },
    });
  }

  #update(changes: Partial<GreenScreenSettings>): void {
    this.#settings = { ...this.#settings, ...changes };
    this.#pets.save();
  }

  /** The video encoder can hold its file for a moment after a cancelled run. */
  #cleanUp(): Promise<void> {
    return rm(this.#workFolder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}

/** Tells whether the background of a chosen video has to be removed. */
export function isGreenScreen(videoPath: string): boolean {
  return path.extname(videoPath).toLowerCase() === '.mp4';
}

/** How many pictures of the folder are left out before the first one that is used. */
function framesBefore(video: string | PictureSequence): number {
  return typeof video === 'string' ? 0 : video.first - 1;
}

function describeEdit(
  video: string | PictureSequence,
  { adjustment, frames }: Keying,
): ActionEdit {
  if (typeof video === 'string') return { source: video, range: null, adjustment, frames };
  const { files, first, rate } = video;
  return {
    source: path.dirname(files[0]!),
    range: { first, last: first + files.length - 1, rate },
    adjustment,
    frames,
  };
}

/** `keying` counts its frames in the whole video or folder, but the view in what is used of it. */
function adjusting(
  video: string | PictureSequence,
  keying: Keying,
  canGoBack: boolean,
  total: number | null = null,
): Extract<GreenScreenView, { kind: 'adjust' }> {
  const count = typeof video === 'string' ? (total ?? undefined) : video.files.length;
  return {
    kind: 'adjust',
    file: fileName(video),
    total,
    keying: moveFrames(keying, -framesBefore(video), count),
    canGoBack,
  };
}

function working(
  video: string | PictureSequence,
  stage: Extract<GreenScreenView, { kind: 'working' }>['stage'],
  fraction: number | null = null,
): GreenScreenView {
  return { kind: 'working', file: fileName(video), stage, fraction };
}

function fileName(video: string | PictureSequence): string {
  return typeof video === 'string' ? path.basename(video) : video.name;
}

function explain(error: unknown): string {
  return error instanceof ImportError
    ? error.message
    : '讀取或寫入檔案時發生問題，請確認磁碟空間後再試一次。';
}

/** The tool remembers a character of this name, such as one made with its BAT file. */
async function askAboutTaken(
  window: GreenScreenWindow,
  name: string,
): Promise<'reuse' | 'replace' | null> {
  const response = await window.message({
    type: 'question',
    title: '新增角色',
    message: `去背工具已經記得「${name}」的大小和腳底位置`,
    detail: '是同一個角色就沿用。重新量會取代原本記得的，之後的動作都以這支影片為準。',
    buttons: ['沿用', '重新量', '取消'],
    cancelId: 2,
    noLink: true,
  });
  return response === 0 ? 'reuse' : response === 1 ? 'replace' : null;
}
