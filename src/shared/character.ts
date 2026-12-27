export interface ActionGroup {
  weight: number;
  actions: string[];
}

/** Flying down to the desktop, or up and away from it. */
export type FlightUse = 'start' | 'end';

export interface FlightAction {
  name: string;
  /**
   * When the feet touch the ground, or leave it at the end, in seconds. Null
   * when nobody has set it.
   */
  contact: number | null;
}

/** The actions of a character, sorted by when the pet plays them. */
export interface CharacterActions {
  /** Played over and over while nothing else happens. Never empty. */
  rest: string[];
  /** Picked at random now and then, first by group weight. */
  random: ActionGroup[];
  /** Played while the pet walks. */
  walk: string[];
  /** Played while the pet is dragged. */
  drag: string | null;
  /** Reactions to clicks. */
  click: string[];
  /** One of them is played when the pet comes to the desktop, flying down. */
  start: FlightAction[];
  /** One of them is played when the pet leaves the desktop, flying up. */
  end: FlightAction[];
  /** Everything else, such as turning and sleeping. */
  other: string[];
}

export interface Character {
  id: string;
  name: string;
  actions: CharacterActions;
}
