import type { Character, FlightAction, FlightUse } from './character.ts';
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
export const FLIGHT_START_CHANNEL = 'pet:flight-start';
export const FLIGHT_MOVE_CHANNEL = 'pet:flight-move';
export const MENU_CHANNEL = 'pet:menu';
export const PLAY_CHANNEL = 'pet:play';
export const LEAVE_CHANNEL = 'pet:leave';
export const LEFT_CHANNEL = 'pet:left';
export const PREVIEW_CHANNEL = 'pet:preview';
export const KEEP_ON_GRAB_CHANNEL = 'pet:keep-on-grab';

/** The character to show, and what it does first. */
export interface Appearance {
  character: Character;
  placements: Alignment['placements'];
  /** Played once at the start. Null when there is none. */
  firstAction: string | null;
  /** Whether the pet has just come to the desktop, and not only changed. */
  isArriving: boolean;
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
  /**
   * Remembers where the window is as the ground of a flight. Resolves with the
   * height at which the window is above the display.
   */
  startFlight(): Promise<number>;
  /** Moves the flying window to `height` above the ground. 0 ends the flight. */
  moveFlight(height: number): void;
  /** Opens the menu and resolves when it has closed. */
  openMenu(): Promise<void>;
  /**
   * Called when the user picks an action to play, either at once or when the
   * current one has ended.
   */
  onPlay(listener: (action: string, finishFirst: boolean) => void): void;
  /** Called when the user wants to see a flight, with a contact time that may not be saved. */
  onPreview(listener: (use: FlightUse, flight: FlightAction) => void): void;
  /** Called when the pet should leave the desktop. */
  onLeave(listener: () => void): void;
  /** Tells the main process that the pet has left, so that its window can close. */
  reportLeft(): void;
  /** Called when the user changes `keepActionOnGrab`. */
  onKeepActionOnGrab(listener: (keep: boolean) => void): void;
}
