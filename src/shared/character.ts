export interface ActionGroup {
  weight: number;
  actions: string[];
}

/** An action in which the character comes down and lands. */
export interface StartAction {
  name: string;
  /** When the feet touch the ground, in seconds. Null when nobody has set it. */
  landing: number | null;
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
  start: StartAction[];
  /** Everything else, such as turning and sleeping. */
  other: string[];
}

export interface Character {
  id: string;
  name: string;
  actions: CharacterActions;
}
