import type { Language } from './language.ts';

export const SETTINGS_OPEN_CHANNEL = 'settings:open';
export const SETTINGS_CHARACTERS_CHANNEL = 'settings:characters';
export const SETTINGS_CHOOSE_CHARACTER_CHANNEL = 'settings:choose-character';
export const SETTINGS_SIZE_CHANNEL = 'settings:size';
export const SETTINGS_SIZE_CHANGED_CHANNEL = 'settings:size-changed';
export const SETTINGS_FINISH_FIRST_CHANNEL = 'settings:finish-first';
export const SETTINGS_KEEP_ON_GRAB_CHANNEL = 'settings:keep-on-grab';
export const SETTINGS_FINISH_ON_LEAVE_CHANNEL = 'settings:finish-on-leave';
export const SETTINGS_LANGUAGE_CHANNEL = 'settings:language';
export const SETTINGS_CHOOSE_TOOL_CHANNEL = 'settings:choose-tool';

/** The background-removal tool. */
export interface ToolState {
  /** Null until the person chooses it. */
  folder: string | null;
  /** Why the tool in that folder cannot be used, or cannot be updated. */
  problem: string | null;
}

/** In percent. */
export interface ShownSize {
  size: number;
  /** Where the character shows at its original resolution. Not always a whole number. */
  maxSize: number;
}

export interface ListedCharacter {
  id: string;
  name: string;
}

export interface SettingsState extends ShownSize {
  /** The name of the pet that the window belongs to, which is that of its character. */
  petName: string;
  characters: ListedCharacter[];
  /** The character whose actions are shown. The pet can have another one. */
  characterId: string;
  /** Whether an action from the menu waits until the current one has ended. */
  finishActionFirst: boolean;
  /** Whether the current action goes on while the pet is held or dragged. */
  keepActionOnGrab: boolean;
  /** Whether a pet that leaves waits until the current action has ended. */
  finishActionOnLeave: boolean;
  tool: ToolState;
}

/** What the preload script exposes to the settings page as `window.settingsBridge`. */
export interface SettingsBridge {
  getState(): Promise<SettingsState>;
  /** Characters can be added while the window is open. */
  getCharacters(): Promise<ListedCharacter[]>;
  /**
   * Starts the page again with the actions of another character. Returns false when
   * the person does not want to lose changes that are not saved.
   */
  chooseCharacter(id: string): Promise<boolean>;
  /** Changes the size at once. Saves it only when `isFinal`, not during a drag. */
  setSize(size: number, isFinal: boolean): void;
  /** Called when the size changed otherwise, such as on a display with another scale. */
  onSizeChanged(listener: (shown: ShownSize) => void): void;
  setFinishActionFirst(finishFirst: boolean): void;
  setKeepActionOnGrab(keep: boolean): void;
  setFinishActionOnLeave(finishFirst: boolean): void;
  /**
   * Loads the page again in another language. Returns false when the person does not
   * want to lose changes that are not saved.
   */
  setLanguage(language: Language): Promise<boolean>;
  /** Lets the person choose the folder of the tool, and returns what is used then. */
  chooseTool(): Promise<ToolState>;
}
