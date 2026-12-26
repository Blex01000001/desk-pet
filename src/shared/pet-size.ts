/** The size of a pet in percent. */
export const MIN_SIZE = 50;
export const MAX_SIZE = 300;
/** One step changes the window by 16 x 9 pixels, so every size is a whole number of pixels. */
export const SIZE_STEP = 5;
export const NORMAL_SIZE = 100;

/** Returns the nearest size that a pet can have. */
export function limitSize(size: number): number {
  const stepped = Math.round(size / SIZE_STEP) * SIZE_STEP;
  return Math.min(Math.max(stepped, MIN_SIZE), MAX_SIZE);
}
