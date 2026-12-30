import type { WalkRoom } from '../shared/pet-bridge.ts';
import type { WeightedAction } from '../shared/weight.ts';

const MIN_WALK = 80;
const MAX_WALK = 360;

/** Returns a number from 0 up to, but not including, 1. */
export type Random = () => number;

export function between(min: number, max: number, random: Random): number {
  return min + (max - min) * random();
}

export function pick<T>(items: readonly T[], random: Random): T | undefined {
  return items[Math.floor(random() * items.length)];
}

/** Picks an action by weight. Returns undefined when none has a weight above 0. */
export function pickWeighted(
  actions: readonly WeightedAction[],
  random: Random,
): string | undefined {
  const total = actions.reduce((sum, { weight }) => sum + weight, 0);
  let remaining = random() * total;
  for (const { name, weight } of actions) {
    remaining -= weight;
    if (remaining < 0) return name;
  }
  return undefined;
}

/**
 * Picks how far to walk, negative for left. Returns null when neither side has
 * enough room.
 */
export function pickWalk(room: WalkRoom, random: Random): number | null {
  const directions = [
    { sign: -1, room: room.left },
    { sign: 1, room: room.right },
  ].filter((direction) => direction.room >= MIN_WALK);
  const direction = pick(directions, random);
  if (direction === undefined) return null;
  return direction.sign * between(MIN_WALK, Math.min(MAX_WALK, direction.room), random);
}
