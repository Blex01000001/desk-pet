import type { Character } from './character.ts';
import type { Alignment } from './placement.ts';

export interface Point {
  x: number;
  y: number;
}

/** How far the window can move to each side before it leaves the display. */
export interface WalkRoom {
  left: number;
  right: number;
}

export const APPEARANCE_CHANNEL = 'pet:appearance';
export const CURSOR_CHANNEL = 'pet:cursor';
export const HIT_CHANNEL = 'pet:hit';
export const DRAG_CHANNEL = 'pet:drag';
export const DRAG_MOVE_CHANNEL = 'pet:drag-move';
export const WALK_START_CHANNEL = 'pet:walk-start';
export const WALK_MOVE_CHANNEL = 'pet:walk-move';
export const MENU_CHANNEL = 'pet:menu';
export const PLAY_CHANNEL = 'pet:play';
export const KEEP_ON_GRAB_CHANNEL = 'pet:keep-on-grab';

/** The character to show, and what it does first. */
export interface Appearance {
  character: Character;
  placements: Alignment['placements'];
  /** Played once at the start. Null to start resting. */
  firstAction: string | null;
  /** Whether the current action goes on while the pet is held or dragged. */
  keepActionOnGrab: boolean;
}

/** What the preload script exposes to the page as `window.petBridge`. */
export interface PetBridge {
  getAppearance(): Promise<Appearance>;
  /** Called with the cursor position, in window coordinates, while it is over the window. */
  onCursor(listener: (point: Point) => void): void;
  /** Tells the main process whether the cursor is on a visible part of the pet. */
  reportHit(hit: boolean): void;
  /** Starts or ends dragging the window. */
  setDragging(dragging: boolean): void;
  /** Moves the dragged window to where the cursor is now. */
  followCursor(): void;
  /** Starts a walk from where the window is now. */
  startWalk(): Promise<WalkRoom>;
  /** Moves the walking window to `offset` from its start, negative for left. */
  moveWalk(offset: number): void;
  /** Opens the menu and resolves when it has closed. */
  openMenu(): Promise<void>;
  /**
   * Called when the user picks an action to play, either at once or when the
   * current one has ended.
   */
  onPlay(listener: (action: string, finishFirst: boolean) => void): void;
  /** Called when the user changes `keepActionOnGrab`. */
  onKeepActionOnGrab(listener: (keep: boolean) => void): void;
}
