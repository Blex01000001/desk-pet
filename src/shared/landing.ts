/** How far into the video the feet touch the ground when nobody has set it. */
const DEFAULT_SHARE = 0.75;
/** Used while the length of the video is not known. Some recorders do not store it. */
const DEFAULT_SECONDS = 3;
const MIN_SECONDS = 0.1;

/**
 * Returns when the feet touch the ground, in seconds from the start of the
 * video. `chosen` is what a person has set, or null.
 */
export function landingTime(chosen: number | null, duration: number): number {
  const isKnown = Number.isFinite(duration) && duration > 0;
  const wanted = chosen ?? (isKnown ? duration * DEFAULT_SHARE : DEFAULT_SECONDS);
  return Math.max(isKnown ? Math.min(wanted, duration) : wanted, MIN_SECONDS);
}

/** Reads a landing time that was saved or sent. Returns null when it is unusable. */
export function readLanding(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}
