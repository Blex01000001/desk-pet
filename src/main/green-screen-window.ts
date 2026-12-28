import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { BrowserWindow, dialog } from 'electron';
import { readKeying, type Keying } from '../shared/adjustment.ts';
import {
  GREEN_SCREEN_BACK_CHANNEL,
  GREEN_SCREEN_FOLLOW_CHANNEL,
  GREEN_SCREEN_OPEN_CHANNEL,
  GREEN_SCREEN_PREVIEW_CHANNEL,
  GREEN_SCREEN_START_CHANNEL,
  GREEN_SCREEN_SUBMIT_CHANNEL,
  GREEN_SCREEN_VIDEO_CHANNEL,
  GREEN_SCREEN_VIEW_CHANNEL,
  type FollowRequest,
  type FollowResult,
  type GreenScreenAnswer,
  type GreenScreenView,
  type PreviewRequest,
} from '../shared/green-screen-bridge.ts';
import { readColor, readPoint, readTolerance } from '../shared/patch.ts';
import type { Trial } from './green-screen-tool.ts';
import { texts } from './texts.ts';
import { fitOnDisplay, LARGE_WINDOW } from './window-size.ts';

const PRELOAD_PATH = path.join(__dirname, '../preload/green-screen.cjs');
const SMALL = { width: 480, height: 350 };
const MIN_LARGE = [760, 480] as const;

export interface Answer extends GreenScreenAnswer {
  /** Path of the chosen video. Null when none was needed. */
  video: string | null;
}

/** The window that asks for a video and shows how far the work is. Closing it cancels. */
export class GreenScreenWindow {
  readonly #window: BrowserWindow;
  readonly #cancel = new AbortController();
  #view: GreenScreenView;
  #video: string | null = null;
  #onAnswer: ((answer: Answer | null) => void) | null = null;
  #trial: { trial: Trial; file: string } | null = null;
  #onAdjusted: ((keying: Keying | null) => void) | null = null;
  /** Aborted when the person goes back to the step before. */
  #back = new AbortController();
  #leftWith: Keying | null = null;
  #isReleased = false;

