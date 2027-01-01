import path from 'node:path';
import { BrowserWindow } from 'electron';
import { COVER_CHANNEL, type Picture } from '../shared/resize-bridge.ts';
import { ask } from './ask.ts';
import type { Rect } from './geometry.ts';

const PRELOAD_PATH = path.join(__dirname, '../preload/cover.cjs');
/** Windows can fade a new window in. It stays empty until that is over. */
const FADE_IN_MS = 250;

/**
 * An empty window that can show a picture of the pet in its place. Changing the
 * size of the window of the pet shows it somewhere else for a moment, which
 * nobody sees while the pet is hidden behind its picture.
 */
export class Cover {
  readonly #window: BrowserWindow;
  readonly #ready: Promise<void>;
  /** Counts how often the cover was asked to show something or nothing. */
  #requests = 0;

  constructor(url: string, bounds: Rect) {
    const window = new BrowserWindow({
      ...smallAt(bounds),
      show: false,
      frame: false,
      transparent: true,
      hasShadow: false,
      resizable: false,
      maximizable: false,
      minimizable: false,
      fullscreenable: false,
      focusable: false,
      skipTaskbar: true,
      webPreferences: {
        preload: PRELOAD_PATH,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        backgroundThrottling: false,
      },
    });
    window.setAlwaysOnTop(true, 'screen-saver');
    window.setIgnoreMouseEvents(true);
    this.#window = window;
    this.#ready = window.loadURL(url).then(
      async () => {
        if (window.isDestroyed()) return;
        window.showInactive();
        await new Promise((resolve) => setTimeout(resolve, FADE_IN_MS));
      },
      (error: unknown) => {
        if (!window.isDestroyed()) console.error('Could not prepare a change of size:', error);
      },
    );
  }

  /** Resolves when the screen shows the picture. */
  async show(picture: Picture, bounds: Rect): Promise<void> {
    const request = ++this.#requests;
    await this.#ready;
    // The change of size may have been ended in the meantime.
    if (this.#window.isDestroyed() || request !== this.#requests) return;
    this.#window.setBounds(bounds);
    this.#window.moveTop();
    await ask(this.#window, COVER_CHANNEL, picture);
  }

  async clear(): Promise<void> {
    const request = ++this.#requests;
    await ask(this.#window, COVER_CHANNEL, null);
    if (this.#window.isDestroyed() || request !== this.#requests) return;
    this.#window.setBounds(smallAt(this.#window.getBounds()));
  }

  destroy(): void {
    if (!this.#window.isDestroyed()) this.#window.destroy();
  }
}

/** The cover stays out of the way of the pet while it is empty. */
function smallAt({ x, y }: Rect): Rect {
  return { x, y, width: 1, height: 1 };
}
