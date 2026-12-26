export interface Point {
  x: number;
  y: number;
}

export const CURSOR_CHANNEL = 'pet:cursor';
export const HIT_CHANNEL = 'pet:hit';
export const DRAG_CHANNEL = 'pet:drag';

/** What the preload script exposes to the page as `window.petBridge`. */
export interface PetBridge {
  /** Called with the cursor position, in window coordinates, while it is over the window. */
  onCursor(listener: (point: Point) => void): void;
  /** Tells the main process whether the cursor is on a visible part of the pet. */
  reportHit(hit: boolean): void;
  /** Starts or ends moving the window along with the cursor. */
  setDragging(dragging: boolean): void;
}
