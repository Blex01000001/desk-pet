/** More would make the menu hard to use. */
export const MAX_MODES = 20;
export const MAX_MODE_NAME_LENGTH = 40;

/** Keeps the names of modes apart the way a person does. */
export function isSameModeName(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}
