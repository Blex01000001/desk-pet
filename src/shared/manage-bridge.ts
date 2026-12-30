import type { ActionEdit } from './action-edit.ts';
import type { ActionUse } from './action-use.ts';
import type { Direction, FlightAction, FlightUse } from './character.ts';

export const MANAGE_OPEN_CHANNEL = 'manage:open';
export const MANAGE_ADD_CHANNEL = 'manage:add';
export const MANAGE_REPLACE_CHANNEL = 'manage:replace';
export const MANAGE_REMAKE_CHANNEL = 'manage:remake';
export const MANAGE_EDIT_CHANNEL = 'manage:edit';
export const MANAGE_PREVIEW_CHANNEL = 'manage:preview';
export const MANAGE_TRY_CHANNEL = 'manage:try';
export const MANAGE_WEIGHT_CHANNEL = 'manage:weight';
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
}

export interface ListedAction extends ManagedAction {
  /** How long the video is. Null when the file does not say. */
  seconds: number | null;
}

export interface ManagedCharacter {
  id: string;
  /** False for the character that comes with the app. */
  isEditable: boolean;
  /** In the order of the menu. */
  actions: ListedAction[];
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
}

/**
 * What the preload script exposes to the settings page as `window.manageBridge`.
 * The page starts again after every change, except to a weight.
 */
export interface ManageBridge {
  getCharacter(): Promise<ManagedCharacter>;
  /** Asks for a video and adds it. */
  add(): void;
  /** Asks for another video for an action. */
  replaceVideo(action: string): void;
  /** Makes the video again with other pictures or settings, starting with the last ones. */
  remake(action: string): void;
  /** Resolves when the change was made, refused or cancelled. */
  edit(action: string, changes: ActionChanges): Promise<void>;
  /** Saves a weight at once. Resolves to false when that failed. */
  setWeight(action: string, weight: number): Promise<boolean>;
  /** Makes the pet arrive or leave once. Saves nothing. */
  previewFlight(use: FlightUse, flight: FlightAction): void;
  /** Makes the pet do any other action once, as a walk if `walks`. Saves nothing. */
  tryAction(action: string, walks: boolean): void;
  /** Tells which action has changes in the form that are not saved. Null for none. */
  setUnsaved(action: string | null): void;
  /** Asks first. Resolves like `edit`. */
  delete(action: string): Promise<void>;
}
