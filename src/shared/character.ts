import type { WeightedAction } from './weight.ts';

export interface ActionGroup {
  weight: number;
  actions: string[];
}

/** Coming to the desktop, or leaving it. */
export type FlightUse = 'start' | 'end';

/** Where a pet that flies comes from, or goes to. */
export type Direction = 'top' | 'bottom' | 'left' | 'right' | 'top-left' | 'top-right';

export interface FlightAction {
  name: string;
  /**
   * When the pet reaches its place, or starts to leave it, in seconds. Null
   * when nobody has set it.
   */
  contact: number | null;
  /** Whether the pet stays at its place instead of flying. */
  inPlace: boolean;
  direction: Direction;
}

/** The actions of a character, sorted by when the pet plays them. */
export interface CharacterActions {
  /** Played over and over while nothing else happens. Never empty. */
  rest: string[];
  /** Picked at random now and then. */
  random: WeightedAction[];
  /** Played while the pet walks. */
  walk: string[];
  /** Played while the pet is dragged. */
  drag: string | null;
  /** Reactions to clicks. */
  click: string[];
  /** One of them is played when the pet comes to the desktop. */
  start: FlightAction[];
  /** One of them is played when the pet leaves the desktop. */
  end: FlightAction[];
  /** Everything else, such as turning and sleeping. */
  other: string[];
  /** The weights that were set for single actions, whatever their use. */
  weights: [action: string, weight: number][];
}

export interface Character {
  id: string;
  name: string;
  actions: CharacterActions;
}
