export const SETTINGS_OPEN_CHANNEL = 'settings:open';
export const SETTINGS_SIZE_CHANNEL = 'settings:size';
export const SETTINGS_FINISH_FIRST_CHANNEL = 'settings:finish-first';
export const SETTINGS_ALIGN_CHANNEL = 'settings:align';

export interface SettingsState {
  /** The character of the pet that the window belongs to. */
  characterName: string;
  /** In percent. */
  size: number;
  /** Whether an action from the menu waits until the current one has ended. */
  finishActionFirst: boolean;
}

/** What the preload script exposes to the settings page as `window.settingsBridge`. */
export interface SettingsBridge {
  getState(): Promise<SettingsState>;
  /** Changes the size at once. Saves it only when `isFinal`, not during a drag. */
  setSize(size: number, isFinal: boolean): void;
  setFinishActionFirst(finishFirst: boolean): void;
  /** Opens the alignment window, which takes the place of this one. */
  alignActions(): void;
}
