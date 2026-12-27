import type { Alignment } from './placement.ts';

export const ALIGN_OPEN_CHANNEL = 'align:open';
export const ALIGN_SAVE_CHANNEL = 'align:save';
export const ALIGN_UNSAVED_CHANNEL = 'align:unsaved';

/** The character whose actions are lined up. */
export interface AlignSubject {
  id: string;
  /** The names of all actions that have a video. */
  actions: string[];
  /** The actions that show the character on its feet, whatever its outline. */
  walk: string[];
  /** The action to line the others up with, unless the person chooses another. */
  reference: string;
  placements: Alignment['placements'];
  /** Where the videos belong that show more than the others. The rest is unchanged. */
  usual: Alignment['placements'];
}

/** What the preload script exposes to the settings page as `window.alignBridge`. */
export interface AlignBridge {
  getSubject(): Promise<AlignSubject>;
  /** Saves the alignment and shows it on the pets. Resolves to false when that failed. */
  save(alignment: Alignment): Promise<boolean>;
  /** Tells whether closing the window now would lose changes. */
  setUnsaved(unsaved: boolean): void;
}
