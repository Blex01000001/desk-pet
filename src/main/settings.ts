import { readFileSync } from 'node:fs';
import { readAdjustment, type Adjustment } from '../shared/adjustment.ts';
import { readLanguage, type Language } from '../shared/language.ts';
import { readPatches, type Patch } from '../shared/patch.ts';
import type { Point } from '../shared/pet-bridge.ts';
import { MIN_SIZE, NORMAL_SIZE } from '../shared/pet-size.ts';
import { saveJson } from './json-file.ts';

/** Earlier versions saved one of three names instead of a percentage. */
const NAMED_SIZES: ReadonlyMap<unknown, number> = new Map([
  ['small', 75],
  ['medium', 100],
  ['large', 150],
]);

/** Far more than any video needs, so that a damaged file cannot do harm. */
const MAX_SAVED_SIZE = 5000;

/** Every pet has its own window and plays video, so more would slow the computer down. */
export const MAX_PETS = 5;

export interface PetSettings {
  /** Top left corner of the pet window at `size`. Null until the pet is first moved. */
  position: Point | null;
  /** Null for the default character. */
  characterId: string | null;
  /** In percent. The pet is smaller where this would exceed the resolution of its video. */
  size: number;
  walkingPaused: boolean;
  /** The id of a mode of the character. Null, or one that is gone, for the normal mode. */
  mode: string | null;
}

export interface GreenScreenSettings {
  /** Where the background-removal tool is. Null until the person chooses it. */
  toolFolder: string | null;
  /** The name the tool knows a character by, for each character id. */
  toolNames: Readonly<Record<string, string>>;
  /** How the background was removed last, for each character id. */
  adjustments: Readonly<Record<string, Adjustment>>;
  /** The areas that were covered last, for each character id. */
  patches: Readonly<Record<string, Patch[]>>;
}

export interface Settings {
  language: Language;
  /** Whether an action from the menu waits until the current one has ended. */
  finishActionFirst: boolean;
  /** Whether the current action goes on while a pet is held or dragged. */
  keepActionOnGrab: boolean;
  /** Whether a pet that leaves waits until the current action has ended. */
  finishActionOnLeave: boolean;
  greenScreen: GreenScreenSettings;
  /** The pets on the desktop. Never empty. */
  pets: PetSettings[];
}

/**
 * Reads the settings, using the default for anything missing or damaged. At the
 * first start, when there are none, `systemLanguage` is used.
 */
export function loadSettings(filePath: string, systemLanguage: Language): Settings {
  let stored: Partial<Record<keyof Settings, unknown>> | null = null;
  try {
    stored = JSON.parse(readFileSync(filePath, 'utf8'));
  } catch {
    // Missing at the first start, and not worth stopping for when damaged.
  }
  const pets = stored?.pets;
  // Versions with a single pet saved its settings at the top level.
  const list = Array.isArray(pets) && pets.length > 0 ? pets : [stored];
  return {
    // Versions that did not save a language were in Chinese.
    language: readLanguage(stored?.language) ?? (stored === null ? systemLanguage : 'zh-Hant'),
    finishActionFirst: stored?.finishActionFirst === true,
    keepActionOnGrab: stored?.keepActionOnGrab === true,
    finishActionOnLeave: stored?.finishActionOnLeave !== false,
    greenScreen: readGreenScreen(stored?.greenScreen),
    pets: list.slice(0, MAX_PETS).map(readPet),
  };
}

export function saveSettings(filePath: string, settings: Settings): void {
  saveJson(filePath, settings);
}

function readGreenScreen(value: unknown): GreenScreenSettings {
  const { toolFolder, toolNames, adjustments, patches } = Object(value) as Partial<
    Record<keyof GreenScreenSettings, unknown>
  >;
  const names = Object.entries(Object(toolNames) as Record<string, unknown>);
  return {
    toolFolder: typeof toolFolder === 'string' ? toolFolder : null,
    toolNames: Object.fromEntries(
      names.filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
    ),
    adjustments: Object.fromEntries(
      Object.entries(Object(adjustments) as Record<string, unknown>).map(([id, adjustment]) => [
        id,
        readAdjustment(adjustment),
      ]),
    ),
    patches: Object.fromEntries(
      Object.entries(Object(patches) as Record<string, unknown>).map(([id, list]) => [
        id,
        readPatches(list),
      ]),
    ),
  };
}

function readPet(value: unknown): PetSettings {
  const { position, characterId, size, walkingPaused, mode } = (value ?? {}) as Partial<
    Record<keyof PetSettings, unknown>
  >;
  return {
    position: readPosition(position),
    characterId: typeof characterId === 'string' ? characterId : null,
    size: readSize(size),
    walkingPaused: walkingPaused === true,
    mode: typeof mode === 'string' ? mode : null,
  };
}

function readSize(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.min(Math.max(value, MIN_SIZE), MAX_SAVED_SIZE);
  }
  return NAMED_SIZES.get(value) ?? NORMAL_SIZE;
}

function readPosition(value: unknown): Point | null {
  const { x, y } = (value ?? {}) as Partial<Point>;
  return Number.isSafeInteger(x) && Number.isSafeInteger(y) ? { x: x!, y: y! } : null;
}
