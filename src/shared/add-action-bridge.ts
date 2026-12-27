import type { ActionUse } from './action-use.ts';
import type { ManagedAction } from './manage-bridge.ts';

export const ADD_ACTION_OPEN_CHANNEL = 'add-action:open';
export const ADD_ACTION_SUBMIT_CHANNEL = 'add-action:submit';
export const ADD_ACTION_FOLDERS_CHANNEL = 'add-action:folders';

/** The address, relative to the page, of the video that is about to be added. */
export const NEW_VIDEO_URL = 'new-action/video';

/** The address of a picture that may be added, counted from 1 in the folder with this id. */
export function newPictureUrl(folder: number, number: number): string {
  return `new-action/pictures/${folder}/${number}`;
}

/** Reads back an address made by `newPictureUrl`. Returns null for any other path. */
export function parsePicturePath(pathname: string): { folder: number; number: number } | null {
  const match = /^\/new-action\/pictures\/([1-9]\d{0,8})\/([1-9]\d{0,8})$/.exec(pathname);
  return match && { folder: Number(match[1]), number: Number(match[2]) };
}

export interface AddActionState {
  characterName: string;
  /** Name of the video file. Null when pictures were chosen. */
  file: string | null;
  /** The folders with the pictures. Empty when a video was chosen. */
  folders: PictureFolderState[];
  /** The pictures to start with. Null for all of them. */
  selection: PictureSelection | null;
  /** Whether the background is removed before the video is added. */
  isGreenScreen: boolean;
  suggestedName: string;
  /** The existing action that is made again. Null when a new one is added. */
  editedAction: string | null;
  /** What was filled in before, when the person comes back from the next step. */
  filled: AddActionForm | null;
  /** The actions that the character has already. */
  actions: ManagedAction[];
}

export interface PictureFolderState {
  /** Tells folders apart, because the same one can be used more than once. */
  id: number;
  name: string;
  /** File names of all pictures in their order. */
  pictures: string[];
}

export interface PictureSelection {
  /** In the order they are shown. */
  parts: SelectedPart[];
  /** Pictures per second. */
  rate: number;
}

/** The pictures from `first` to `last` of a folder, which count from 1. */
export interface SelectedPart {
  /** The id of the folder. */
  folder: number;
  first: number;
  last: number;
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
  selection: PictureSelection | null;
}

/** What the preload script exposes to the page as `window.addActionBridge`. */
export interface AddActionBridge {
  getState(): Promise<AddActionState>;
  /** Closes the window when it worked. Resolves when it was refused. */
  submit(form: AddActionForm): Promise<void>;
  /** Lets the person choose more folders with pictures. Returns none when they cancel. */
  addFolders(): Promise<PictureFolderState[]>;
}
