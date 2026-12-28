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
  /** The size of the pet. The window reaches from there to where the flight goes. */
  size: { width: number; height: number };
}

/** What the preload script exposes to the page as `window.flightBridge`. */
export interface FlightBridge {
  /** Resolves when the window shows. */
  getScene(): Promise<FlightScene>;
  /** Tells the main process that the first frame shows. */
  reportReady(): void;
  /** Tells the main process that the video has ended or cannot be played. */
  reportDone(): void;
}
