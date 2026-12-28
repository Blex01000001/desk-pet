import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { dialog, type BrowserWindow } from 'electron';
import { DEFAULT_ADJUSTMENT, type Keying } from '../shared/adjustment.ts';
import type { ActionEdit } from '../shared/action-edit.ts';
import type { ActionUse } from '../shared/action-use.ts';
import type { GreenScreenView } from '../shared/green-screen-bridge.ts';
import { pageIn } from '../shared/language.ts';
import { isArea, type Patch, type PlacedPatch } from '../shared/patch.ts';
import type { Crop } from '../shared/placement.ts';
import type { ToolState } from '../shared/settings-bridge.ts';
import { readableName } from './character-config.ts';
import type { InstalledCharacter } from './character-files.ts';
import { FIRST_ACTION } from './character-library.ts';
import {
  findTool,
  runTool,
  updateTool,
  writePictureList,
  type GreenScreenTool,
  type Standard,
  type ToolResult,
  type Trial,
} from './green-screen-tool.ts';
import { GreenScreenWindow } from './green-screen-window.ts';
import { ImportError } from './import-error.ts';
import type { Pet } from './pet.ts';
import type { Pets } from './pets.ts';
import { filesOf, nameOf, splitFrames, splitPatches, type PictureSequence } from './pictures.ts';
import type { GreenScreenSettings } from './settings.ts';
import { language, texts } from './texts.ts';
import { readCrop } from './tool-crops.ts';

export interface NewAction {
  character: InstalledCharacter;
  action: string;
  /** Null for a new video of an existing action, which keeps its use. */
  use: ActionUse | null;
  /** The folder of a new action. Null when it goes into none. */
  folder: string | null;
  /** Path of a video, or pictures. */
  video: string | PictureSequence;
  /** Whether the action is made again. It then stays lined up with the other actions. */
  isRemade?: boolean;
  /** The settings to start with. Null for the last ones of the character. */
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
  #settings: GreenScreenSettings = { toolFolder: null, toolNames: {}, adjustments: {}, patches: {} };
  #window: GreenScreenWindow | null = null;
  /** Ends when the tool is not being updated any more. */
  #toolUpdate: Promise<void> = Promise.resolve();
  /** The folder of a tool whose newest version needs more than an update can bring. */
  #incompleteFolder: string | null = null;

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

