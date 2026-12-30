/** How often an action is picked, compared with the others for the same use. */
export const DEFAULT_WEIGHT = 1;
const MAX_WEIGHT = 1000;

export interface WeightedAction {
  name: string;
  /** With 0, the action is never picked. */
  weight: number;
}

/** Reads a weight from outside the program. Returns null when it is not usable. */
export function readWeight(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  return Math.round(Math.min(value, MAX_WEIGHT) * 100) / 100;
}
