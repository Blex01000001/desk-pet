import type { Direction, FlightAction, FlightUse } from './character.ts';

/** The way from the place of the pet to each side: 1 is to the right, or down. */
export const WAYS: Record<Direction, { x: -1 | 0 | 1; y: -1 | 0 | 1 }> = {
  top: { x: 0, y: -1 },
  bottom: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  'top-left': { x: -1, y: -1 },
  'top-right': { x: 1, y: -1 },
};
export const DIRECTIONS = Object.keys(WAYS) as readonly Direction[];
/** For actions without a choice. */
export const DEFAULT_DIRECTION: Direction = 'top';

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
 * Returns how far away the pet is at `time` of the video, from 0 at its place to
 * 1 out of sight.
 */
export function shareAway(
  use: FlightUse,
  { contact }: Pick<FlightAction, 'contact'>,
  time: number,
  duration: number,
): number {
  const contactAt = contactTime(use, contact, duration);
  // Slows down towards its place.
  if (use === 'start') return Math.max(1 - time / contactAt, 0) ** 2;
  const end = isKnown(duration) ? duration - CLIMB_MARGIN_SECONDS : contactAt + 3;
  // Gets faster on the way.
  const covered = (time - contactAt) / Math.max(end - contactAt, MIN_SECONDS);
  return Math.min(Math.max(covered, 0), 1) ** 2;
}

/** Reads a contact time that was saved or sent. Returns null when it is unusable. */
export function readContact(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

/** Reads a direction that was saved or sent. Returns null when it is unknown. */
export function readDirection(value: unknown): Direction | null {
  return DIRECTIONS.find((direction) => direction === value) ?? null;
}

/** Reads an action that a page sent. Returns null when it has no name. */
export function readFlight(value: unknown): FlightAction | null {
  const { name, contact, inPlace, direction } = Object(value) as Record<string, unknown>;
  if (typeof name !== 'string') return null;
  return {
    name,
    contact: readContact(contact),
    inPlace: inPlace === true,
    direction: readDirection(direction) ?? DEFAULT_DIRECTION,
  };
}

export function isFlightUse(use: unknown): use is FlightUse {
  return use === 'start' || use === 'end';
}
