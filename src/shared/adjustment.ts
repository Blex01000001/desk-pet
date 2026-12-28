import { readPatches, type Patch } from './patch.ts';

/** How the background is removed. The background-removal tool knows the same names. */
export interface Adjustment {
  shrink: number;
  feather: number;
  clear: number;
  solid: number;
  despill: number;
  /** Whether what stands in the corners where generators print a watermark is removed. */
  watermarks: boolean;
}

export interface FrameAdjustment {
  /** Counted from 1. */
  frame: number;
  adjustment: Adjustment;
}

/** How the background of a whole video is removed. */
export interface Keying {
  adjustment: Adjustment;
  /** The frames that have settings of their own, in order. */
  frames: FrameAdjustment[];
  /** Areas that are covered before that. Later ones cover earlier ones. */
  patches: Patch[];
}

export const DEFAULT_ADJUSTMENT: Readonly<Adjustment> = {
  shrink: 0,
  feather: 0,
  clear: 10,
  solid: 5,
  despill: 4.5,
  watermarks: true,
};

export interface AdjustmentRange {
  key: Exclude<keyof Adjustment, 'watermarks'>;
  unit: 'pixels' | 'percent';
  min: number;
  max: number;
  step: number;
}

export const ADJUSTMENT_RANGES: readonly AdjustmentRange[] = [
  {
    key: 'shrink',
    unit: 'pixels',
    min: 0,
    max: 10,
    step: 0.5,
  },
  {
    key: 'feather',
    unit: 'pixels',
    min: 0,
    max: 5,
    step: 0.5,
  },
  {
    key: 'clear',
    unit: 'percent',
    min: 0,
    max: 45,
    step: 1,
  },
  {
    key: 'solid',
    unit: 'percent',
    min: 0,
    max: 30,
    step: 1,
  },
  {
    key: 'despill',
    unit: 'pixels',
    min: 0,
    max: 8,
    step: 0.5,
  },
];

/** Reads values that were saved or sent, using the default for anything missing or damaged. */
export function readAdjustment(value: unknown): Adjustment {
  const stored = Object(value) as Partial<Record<keyof Adjustment, unknown>>;
  const result: Adjustment = { ...DEFAULT_ADJUSTMENT, watermarks: stored.watermarks !== false };
  for (const { key, min, max, step } of ADJUSTMENT_RANGES) {
    const number = stored[key];
    if (typeof number !== 'number' || !Number.isFinite(number)) continue;
    result[key] = Math.min(max, Math.max(min, Math.round(number / step) * step));
  }
  return result;
}

/** Reads what was sent. */
export function readKeying(value: unknown): Keying {
  const { adjustment, frames, patches } = Object(value) as Partial<Record<keyof Keying, unknown>>;
  return {
    adjustment: readAdjustment(adjustment),
    frames: readFrames(frames),
    patches: readPatches(patches),
  };
}

/** Reads what was saved or sent, and leaves out frames that make no sense. */
export function readFrames(value: unknown): FrameAdjustment[] {
  const own = new Map<number, Adjustment>();
  for (const entry of Array.isArray(value) ? value : []) {
    const { frame, adjustment } = Object(entry) as Partial<Record<keyof FrameAdjustment, unknown>>;
    if (Number.isSafeInteger(frame) && (frame as number) >= 1) {
      own.set(frame as number, readAdjustment(adjustment));
    }
  }
  return toFrames(own);
}

export function toFrames(own: ReadonlyMap<number, Adjustment>): FrameAdjustment[] {
  return [...own]
    .map(([frame, adjustment]) => ({ frame, adjustment }))
    .sort((a, b) => a.frame - b.frame);
}
