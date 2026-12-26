import { readFileSync } from 'node:fs';
import type { Point } from '../shared/pet-bridge.ts';
import { saveJson } from './json-file.ts';

export const SIZE_NAMES = ['small', 'medium', 'large'] as const;
export type SizeName = (typeof SIZE_NAMES)[number];

/** Every pet has its own window and plays video, so more would slow the computer down. */
export const MAX_PETS = 5;

export interface PetSettings {
  /** Top left corner of the pet window. Null until the pet is first moved. */
  position: Point | null;
  /** Null for the default character. */
  characterId: string | null;
  size: SizeName;
  walkingPaused: boolean;
}

export interface Settings {
  /** The pets on the desktop. Never empty. */
  pets: PetSettings[];
}

/** Reads the settings, using the default for anything missing or damaged. */
export function loadSettings(filePath: string): Settings {
  let stored: { pets?: unknown } | null = null;
  try {
    stored = JSON.parse(readFileSync(filePath, 'utf8'));
  } catch {
    // Missing at the first start, and not worth stopping for when damaged.
  }
  const pets = stored?.pets;
  // Versions with a single pet saved its settings at the top level.
  const list = Array.isArray(pets) && pets.length > 0 ? pets : [stored];
  return { pets: list.slice(0, MAX_PETS).map(readPet) };
}

export function saveSettings(filePath: string, settings: Settings): void {
  saveJson(filePath, settings);
}

function readPet(value: unknown): PetSettings {
  const { position, characterId, size, walkingPaused } = (value ?? {}) as Partial<
    Record<keyof PetSettings, unknown>
  >;
  return {
    position: readPosition(position),
    characterId: typeof characterId === 'string' ? characterId : null,
    size: SIZE_NAMES.find((name) => name === size) ?? 'medium',
    walkingPaused: walkingPaused === true,
  };
}

function readPosition(value: unknown): Point | null {
  const { x, y } = (value ?? {}) as Partial<Point>;
  return Number.isSafeInteger(x) && Number.isSafeInteger(y) ? { x: x!, y: y! } : null;
}
