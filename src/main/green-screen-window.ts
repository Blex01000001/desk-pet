import path from 'node:path';
import { BrowserWindow, dialog } from 'electron';
import {
  GREEN_SCREEN_OPEN_CHANNEL,
  GREEN_SCREEN_SUBMIT_CHANNEL,
  GREEN_SCREEN_VIDEO_CHANNEL,
  GREEN_SCREEN_VIEW_CHANNEL,
  type GreenScreenAnswer,
  type GreenScreenView,
} from '../shared/green-screen-bridge.ts';

const PRELOAD_PATH = path.join(__dirname, '../preload/green-screen.cjs');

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

  constructor(pageUrl: string, title: string, view: GreenScreenView) {
    this.#view = view;
    const window = new BrowserWindow({
      width: 480,
      height: 350,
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
    window.once('closed', () => {
      this.#cancel.abort();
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

  show(view: GreenScreenView): void {
    this.#view = view;
    if (this.signal.aborted) return;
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
