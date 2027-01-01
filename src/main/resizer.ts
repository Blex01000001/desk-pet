import { setTimeout as delay } from 'node:timers/promises';
import type { BrowserWindow } from 'electron';
import {
  DRAW_SIZE_CHANNEL,
  FREEZE_CHANNEL,
  GO_ON_CHANNEL,
  HIDE_CHANNEL,
  type DrawSize,
  type Picture,
} from '../shared/resize-bridge.ts';
import { ask, tell } from './ask.ts';
import { Cover } from './cover.ts';
import { resizeFromFeet, type Rect, type Size } from './geometry.ts';

/** How long the window stays large after a change, because more may follow. */
const IDLE_MS = 700;
/** For a changed window or picture to reach the screen. */
const SETTLE_MS = 30;

/** A window that is larger than the pet, while the size of the pet changes. */
interface Stage {
  /** Where the pet is. */
  pet: Rect;
  /** The size of the window, which has its feet at the same place. */
  window: Size;
  isOpen: boolean;
  /** Whether a picture shows the pet, which does not follow it to another place. */
  isCovered: boolean;
  /** Counts the changes of size. */
  changes: number;
}

/**
 * Moves the window of a pet and changes its size. Windows shows a transparent
 * window at its new size before the page has drawn it, which makes the pet
 * flicker. So the window gets as large as the pet can be once, the page draws
 * the pet at each size inside it, and the window shrinks at the end.
 */
export class Resizer {
  readonly #window: BrowserWindow;
  readonly #coverUrl: string;
  readonly #getSize: () => Size;
  #stage: Stage | null = null;
  #cover: Cover | null = null;
  /** Whether more changes may follow after the current one. */
  #isPrepared = false;

  constructor(window: BrowserWindow, coverUrl: string, getSize: () => Size) {
    this.#window = window;
    this.#coverUrl = coverUrl;
    this.#getSize = getSize;
    window.once('closed', () => {
      this.#stage = null;
      this.#removeCover();
    });
  }

  /** Where the pet is, which is also where the window is, except during a change. */
  get bounds(): Rect {
    if (this.#stage !== null) return this.#stage.pet;
    const { x, y } = this.#window.getBounds();
    // The size that was asked for stays the same when Windows rounds it.
    return { x, y, ...this.#getSize() };
  }

  /** Moves the pet, without a change of its size. */
  move(pet: Rect): void {
    const stage = this.#stage;
    if (stage === null) {
      this.#window.setBounds(pet);
    } else {
      stage.pet = pet;
      // It catches up once the picture is gone.
      if (stage.isCovered) return;
      this.#window.setBounds(resizeFromFeet(pet, stage.window));
    }
  }

  /** Lets the first change of size start without a delay. */
  prepare(): void {
    this.#isPrepared = true;
    this.#cover ??= new Cover(this.#coverUrl, this.bounds);
  }

  /** No more changes are expected. */
  release(): void {
    this.#isPrepared = false;
    if (this.#stage === null) this.#removeCover();
  }

  /** Changes the size smoothly from `from`. The pet will never be larger than `largest`. */
  resize(from: Size, pet: Rect, largest: Size): void {
    const stage = this.#stage;
    if (stage !== null) {
      stage.changes++;
      this.move(pet);
      if (stage.isOpen) tell(this.#window, DRAW_SIZE_CHANNEL, drawSize(pet));
      return;
    }
    if (from.width === pet.width && from.height === pet.height) {
      this.#window.setBounds(pet);
      return;
    }
    const opened: Stage = {
      pet,
      window: { width: from.width, height: from.height },
      isOpen: false,
      isCovered: false,
      changes: 0,
    };
    this.#stage = opened;
    this.#cover ??= new Cover(this.#coverUrl, this.bounds);
    this.#run(opened, largest).catch((error: unknown) => {
      if (this.#window.isDestroyed()) return;
      console.error('Could not change the size smoothly:', error);
      if (this.#stage === opened) this.finish();
    });
  }

  /** Ends a change of size at once. The window has the size of the pet afterwards. */
  finish(): void {
    const stage = this.#stage;
    if (stage === null) return;
    this.#stage = null;
    this.#window.setBounds(stage.pet);
    tell(this.#window, DRAW_SIZE_CHANNEL, null);
    tell(this.#window, HIDE_CHANNEL, false);
    tell(this.#window, GO_ON_CHANNEL, null);
    void this.#cover?.clear();
    if (!this.#isPrepared) this.#removeCover();
  }

  async #run(stage: Stage, largest: Size): Promise<void> {
    const isCurrent = (): boolean => this.#stage === stage;
    for (;;) {
      const before = stage.window;
      // Until the window is large, the page has to keep the size that it has now.
      await ask(this.#window, DRAW_SIZE_CHANNEL, drawSize(before, false));
      await this.#swap(stage, before, largest);
      if (!isCurrent()) return;
      stage.isOpen = true;

      let seen: number;
      do {
        seen = stage.changes;
        await ask(this.#window, DRAW_SIZE_CHANNEL, drawSize(stage.pet));
        await delay(IDLE_MS);
        if (!isCurrent()) return;
      } while (seen !== stage.changes);

      stage.isOpen = false;
      const { width, height } = stage.pet;
      await this.#swap(stage, { width, height }, { width, height });
      if (!isCurrent()) return;
      if (seen === stage.changes) break;
    }
    this.#stage = null;
    // The page looks the same, but follows the size of the window again.
    await ask(this.#window, DRAW_SIZE_CHANNEL, null);
    if (this.#stage === null && !this.#isPrepared) this.#removeCover();
  }

  /** Gives the window another size behind a picture of the pet, which has the size `shown`. */
  async #swap(stage: Stage, shown: Size, size: Size): Promise<void> {
    const isCurrent = (): boolean => this.#stage === stage;
    stage.isCovered = true;
    const place = stage.pet;
    const picture = (await ask(this.#window, FREEZE_CHANNEL, null)) as Picture | null | undefined;
    if (!isCurrent()) return;
    if (picture) {
      await this.#cover?.show(picture, resizeFromFeet(place, shown));
      await delay(SETTLE_MS);
      if (!isCurrent()) return;
    }
    await ask(this.#window, HIDE_CHANNEL, true);
    await delay(SETTLE_MS);
    if (!isCurrent()) return;
    stage.window = size;
    this.#window.setBounds(resizeFromFeet(place, size));
    await delay(SETTLE_MS);
    if (!isCurrent()) return;
    await ask(this.#window, HIDE_CHANNEL, false);
    await delay(SETTLE_MS);
    if (!isCurrent()) return;
    await this.#cover?.clear();
    if (!isCurrent()) return;
    // Only now, because the pet would be seen twice if it looked or stood differently.
    stage.isCovered = false;
    this.move(stage.pet);
    tell(this.#window, GO_ON_CHANNEL, null);
  }

  #removeCover(): void {
    this.#cover?.destroy();
    this.#cover = null;
  }
}

function drawSize({ width, height }: Size, isSmooth = true): DrawSize {
  return { width, height, isSmooth };
}
