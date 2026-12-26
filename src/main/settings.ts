import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import type { Point } from '../shared/pet-bridge.ts';

export const SIZE_NAMES = ['small', 'medium', 'large'] as const;
export type SizeName = (typeof SIZE_NAMES)[number];

export interface Settings {
  /** Top left corner of the pet window. Null until the pet is first moved. */
  position: Point | null;
  /** Null for the default character. */
  characterId: string | null;
  size: SizeName;
  walkingPaused: boolean;
}

/** Reads the settings, using the default for anything missing or damaged. */
export function loadSettings(filePath: string): Settings {
  let stored: Partial<Record<keyof Settings, unknown>> | null = null;
  try {
    stored = JSON.parse(readFileSync(filePath, 'utf8'));
  } catch {
    // Missing at the first start, and not worth stopping for when damaged.
  }
  const { position, characterId, size, walkingPaused } = stored ?? {};
  return {
    position: readPosition(position),
    characterId: typeof characterId === 'string' ? characterId : null,
    size: SIZE_NAMES.find((name) => name === size) ?? 'medium',
    walkingPaused: walkingPaused === true,
  };
}

/** Replaces the file in one step, so a crash cannot leave it half written. */
export function saveSettings(filePath: string, settings: Settings): void {
  const temporaryPath = `${filePath}.tmp`;
  writeFileSync(temporaryPath, JSON.stringify(settings, null, 2));
  renameSync(temporaryPath, filePath);
}

function readPosition(value: unknown): Point | null {
  const { x, y } = (value ?? {}) as Partial<Point>;
  return Number.isSafeInteger(x) && Number.isSafeInteger(y) ? { x: x!, y: y! } : null;
}
