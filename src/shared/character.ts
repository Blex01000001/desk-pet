export interface ActionGroup {
  weight: number;
  actions: string[];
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
  /** Everything else, such as turning and sleeping. */
  other: string[];
}

export interface Character {
  id: string;
  name: string;
  actions: CharacterActions;
}
