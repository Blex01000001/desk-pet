import type { ActionUse } from './action-use.ts';
import type { ManagedAction } from './manage-bridge.ts';

export const ADD_ACTION_OPEN_CHANNEL = 'add-action:open';
export const ADD_ACTION_SUBMIT_CHANNEL = 'add-action:submit';

/** The address, relative to the page, of the video that is about to be added. */
export const NEW_VIDEO_URL = 'new-action/video';

/** The address of one of the pictures that are about to be added, counted from 1. */
export function newPictureUrl(number: number): string {
  return `new-action/pictures/${number}`;
}

/** Reads back an address made by `newPictureUrl`. Returns null for any other path. */
export function parsePicturePath(pathname: string): number | null {
  const match = /^\/new-action\/pictures\/([1-9]\d{0,8})$/.exec(pathname);
  return match === null ? null : Number(match[1]);
}

export interface AddActionState {
  characterName: string;
  /** Name of the video file, or of the folder with the pictures. */
  file: string;
  /** File names of the pictures in their order. Null when a video was chosen. */
  pictures: string[] | null;
  /** Whether the background is removed before the video is added. */
  isGreenScreen: boolean;
  suggestedName: string;
  /** The existing action that is made again. Null when a new one is added. */
  edited: EditedAction | null;
  /** What was filled in before, when the person comes back from the next step. */
  filled: AddActionForm | null;
  /** The actions that the character has already. */
  actions: ManagedAction[];
}

export interface EditedAction {
  action: string;
  /** The pictures to start with. Null when they are not known or not there any more. */
  range: PictureRange | null;
}

/** The pictures from `first` to `last`, which count from 1. */
export interface PictureRange {
  first: number;
  last: number;
  /** Pictures per second. */
  rate: number;
}

/** What a person filled in. */
export interface AddActionForm {
  name: string;
  use: ActionUse;
  /** The folder that decides the category. Null lets the app sort the action. */
  folder: string | null;
  /** Whether the person was told that an action with this name is replaced. */
  replaces: boolean;
  /** Null for a video. */
  range: PictureRange | null;
}

/** What the preload script exposes to the page as `window.addActionBridge`. */
export interface AddActionBridge {
  getState(): Promise<AddActionState>;
  /** Closes the window when it worked. Resolves when it was refused. */
  submit(form: AddActionForm): Promise<void>;
}