  /** Updates the tool in the background. Work that needs it waits until that is done. */
  startToolUpdate(): void {
    const { toolFolder } = this.#settings;
    if (toolFolder === null) return;
    this.#toolUpdate = (async () => {
      const tool = await findTool(toolFolder).catch(() => null);
      if (tool !== null && (await updateTool(tool)) === 'needs-all') {
        this.#incompleteFolder = toolFolder;
      }
    })();
  }

  async describeTool(): Promise<ToolState> {
    const { toolFolder } = this.#settings;
    if (toolFolder === null) return { folder: null, problem: null };
    const problem = await findTool(toolFolder).then(() => null, explain);
    const advice = toolFolder === this.#incompleteFolder ? texts.toolErrors.needsAll : null;
    return { folder: toolFolder, problem: problem ?? advice };
  }

  /** Returns which part of its videos the tool keeps for a character, if it knows that. */
  async findCrop({ id, name }: InstalledCharacter): Promise<Crop | null> {
    const { toolFolder, toolNames } = this.#settings;
    return toolFolder === null ? null : readCrop(toolFolder, toolNames[id] ?? name);
  }

  /** Whether there is a tool to use, after asking for its folder when it is needed. */
  async hasTool(): Promise<boolean> {
    return (await this.#getTool()) !== null;
  }

  /** Lets the person choose the folder of the tool. Returns null when none was accepted. */
  async chooseTool(): Promise<GreenScreenTool | null> {
    const { filePaths } = await dialog.showOpenDialog({
      title: texts.greenScreen.chooseTool,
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
        title: texts.greenScreen.title,
        message: texts.greenScreen.badFolder,
        detail: explain(error),
      });
      return null;
    }
  }

  /** Asks for a name and an idle video, creates the character and gives it to `pet`. */
  async createCharacter(pet: Pet): Promise<void> {
    const failure = texts.greenScreen.createFailed;
    await this.#work(texts.greenScreen.create, failure, { kind: 'create' }, async (tool, window) => {
      // Kept for another try after a failure.
      let keying: Keying = { adjustment: DEFAULT_ADJUSTMENT, frames: [], patches: [] };
      const convert = (video: string, standard: Standard): Promise<Conversion | null> =>
        this.#convert(tool, window, failure, video, standard, {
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
          await this.#explain(window, failure, texts.greenScreen.nameTaken(name));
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
          failure,
          async () => {
            const character = await this.#pets.library.create(name, finished);
            created = true;
            await this.#pets.edits
              .record(character, FIRST_ACTION, describeEdit(video, keying))
              .catch((error: unknown) => console.error('Could not save the edit:', error));
            this.#remember(character, name, keying);
            pet.switchTo(character);
          },
          true,
        );
        if (created) await this.#finish(window, texts.greenScreen.created(name), warnings);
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
    { character, action, use, folder, video, isRemade = false, keying: chosen = null }: NewAction,
    step: EarlierStep | null = null,
  ): Promise<Outcome> {
    const { id, name: characterName } = character;
    const title = use === null ? texts.greenScreen.replaceVideo : texts.addAction.title;
    const failure = use === null ? texts.actionSource.replaceFailed : texts.addAction.failed;
    let keying: Keying = chosen ?? {
      adjustment: this.#settings.adjustments[id] ?? DEFAULT_ADJUSTMENT,
      frames: [],
      patches: [],
    };
    const lastPatches = this.#settings.patches[id] ?? [];
    let isBack = false;
    const goBack = (window: GreenScreenWindow): void => {
      if (step === null || window.signal.aborted) return;
      isBack = true;
      window.release();
    };
    const start = adjusting(video, keying, { canGoBack: step !== null, lastPatches });
    const isDone = await this.#work(title, failure, start, async (tool, window) => {
      const known = this.#settings.toolNames[id] ?? characterName;
      let standard: Standard = { kind: 'known', name: known };
      let form: GreenScreenView | null = null;
      while (true) {
        const result = await this.#convert(tool, window, failure, video, standard, {
          keying,
          canGoBack: step !== null,
          lastPatches,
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
              const before = isRemade ? await library.load(id) : null;
              const alignment = before === null ? null : await alignments.load(before);
              const usual = before === null ? null : await alignments.findUsual(before);
              const changed = await library.addAction(id, action, use, finished, folder);
              added = true;
              // The new video is already in use, so a failure here must not look like one of it.
              try {
                if (alignment !== null && usual !== null) {
                  await alignments.keep(changed, alignment, action, usual);
                }
                await this.#pets.edits.record(changed, action, describeEdit(video, keying));
              } catch (error) {
                console.error('Could not save what belongs to the action:', error);
              }
              this.#remember(changed, standard.name, keying);
              if (pet.character.id === id) pet.switchTo(changed, action);
              this.#pets.updateOthers(changed, pet);
            },
            true,
          );
          if (added) {
            const message =
              use === null
                ? texts.greenScreen.replaced(characterName, action)
                : texts.greenScreen.added(characterName, action);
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
    failure: string,
    view: GreenScreenView,
    work: (tool: GreenScreenTool, window: GreenScreenWindow) => Promise<void>,
    host: BrowserWindow | null = null,
  ): Promise<boolean> {
    if (this.#window !== null) {
      this.#window.focus();
      await this.#explain(
        this.#window,
        texts.greenScreen.busy,
        texts.greenScreen.busyDetail,
        'info',
      );
      return false;
    }
    const tool = await this.#getTool();
    // Another one may have started while the folder was being chosen.
    if (tool === null || this.#window !== null || host?.isDestroyed()) return false;
    const window = new GreenScreenWindow(pageIn(language, this.#pageUrl), title, view, host);
    this.#window = window;
    try {
      await work(tool, window);
    } catch (error) {
      console.error('Could not finish the work on a green-screen video:', error);
      await this.#explain(window, failure, explain(error));
    } finally {
      if (!window.isReleased) window.close();
      await this.#cleanUp().catch((error: unknown) => console.warn(error));
      this.#window = null;
    }
    return true;
  }

  /** Returns the tool, and asks for its folder when it is not known or not there any more. */
  async #getTool(): Promise<GreenScreenTool | null> {
    await this.#toolUpdate;
    const { toolFolder } = this.#settings;
    let detail = texts.greenScreen.askForToolDetail;
    if (toolFolder !== null) {
      try {
        return await findTool(toolFolder);
      } catch (error) {
        detail = texts.greenScreen.currentFolder(explain(error), toolFolder);
      }
    }
    const { response } = await dialog.showMessageBox({
      type: 'info',
      title: texts.greenScreen.title,
      message: texts.greenScreen.askForTool,
      detail,
      buttons: [texts.common.chooseFolder, texts.common.cancel],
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
      lastPatches = [],
      keep,
    }: {
      keying: Keying;
      canGoBack: boolean;
      lastPatches?: Patch[];
      keep: (keying: Keying, isStarting: boolean) => void;
    },
  ): Promise<Conversion | null> {
    const start = {
      canGoBack,
      lastPatches,
      isMeasured: standard.kind === 'new' && standard.measure === video,
    };
    // Only measuring takes long enough to show how far it is.
    window.show(
      standard.kind === 'new' ? working(video, 'measure') : adjusting(video, keying, start),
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
          const view = adjusting(video, keying, start, trial);
          const picture = path.join(this.#workFolder, 'preview.png');
          const chosen = await window.adjust(view, trial, picture);
          if (chosen !== null) {
            keep(chosen, true);
            window.show(working(video, 'convert'));
          }
          return chosen;
        },
        ({ stage, fraction }) => window.show(working(video, stage, fraction)),
      );
      if (window.leftWith !== null) {
        keep(window.leftWith, false);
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
      title: texts.greenScreen.title,
      message: warnings.length === 0 ? message : texts.greenScreen.withWarnings(message),
      detail: warnings.join('\n'),
    });
  }

  async #explain(
    window: GreenScreenWindow,
    message: string,
    detail: string,
    type: 'error' | 'info' = 'error',
  ): Promise<void> {
    await window.message({ type, title: texts.greenScreen.title, message, detail });
  }

  async #isTaken(name: string): Promise<boolean> {
    const characters = [this.#pets.defaultCharacter, ...(await this.#pets.library.list())];
    return characters.some((character) => character.name === name);
  }

  /**
   * Keeps what the next action of a character starts with. The tool knows characters
   * by name, and a pack can have another one than the tool.
   */
  #remember(
    { id }: InstalledCharacter,
    toolName: string,
    { adjustment, patches: chosen }: Keying,
  ): void {
    const { toolNames, adjustments, patches } = this.#settings;
    // The frames of this video mean nothing for the next one, and neither does the rest.
    const areas = chosen.filter(isArea).map((patch) => ({ ...patch, spans: null }));
    this.#update({
      toolNames: { ...toolNames, [id]: toolName },
      adjustments: { ...adjustments, [id]: adjustment },
      ...(areas.length > 0 && { patches: { ...patches, [id]: areas } }),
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

function describeEdit(
  video: string | PictureSequence,
  { adjustment, frames, patches }: Keying,
): ActionEdit {
  if (typeof video === 'string') {
    const placed = patches.map((patch): PlacedPatch =>
      patch.shape === 'spot'
        ? { ...patch, points: patch.points.map((point) => ({ ...point, part: 0 })) }
        : patch.shape === 'brush'
          ? { ...patch, strokes: patch.strokes.map((stroke) => ({ ...stroke, part: 0 })) }
          : { ...patch, spans: patch.spans?.map((span) => ({ ...span, part: 0 })) ?? null },
    );
    return { adjustment, patches: placed, source: { kind: 'video', file: video, frames } };
  }
  const framesOfParts = splitFrames(video, frames);
  const parts = video.parts.map(({ folder, files, first }, index) => ({
    folder,
    first,
    last: first + files.length - 1,
    frames: framesOfParts[index]!,
  }));
  return {
    adjustment,
    patches: splitPatches(video, patches),
    source: { kind: 'pictures', rate: video.rate, parts },
  };
}

function adjusting(
  video: string | PictureSequence,
  { adjustment, frames, patches }: Keying,
  {
    canGoBack,
    lastPatches,
    isMeasured = false,
  }: { canGoBack: boolean; lastPatches: Patch[]; isMeasured?: boolean },
  { total, picture }: Pick<Trial, 'picture'> & { total: number | null } = {
    total: null,
    picture: null,
  },
): Extract<GreenScreenView, { kind: 'adjust' }> {
  const count = typeof video === 'string' ? (total ?? Infinity) : filesOf(video).length;
  return {
    kind: 'adjust',
    file: fileName(video),
    total,
    // The video may have been replaced by a shorter one.
    keying: { adjustment, frames: frames.filter(({ frame }) => frame <= count), patches },
    canGoBack,
    picture,
    lastPatches,
    isMeasured,
    parts:
      typeof video === 'string'
        ? null
        : video.parts.map(({ folder, files, first }) => ({
            name: path.basename(folder),
            first,
            count: files.length,
          })),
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
  return typeof video === 'string' ? path.basename(video) : nameOf(video);
}

function explain(error: unknown): string {
  return error instanceof ImportError
    ? error.message
    : texts.errors.disk;
}

/** The tool remembers a character of this name, such as one made with its BAT file. */
async function askAboutTaken(
  window: GreenScreenWindow,
  name: string,
): Promise<'reuse' | 'replace' | null> {
  const response = await window.message({
    type: 'question',
    title: texts.greenScreen.create,
    message: texts.greenScreen.known(name),
    detail: texts.greenScreen.knownDetail,
    buttons: [
      texts.greenScreen.reuse,
      texts.greenScreen.measureAgain,
      texts.common.cancel,
    ],
    cancelId: 2,
    noLink: true,
  });
  return response === 0 ? 'reuse' : response === 1 ? 'replace' : null;
}
