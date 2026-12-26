export const SETTINGS_OPEN_CHANNEL = 'settings:open';
export const SETTINGS_SIZE_CHANNEL = 'settings:size';
export const SETTINGS_SIZE_CHANGED_CHANNEL = 'settings:size-changed';
export const SETTINGS_FINISH_FIRST_CHANNEL = 'settings:finish-first';
export const SETTINGS_KEEP_ON_GRAB_CHANNEL = 'settings:keep-on-grab';

/** In percent. */
export interface ShownSize {
  size: number;
  /** Where the character shows at its original resolution. Not always a whole number. */
  maxSize: number;
}

export interface SettingsState extends ShownSize {
  /** The character of the pet that the window belongs to. */
  characterName: string;
  /** Whether an action from the menu waits until the current one has ended. */
  finishActionFirst: boolean;
  /** Whether the current action goes on while the pet is held or dragged. */
  keepActionOnGrab: boolean;
}

/** What the preload script exposes to the settings page as `window.settingsBridge`. */
export interface SettingsBridge {
  getState(): Promise<SettingsState>;
  /** Changes the size at once. Saves it only when `isFinal`, not during a drag. */
  setSize(size: number, isFinal: boolean): void;
  /** Called when the size changed otherwise, such as on a display with another scale. */
  onSizeChanged(listener: (shown: ShownSize) => void): void;
  setFinishActionFirst(finishFirst: boolean): void;
  setKeepActionOnGrab(keep: boolean): void;
}
