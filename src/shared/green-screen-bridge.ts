import type { Adjustment, Keying } from './adjustment.ts';
import type { Box, Color, Patch, SpotPoint } from './patch.ts';

export const GREEN_SCREEN_OPEN_CHANNEL = 'green-screen:open';
export const GREEN_SCREEN_VIEW_CHANNEL = 'green-screen:view';
export const GREEN_SCREEN_VIDEO_CHANNEL = 'green-screen:video';
export const GREEN_SCREEN_SUBMIT_CHANNEL = 'green-screen:submit';
export const GREEN_SCREEN_PREVIEW_CHANNEL = 'green-screen:preview';
export const GREEN_SCREEN_FOLLOW_CHANNEL = 'green-screen:follow';
export const GREEN_SCREEN_BACK_CHANNEL = 'green-screen:back';
export const GREEN_SCREEN_START_CHANNEL = 'green-screen:start';

export interface FramePart {
  /** Name of the folder. */
  name: string;
  /** The place of its first frame among all pictures of the folder, counted from 1. */
  first: number;
  count: number;
}

/** What the tool tells about the pictures, so that areas of them can be covered. */
export interface PictureInfo {
  /** The part of the whole picture that is shown, in shares of it. */
  crop: Box;
  background: Color;
  /** Whether the tool can find spots. Earlier versions only cover areas. */
  canFollow: boolean;
  /** Whether the tool can cover what was painted by hand. */
  canPaint: boolean;
}

/** Looks for the spot at this place, and for the same one in the frames around it. */
export interface FollowRequest extends SpotPoint {
  tolerance: number;
  /** The color of the spot. Null for the one at that place. */
  target: Color | null;
  /** Whether no other frame is searched. */
  isSingle: boolean;
}

export interface FollowResult {
  /** Empty when there is no spot. */
  points: SpotPoint[];
  target: Color;
  /** Whether there is none because the area is too large. */
  isTooLarge: boolean;
}

/** Which frame to show, and how. */
export interface PreviewRequest {
  /** Counted from 1. */
  frame: number;
  adjustment: Adjustment;
  patches: Patch[];
  /** Whether to show the frame as it is, with its background. */
  isOriginal: boolean;
}

export type GreenScreenView =
  /** Asks for the name and the idle video of a new character. */
  | { kind: 'create' }
  /** Asks how large a character is that the tool does not know. */
  | {
      kind: 'measure';
      characterName: string;
      /** The characters that the tool knows. */
      known: string[];
    }
  /** Shows single frames without their background, before all of them are worked on. */
  | {
      kind: 'adjust';
      /** Name of the video file. */
      file: string;
      /** The number of frames. Null while the tool is still starting. */
      total: number | null;
      keying: Keying;
      /** Whether there is a step before this one. */
      canGoBack: boolean;
      /** The folders that the frames come from, in order. Null for a video. */
      parts: FramePart[] | null;
      /** Null while the tool is still starting, and when it is too old to cover areas. */
      picture: PictureInfo | null;
      /** The areas that were covered in the last action of the character. */
      lastPatches: Patch[];
      /** Whether the size of the character is measured in this video. */
      isMeasured: boolean;
    }
  | {
      kind: 'working';
      /** Name of the video file. */
      file: string;
      stage: 'measure' | 'convert' | 'save';
      /** From 0 to 1. Null when it is not known. */
      fraction: number | null;
    };

/** What a person filled in. */
export interface GreenScreenAnswer {
  /** The name of a new character. */
  name: string;
  /** The character of the tool that has the same size. Null to measure a video. */
  sameAs: string | null;
}

/** What the preload script exposes to the page as `window.greenScreenBridge`. */
export interface GreenScreenBridge {
  getView(): Promise<GreenScreenView>;
  onView(listener: (view: GreenScreenView) => void): void;
  /** Lets the person choose a video. Returns its file name, or null when they cancel. */
  chooseVideo(): Promise<string | null>;
  submit(answer: GreenScreenAnswer): void;
  /** Returns a frame as a PNG file. Null when there is none. */
  preview(request: PreviewRequest): Promise<Uint8Array<ArrayBuffer> | null>;
  /** Returns null when the tool cannot answer. */
  follow(request: FollowRequest): Promise<FollowResult | null>;
  /** Removes the background of the whole video. */
  start(keying: Keying): void;
  /** Returns to the step before, which keeps the settings. */
  back(keying: Keying): void;
}
