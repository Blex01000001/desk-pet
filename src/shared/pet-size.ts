interface Size {
  width: number;
  height: number;
}

/** The window of a pet at 100%. */
const NORMAL_WINDOW: Size = { width: 320, height: 180 };

/** The size of a pet in percent. */
export const MIN_SIZE = 50;
/** One step changes the window by 16 x 9 pixels. */
export const SIZE_STEP = 5;
export const NORMAL_SIZE = 100;
/** The largest size when the resolution of the video cannot be read. */
const FALLBACK_MAX_SIZE = 300;

/** Returns the window of a pet in whole pixels. */
export function windowSize(percent: number): Size {
  return {
    width: Math.round((NORMAL_WINDOW.width * percent) / 100),
    height: Math.round((NORMAL_WINDOW.height * percent) / 100),
  };
}

/**
 * Returns the size at which a video, enlarged by `scale` to line it up, shows
 * each of its pixels on one pixel of a display that is not scaled.
 */
export function originalSize(video: Size, scale: number): number {
  const fitted = Math.min(NORMAL_WINDOW.width / video.width, NORMAL_WINDOW.height / video.height);
  return 100 / (fitted * scale);
}

/** Returns the largest size on a display. `original` is null when it is not known. */
export function maxSize(original: number | null, displayScale: number): number {
  return original === null ? FALLBACK_MAX_SIZE : Math.max(original / displayScale, MIN_SIZE);
}

/** Returns the nearest size on the slider, which ends exactly at `max`. */
export function limitSize(size: number, max: number): number {
  if (size >= max) return max;
  const stepped = Math.round(size / SIZE_STEP) * SIZE_STEP;
  return Math.min(Math.max(stepped, MIN_SIZE), max);
}
