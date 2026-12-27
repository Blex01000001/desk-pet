import type { FlightAction, FlightUse } from './character.ts';

interface Assumption {
  /** The share of the video. */
  share: number;
  /** Used while the length of the video is not known. Some recorders do not store it. */
  seconds: number;
}

/** When the feet touch or leave the ground when nobody has set it. */
const ASSUMED: Record<FlightUse, Assumption> = {
  start: { share: 0.75, seconds: 3 },
  end: { share: 0.25, seconds: 1 },
};
const MIN_SECONDS = 0.1;
/** What a take-off keeps for the way up, however late the feet leave the ground. */
const MIN_CLIMB_SECONDS = 0.5;
/** The way up ends a little before the video, which has no frame at its very end. */
const CLIMB_MARGIN_SECONDS = 0.1;

const isKnown = (duration: number): boolean => Number.isFinite(duration) && duration > 0;

/** Returns the latest contact time that fits a video. */
export function lastContact(use: FlightUse, duration: number): number {
  return Math.max(use === 'start' ? duration : duration - MIN_CLIMB_SECONDS, MIN_SECONDS);
}

/**
 * Returns when the feet touch or leave the ground, in seconds from the start of
 * the video. `chosen` is what a person has set, or null.
 */
export function contactTime(use: FlightUse, chosen: number | null, duration: number): number {
  const { share, seconds } = ASSUMED[use];
  if (!isKnown(duration)) return Math.max(chosen ?? seconds, MIN_SECONDS);
  const wanted = Math.max(chosen ?? duration * share, MIN_SECONDS);
  return Math.min(wanted, lastContact(use, duration));
}

/**
 * Returns how high the pet is at `time` of the video, from 0 on the ground to 1
 * above the display.
 */
export function heightShare(
  use: FlightUse,
  { contact }: FlightAction,
  time: number,
  duration: number,
): number {
  const contactAt = contactTime(use, contact, duration);
  // Slows down towards the ground.
  if (use === 'start') return Math.max(1 - time / contactAt, 0) ** 2;
  const end = isKnown(duration) ? duration - CLIMB_MARGIN_SECONDS : contactAt + 3;
  // Gets faster on the way up.
  const climbed = (time - contactAt) / Math.max(end - contactAt, MIN_SECONDS);
  return Math.min(Math.max(climbed, 0), 1) ** 2;
}

/** Reads a contact time that was saved or sent. Returns null when it is unusable. */
export function readContact(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

export function isFlightUse(use: unknown): use is FlightUse {
  return use === 'start' || use === 'end';
}
