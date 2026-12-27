import type { Point } from '../shared/pet-bridge.ts';

/** In pixels of the screen. Hands shake a little during a click. */
const MAX_CLICK_MOVE = 4;
const MAX_CLICK_MS = 250;

/** Tells whether a press of the left button is a click, or holds or drags the pet. */
export class Press {
  readonly #start: Point;
  readonly #onGrab: () => void;
  readonly #timer: ReturnType<typeof setTimeout>;
  #isClick = true;
  #isMoving = false;

  /** Calls `onGrab` once, when the press turns out not to be a click. */
  constructor(start: Point, onGrab: () => void) {
    this.#start = start;
    this.#onGrab = onGrab;
    this.#timer = setTimeout(() => this.#grab(), MAX_CLICK_MS);
  }

  /** Returns whether the pet should follow the cursor, which is now at `point`. */
  move({ x, y }: Point): boolean {
    if (!this.#isMoving && Math.hypot(x - this.#start.x, y - this.#start.y) > MAX_CLICK_MOVE) {
      this.#isMoving = true;
      this.#grab();
    }
    return this.#isMoving;
  }

  /** Ends the press. Returns whether it was a click. */
  end(): boolean {
    clearTimeout(this.#timer);
    return this.#isClick;
  }

  #grab(): void {
    if (!this.#isClick) return;
    this.#isClick = false;
    clearTimeout(this.#timer);
    this.#onGrab();
  }
}
