const VIDEO_PATH = /^\/characters\/([^/]+)\/([^/]+)\.webm$/;

/** The address, relative to the page, of one action of a character. */
export function videoUrl(characterId: string, action: string): string {
  return `characters/${encodeURIComponent(characterId)}/${encodeURIComponent(action)}.webm`;
}

/** Reads back an address made by `videoUrl`. Returns null for any other path. */
export function parseVideoPath(
  pathname: string,
): { characterId: string; action: string } | null {
  const match = VIDEO_PATH.exec(pathname);
  if (match === null) return null;
  try {
    return {
      characterId: decodeURIComponent(match[1]!),
      action: decodeURIComponent(match[2]!),
    };
  } catch {
    return null;
  }
}
