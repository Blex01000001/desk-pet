import type { FlightAction, FlightUse } from './character.ts';
import type { Placement } from './placement.ts';

export const FLIGHT_SCENE_CHANNEL = 'flight:scene';
export const FLIGHT_READY_CHANNEL = 'flight:ready';
export const FLIGHT_DONE_CHANNEL = 'flight:done';

/** What the window of a flight shows. */
export interface FlightScene {
  characterId: string;
  use: FlightUse;
  flight: FlightAction;
  placement: Placement;
  /** The size of the pet. The window is as wide, and reaches up to the top of the display. */
  size: { width: number; height: number };
}

/** What the preload script exposes to the page as `window.flightBridge`. */
export interface FlightBridge {
  getScene(): Promise<FlightScene>;
  /** Tells the main process that the first frame shows. */
  reportReady(): void;
  /** Tells the main process that the video has ended or cannot be played. */
  reportDone(): void;
}