  /** Continues in `host` when it is not null. That window needs the preload script of this one. */
  constructor(
    pageUrl: string,
    title: string,
    view: GreenScreenView,
    host: BrowserWindow | null = null,
  ) {
    this.#view = view;
    const window = host ?? createWindow(title, view.kind === 'adjust');
    this.#window = window;

    const { ipc } = window.webContents;
    ipc.handle(GREEN_SCREEN_OPEN_CHANNEL, () => this.#view);
    ipc.handle(GREEN_SCREEN_VIDEO_CHANNEL, () => this.#chooseVideo());
    ipc.on(GREEN_SCREEN_SUBMIT_CHANNEL, (_event, answer: unknown) => {
      const { name, sameAs } = Object(answer) as Partial<Record<keyof GreenScreenAnswer, unknown>>;
      if (typeof name !== 'string') return;
      this.#answer({ name, sameAs: typeof sameAs === 'string' ? sameAs : null, video: this.#video });
    });
    ipc.handle(GREEN_SCREEN_PREVIEW_CHANNEL, (_event, request: unknown) =>
      this.#preview(request),
    );
    ipc.handle(GREEN_SCREEN_FOLLOW_CHANNEL, (_event, request: unknown) => this.#follow(request));
    ipc.on(GREEN_SCREEN_START_CHANNEL, (_event, keying: unknown) =>
      this.#adjusted(readKeying(keying)),
    );
    ipc.on(GREEN_SCREEN_BACK_CHANNEL, (_event, keying: unknown) => {
      // Too late once the conversion has started.
      if (this.#view.kind !== 'adjust') return;
      this.#leftWith = readKeying(keying);
      this.#back.abort();
      this.#adjusted(null);
    });
    window.once('closed', this.#onClosed);
    if (host === null) window.once('ready-to-show', () => window.show());
    window.loadURL(pageUrl).catch((error: unknown) => {
      // Also happens when the window is closed right away.
      if (!window.isDestroyed()) console.error('Could not show the green-screen window:', error);
    });
  }

  /** Aborted once the window is closed. */
  get signal(): AbortSignal {
    return this.#cancel.signal;
  }

  /** Starts a run of the tool, which ends when the window is closed or the person goes back. */
  startRun(): AbortSignal {
    this.#leftWith = null;
    this.#back = new AbortController();
    return AbortSignal.any([this.signal, this.#back.signal]);
  }

  /** The settings at the moment when the person went back. Null when they did not. */
  get leftWith(): Keying | null {
    return this.#leftWith;
  }

  get isReleased(): boolean {
    return this.#isReleased;
  }

  /** Leaves the window open for the step before. This object cannot be used any more. */
  release(): void {
    const window = this.#window;
    this.#isReleased = true;
    if (!isLarge(this.#view)) this.#resize(true);
    window.off('closed', this.#onClosed);
    const { ipc } = window.webContents;
    for (const channel of [
      GREEN_SCREEN_OPEN_CHANNEL,
      GREEN_SCREEN_VIDEO_CHANNEL,
      GREEN_SCREEN_PREVIEW_CHANNEL,
      GREEN_SCREEN_FOLLOW_CHANNEL,
    ]) {
      ipc.removeHandler(channel);
    }
    for (const channel of [
      GREEN_SCREEN_SUBMIT_CHANNEL,
      GREEN_SCREEN_START_CHANNEL,
      GREEN_SCREEN_BACK_CHANNEL,
    ]) {
      ipc.removeAllListeners(channel);
    }
  }

  /** Shows a form. Returns null when the person closes the window instead. */
  async ask(view: GreenScreenView): Promise<Answer | null> {
    if (this.signal.aborted) return null;
    this.show(view);
    this.focus();
    return new Promise((resolve) => {
      this.#onAnswer = resolve;
    });
  }

  /**
   * Shows what the tool makes of single frames until the person likes the result.
   * `file` holds the picture meanwhile. Returns null when the person closes the window
   * or goes back instead.
   */
  async adjust(
    view: Extract<GreenScreenView, { kind: 'adjust' }>,
    trial: Trial,
    file: string,
  ): Promise<Keying | null> {
    if (this.signal.aborted || this.#back.signal.aborted) return null;
    this.#trial = { trial, file };
    this.show(view);
    this.focus();
    return new Promise((resolve) => {
      this.#onAdjusted = resolve;
    });
  }

  show(view: GreenScreenView): void {
    const wasLarge = isLarge(this.#view);
    this.#view = view;
    if (this.signal.aborted) return;
    if (wasLarge !== isLarge(view)) this.#resize(!wasLarge);
    this.#window.webContents.send(GREEN_SCREEN_VIEW_CHANNEL, view);
    const fraction = view.kind === 'working' ? view.fraction : null;
    this.#window.setProgressBar(fraction ?? -1);
  }

  focus(): void {
    if (this.#window.isMinimized()) this.#window.restore();
    // Before the page is ready, the window shows itself.
    if (this.#window.isVisible()) this.#window.focus();
  }

  /** Shows a message on top of this window, or on its own when the window is closed. */
  async message(options: Electron.MessageBoxOptions): Promise<number> {
    const shown = this.signal.aborted
      ? dialog.showMessageBox(options)
      : dialog.showMessageBox(this.#window, options);
    return (await shown).response;
  }

  close(): void {
    if (!this.signal.aborted) this.#window.close();
  }

  readonly #onClosed = (): void => {
    this.#cancel.abort();
    this.#adjusted(null);
    this.#answer(null);
  };

  #resize(toLarge: boolean): void {
    const window = this.#window;
    if (window.isMaximized()) window.unmaximize();
    window.setMinimumSize(0, 0);
    window.setResizable(true);
    const { width, height } = fitOnDisplay(toLarge ? LARGE_WINDOW : SMALL, window.getBounds());
    window.setContentSize(width, height);
    window.center();
    window.setMaximizable(toLarge);
    if (toLarge) window.setMinimumSize(...MIN_LARGE);
    else window.setResizable(false);
  }

  async #preview(request: unknown): Promise<Buffer | null> {
    const { frame, isOriginal } = Object(request) as Partial<Record<keyof PreviewRequest, unknown>>;
    if (this.#trial === null || !Number.isSafeInteger(frame)) return null;
    const { trial, file } = this.#trial;
    try {
      const { adjustment, patches } = readKeying(request);
      await trial.preview(
        { frame: frame as number, adjustment, patches, isOriginal: isOriginal === true },
        file,
      );
      return await readFile(file);
    } catch (error) {
      console.warn('Could not show a frame:', error);
      return null;
    }
  }

  async #follow(request: unknown): Promise<FollowResult | null> {
    const { tolerance, target, isSingle } = Object(request) as Partial<
      Record<keyof FollowRequest, unknown>
    >;
    const place = readPoint(request);
    if (this.#trial === null || place === null) return null;
    try {
      return await this.#trial.trial.follow({
        ...place,
        tolerance: readTolerance(tolerance),
        target: readColor(target),
        isSingle: isSingle === true,
      });
    } catch (error) {
      console.warn('Could not look for a spot:', error);
      return null;
    }
  }

  #adjusted(keying: Keying | null): void {
    const onAdjusted = this.#onAdjusted;
    this.#onAdjusted = null;
    if (onAdjusted === null) return;
    this.#trial = null;
    onAdjusted(keying);
  }

  #answer(answer: Answer | null): void {
    const onAnswer = this.#onAnswer;
    this.#onAnswer = null;
    onAnswer?.(answer);
  }

  async #chooseVideo(): Promise<string | null> {
    const { filePaths } = await dialog.showOpenDialog(this.#window, {
      title: texts.greenScreen.chooseIdleVideo,
      filters: [{ name: texts.greenScreen.videoFilter, extensions: ['mp4', 'webm', 'mov', 'mkv'] }],
      properties: ['openFile'],
    });
    const chosen = filePaths[0];
    if (chosen === undefined) return null;
    this.#video = chosen;
    return path.basename(chosen);
  }
}

function isLarge(view: GreenScreenView): boolean {
  return view.kind === 'adjust';
}

function createWindow(title: string, isLarge: boolean): BrowserWindow {
  const window = new BrowserWindow({
    ...(isLarge ? fitOnDisplay(LARGE_WINDOW) : SMALL),
    ...(isLarge ? { minWidth: MIN_LARGE[0], minHeight: MIN_LARGE[1] } : {}),
    useContentSize: true,
    resizable: isLarge,
    maximizable: isLarge,
    fullscreenable: false,
    show: false,
    title,
    webPreferences: {
      preload: PRELOAD_PATH,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  window.removeMenu();
  window.on('page-title-updated', (event) => event.preventDefault());
  return window;
}
