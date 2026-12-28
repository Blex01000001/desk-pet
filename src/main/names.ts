import { texts } from './texts.ts';

const CHARACTER_ID = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
const RESERVED_ON_WINDOWS = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i;
const MAX_PATH_LENGTH = 240;
/** Short enough for an id, a folder and an action to fit into one path. */
const MAX_NAME_LENGTH = 60;

export function isCharacterId(id: string): boolean {
  return CHARACTER_ID.test(id) && !RESERVED_ON_WINDOWS.test(id);
}

/** Tells whether a path from a zip could safely exist on Windows. */
export function isSafeZipPath(zipPath: string): boolean {
  if (zipPath.length > MAX_PATH_LENGTH) return false;
  // Folders end with a slash.
  return zipPath.replace(/\/$/, '').split('/').every(isSafeSegment);
}

/** Tells whether a person may give this name to an action or a folder. */
export function isUsableName(name: string): boolean {
  return (
    name.length <= MAX_NAME_LENGTH &&
    // Addresses cannot hold half of a surrogate pair.
    name.isWellFormed() &&
    !name.includes('/') &&
    isSafeSegment(name)
  );
}

/** Suggests an unused name for an action whose video file has this name, without extension. */
export function suggestActionName(fileName: string, taken: readonly string[]): string {
  const find = (name: string): string | undefined =>
    taken.find((other) => other.toLowerCase() === name.toLowerCase());
  // The same file again is meant to replace the action it became.
  const same = find(fileName);
  if (same !== undefined) return same;

  // ComfyUI ends its files with a counter, as in "wave_00001_".
  const readable = fileName
    .replace(/_\d{5}_$/, '')
    .slice(0, MAX_NAME_LENGTH - ' 999'.length)
    .replace(/[.\s]+$/, '');
  const name = isUsableName(readable) ? readable : texts.addAction.fallbackName;
  let suggested = name;
  for (let count = 2; find(suggested) !== undefined; count++) suggested = `${name} ${count}`;
  return suggested;
}

function isSafeSegment(segment: string): boolean {
  // The last check also covers "." and "..", and the first one empty segments.
  return (
    segment !== '' &&
    !/[\u0000-\u001f\u007f-\u009f\\<>:"|?*]/.test(segment) &&
    !RESERVED_ON_WINDOWS.test(segment.split('.')[0]!.trimEnd()) &&
    !/[.\s]$/.test(segment)
  );
}
