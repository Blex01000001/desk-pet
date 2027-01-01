/** Asks a page for something. It answers through `ANSWER_CHANNEL` with the same id. */
export const ANSWER_CHANNEL = 'resize:answer';
export const DRAW_SIZE_CHANNEL = 'resize:draw-size';
export const FREEZE_CHANNEL = 'resize:freeze';
export const HIDE_CHANNEL = 'resize:hide';
export const GO_ON_CHANNEL = 'resize:go-on';
export const COVER_CHANNEL = 'resize:cover';

export interface DrawSize {
  width: number;
  height: number;
  /** Whether the pet grows or shrinks to this size instead of having it at once. */
  isSmooth: boolean;
}

/** What a canvas shows. */
export interface Picture {
  width: number;
  height: number;
  /** Four bytes for each pixel, as in `ImageData`. */
  pixels: Uint8ClampedArray<ArrayBuffer>;
}

/** What the page of a pet does while its size changes. */
export interface ResizeListeners {
  /**
   * Draws the pet at a size of its own above the middle of the bottom edge of the
   * window, or as large as the window for null. Resolves when it has that size.
   */
  drawSize(size: DrawSize | null): Promise<void>;
  /**
   * Returns what the pet looks like now, or null when it cannot be seen. The pet
   * keeps this look until `goOn`, because it can be seen together with its picture.
   */
  freeze(): Picture | null;
  goOn(): void;
  /** Hides the pet or shows it again. Resolves when the screen shows it. */
  hide(hidden: boolean): Promise<void>;
}

/** What the preload script exposes to the page of the cover as `window.coverBridge`. */
export interface CoverBridge {
  /** Called with a picture to show, or null for none. Resolves when the screen shows it. */
  onPicture(listener: (picture: Picture | null) => Promise<void>): void;
}
