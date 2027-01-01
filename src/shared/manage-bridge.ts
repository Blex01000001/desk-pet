import type { ActionEdit } from './action-edit.ts';
import type { ActionUse, ModeUse } from './action-use.ts';
import type { Direction, FlightAction, FlightUse } from './character.ts';

export const MANAGE_OPEN_CHANNEL = 'manage:open';
export const MANAGE_ON_DESKTOP_CHANNEL = 'manage:on-desktop';
export const MANAGE_ADD_CHANNEL = 'manage:add';
export const MANAGE_REPLACE_CHANNEL = 'manage:replace';
export const MANAGE_REMAKE_CHANNEL = 'manage:remake';
export const MANAGE_EDIT_CHANNEL = 'manage:edit';
export const MANAGE_PREVIEW_CHANNEL = 'manage:preview';
export const MANAGE_TRY_CHANNEL = 'manage:try';
export const MANAGE_WEIGHT_CHANNEL = 'manage:weight';
export const MANAGE_PET_MODE_CHANNEL = 'manage:pet-mode';
export const MANAGE_ADD_MODE_CHANNEL = 'manage:add-mode';
export const MANAGE_RENAME_MODE_CHANNEL = 'manage:rename-mode';
export const MANAGE_DELETE_MODE_CHANNEL = 'manage:delete-mode';
export const MANAGE_DELETE_CHANNEL = 'manage:delete';
export const MANAGE_UNSAVED_CHANNEL = 'manage:unsaved';

export interface ManagedAction {
  name: string;
  /** Packs can also list actions to play at random, or for nothing the app knows. */
  use: ActionUse | 'random' | 'other';
  /** Where the menu lists it. */
  category: string;
  /** The folder that decides the category. Null when the app sorts the action. */
  folder: string | null;
  /** When the feet touch or leave the ground, in seconds. Null for the time the app assumes. */
  contact: number | null;
  /** Whether the pet arrives or leaves without flying. */
  inPlace: boolean;
  direction: Direction;
  /** Null for a use that picks nothing at random. */
  weight: number | null;
  /** What the mode sets itself. Everything else follows the normal mode. */
  own: OwnSettings;
}

export interface OwnSettings {
  weight: boolean;
  use: ModeUse | null;
  category: string | null;
}

/** A mode, and every action as it is in it. */
export interface ManagedMode {
  id: string;
  name: string;
  /** In the order of the menu. */
  actions: ManagedAction[];
}

export interface ListedAction extends ManagedAction {
  /** How long the video is. Null when the file does not say. */
  seconds: number | null;
}

export interface ManagedCharacter {
  id: string;
  /** False for the character that comes with the app. */
  isEditable: boolean;
  /** In the order of the menu, as they are in the normal mode. */
  actions: ListedAction[];
  modes: ManagedMode[];
  /** Whether a pet has the character, so that its actions can be tried. */
  isOnDesktop: boolean;
  /** The mode that the pet is in. Null for the normal one. */
  mode: string | null;
  /** Different each time the window turns to another pet or character. */
  visit: number;
  /** What actions were made from, by name. Not known for all of them. */
  edits: [string, ActionEdit][];
  /** The action that has just been added or changed. */
  changed: string | null;
}

/** Fields that are absent stay as they are. */
export interface ActionChanges {
  name?: string;
  use?: ActionUse;
  /** Null takes the video out of its folder. */
  folder?: string | null;
  /** Only for an action whose use is, or becomes, 'start' or 'end'. */
  contact?: number;
  /** Like `contact`. */
  inPlace?: boolean;
  /** Like `contact`. */
  direction?: Direction;
  mode?: ModeChanges;
}

/** Changes for one mode. Null makes it follow the normal mode again. */
export interface ModeChanges {
  id: string;
  weight?: number | null;
  use?: ModeUse | null;
  category?: string | null;
}

/**
 * What the preload script exposes to the settings page as `window.manageBridge`.
 * The page starts again after an action was added, deleted or given another video.
 */
export interface ManageBridge {
  getCharacter(): Promise<ManagedCharacter>;
  /** Reads `isOnDesktop` again. */
  isOnDesktop(): Promise<boolean>;
  /** Asks for a video and adds it. */
  add(): void;
  /** Asks for another video for an action. */
  replaceVideo(action: string): void;
  /** Makes the video again with other pictures or settings, starting with the last ones. */
  remake(action: string): void;
  /** Resolves to false when the change was refused. The page stays and has to read the character again. */
  edit(action: string, changes: ActionChanges): Promise<boolean>;
  /**
   * Saves a weight at once, only for one mode unless `mode` is null. Resolves to
   * false when that failed.
   */
  setWeight(action: string, weight: number, mode: string | null): Promise<boolean>;
  /**
   * Adds a mode that starts like the mode `copied`, or like the normal one if that
   * is null. This and the next two resolve to all modes afterwards, or to null when
   * nothing was changed.
   */
  addMode(name: string, copied: string | null): Promise<ManagedMode[] | null>;
  renameMode(mode: string, name: string): Promise<ManagedMode[] | null>;
  /** Called when the person gives the pet another mode in its menu. Null stands for the normal one. */
  onPetMode(listener: (mode: string | null) => void): void;
  /** Asks first. */
  deleteMode(mode: string): Promise<ManagedMode[] | null>;
  /** Makes the pet arrive or leave once. Saves nothing. */
  previewFlight(use: FlightUse, flight: FlightAction): void;
  /** Makes the pet do any other action once, as a walk if `walks`. Saves nothing. */
  tryAction(action: string, walks: boolean): void;
  /** Tells which action has changes in the form that are not saved. Null for none. */
  setUnsaved(action: string | null): void;
  /** Asks first. Resolves when the action was deleted or not. */
  delete(action: string): Promise<void>;
}
