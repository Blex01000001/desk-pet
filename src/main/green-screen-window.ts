import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { BrowserWindow, dialog, screen } from 'electron';
import { readAdjustment, type Adjustment } from '../shared/adjustment.ts';
import {
  GREEN_SCREEN_OPEN_CHANNEL,
  GREEN_SCREEN_PREVIEW_CHANNEL,
  GREEN_SCREEN_START_CHANNEL,
  GREEN_SCREEN_SUBMIT_CHANNEL,
  GREEN_SCREEN_VIDEO_CHANNEL,
  GREEN_SCREEN_VIEW_CHANNEL,
  type GreenScreenAnswer,
  type GreenScreenView,
} from '../shared/green-screen-bridge.ts';
import type { Trial } from './green-screen-tool.ts';

const PRELOAD_PATH = path.join(__dirname, '../preload/green-screen.cjs');
const SMALL = { width: 480, height: 350 };
/** With room for the picture. */
const LARGE = { width: 1040, height: 740 };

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
  #onAdjusted: ((adjustment: Adjustment | null) => void) | null = null;

  constructor(pageUrl: string, title: string, view: GreenScreenView) {
    this.#view = view;
    const window = new BrowserWindow({
      ...SMALL,
      useContentSize: true,
      resizable: false,
      maximizable: false,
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
    this.#window = window;
    window.removeMenu();
    window.on('page-title-updated', (event) => event.preventDefault());

    const { ipc } = window.webContents;
    ipc.handle(GREEN_SCREEN_OPEN_CHANNEL, () => this.#view);
    ipc.handle(GREEN_SCREEN_VIDEO_CHANNEL, () => this.#chooseVideo());
    ipc.on(GREEN_SCREEN_SUBMIT_CHANNEL, (_event, answer: unknown) => {
      const { name, sameAs } = Object(answer) as Partial<Record<keyof GreenScreenAnswer, unknown>>;
      if (typeof name !== 'string') return;
      this.#answer({ name, sameAs: typeof sameAs === 'string' ? sameAs : null, video: this.#video });
    });
    ipc.handle(GREEN_SCREEN_PREVIEW_CHANNEL, (_event, frame: unknown, adjustment: unknown) =>
      this.#preview(frame, readAdjustment(adjustment)),
    );
    ipc.on(GREEN_SCREEN_START_CHANNEL, (_event, adjustment: unknown) =>
      this.#adjusted(readAdjustment(adjustment)),
    );
    window.once('closed', () => {
      this.#cancel.abort();
      this.#adjusted(null);
      this.#answer(null);
    });
    window.once('ready-to-show', () => window.show());
    window.loadURL(pageUrl).catch((error: unknown) => {
      // Also happens when the window is closed right away.
      if (!window.isDestroyed()) console.error('Could not show the green-screen window:', error);
    });
  }

  /** Aborted once the window is closed. */
  get signal(): AbortSignal {
    return this.#cancel.signal;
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
   * `file` holds the picture meanwhile. Returns null when the window is closed instead.
   */
  async adjust(
    view: Extract<GreenScreenView, { kind: 'adjust' }>,
    trial: Trial,
    file: string,
  ): Promise<Adjustment | null> {
    if (this.signal.aborted) return null;
    this.#trial = { trial, file };
    this.show(view);
    this.focus();
    return new Promise((resolve) => {
      this.#onAdjusted = resolve;
    });
  }

  show(view: GreenScreenView): void {
    const wasLarge = this.#view.kind === 'adjust';
    this.#view = view;
    if (this.signal.aborted) return;
    if (wasLarge !== (view.kind === 'adjust')) this.#resize(!wasLarge);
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

  #resize(isLarge: boolean): void {
    const window = this.#window;
    if (window.isMaximized()) window.unmaximize();
    window.setMinimumSize(0, 0);
    window.setResizable(true);
    const { width, height } = isLarge ? LARGE : SMALL;
    const { workArea } = screen.getDisplayMatching(window.getBounds());
    window.setContentSize(
      Math.min(width, workArea.width - 40),
      Math.min(height, workArea.height - 60),
    );
    window.center();
    window.setMaximizable(isLarge);
    if (isLarge) window.setMinimumSize(760, 480);
    else window.setResizable(false);
  }

  async #preview(frame: unknown, adjustment: Adjustment): Promise<Buffer | null> {
    if (this.#trial === null || !Number.isSafeInteger(frame)) return null;
    const { trial, file } = this.#trial;
    try {
      await trial.preview(frame as number, adjustment, file);
      return await readFile(file);
    } catch (error) {
      console.warn('Could not show a frame:', error);
      return null;
    }
  }

  #adjusted(adjustment: Adjustment | null): void {
    const onAdjusted = this.#onAdjusted;
    this.#onAdjusted = null;
    if (onAdjusted === null) return;
    this.#trial = null;
    onAdjusted(adjustment);
  }

  #answer(answer: Answer | null): void {
    const onAnswer = this.#onAnswer;
    this.#onAnswer = null;
    onAnswer?.(answer);
  }

  async #chooseVideo(): Promise<string | null> {
    const { filePaths } = await dialog.showOpenDialog(this.#window, {
      title: '選擇待機的綠幕影片',
      filters: [{ name: '綠幕影片', extensions: ['mp4', 'webm', 'mov', 'mkv'] }],
      properties: ['openFile'],
    });
    const chosen = filePaths[0];
    if (chosen === undefined) return null;
    this.#video = chosen;
    return path.basename(chosen);
  }
}
