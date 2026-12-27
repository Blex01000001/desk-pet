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

function isSafeSegment(segment: string): boolean {
  // The last check also covers "." and "..", and the first one empty segments.
  return (
    segment !== '' &&
    !/[\u0000-\u001f\u007f-\u009f\\<>:"|?*]/.test(segment) &&
    !RESERVED_ON_WINDOWS.test(segment.split('.')[0]!.trimEnd()) &&
    !/[.\s]$/.test(segment)
  );
}
