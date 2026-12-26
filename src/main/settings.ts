import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import type { Point } from '../shared/pet-bridge.ts';

export interface Settings {
  /** Top left corner of the pet window. Absent until the pet is first moved. */
  position?: Point;
}

/** Reads the settings, leaving out anything missing or damaged. */
export function loadSettings(filePath: string): Settings {
  let stored: unknown;
  try {
    stored = JSON.parse(readFileSync(filePath, 'utf8'));
  } catch {
    return {};
  }
  const position = (stored as { position?: Partial<Point> } | null)?.position;
  return Number.isSafeInteger(position?.x) && Number.isSafeInteger(position?.y)
    ? { position: { x: position!.x!, y: position!.y! } }
    : {};
}

/** Replaces the file in one step, so a crash cannot leave it half written. */
export function saveSettings(filePath: string, settings: Settings): void {
  const temporaryPath = `${filePath}.tmp`;
  writeFileSync(temporaryPath, JSON.stringify(settings, null, 2));
  renameSync(temporaryPath, filePath);
}
