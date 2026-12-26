import { renameSync, writeFileSync } from 'node:fs';

/** Replaces the file in one step, so a crash cannot leave it half written. */
export function saveJson(filePath: string, value: unknown): void {
  const temporaryPath = `${filePath}.tmp`;
  writeFileSync(temporaryPath, JSON.stringify(value, null, 2));
  renameSync(temporaryPath, filePath);
}
