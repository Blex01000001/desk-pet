interface Size {
  width: number;
  height: number;
}

/** After this time, about a third of the way is left. */
const EASE_MS = 60;

/**
 * Returns the size that comes `elapsed` milliseconds after `now` on the way to
 * `target`. It differs from the target by an even width, so that the middle
 * does not shake, and arrives there exactly.
 */
export function easeSize(now: Size, target: Size, elapsed: number): Size {
  const left = Math.exp(-Math.max(elapsed, 0) / EASE_MS);
  const steps = Math.trunc(((now.width - target.width) * left) / 2);
  if (steps === 0) return target;
  const width = target.width + 2 * steps;
  return { width, height: (target.height * width) / target.width };
}
