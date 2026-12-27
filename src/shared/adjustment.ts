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
  label: string;
  detail: string;
  unit: string;
  min: number;
  max: number;
  step: number;
}

export const ADJUSTMENT_RANGES: readonly AdjustmentRange[] = [
  {
    key: 'shrink',
    label: '邊緣內縮',
    detail: '輪廓殘留一圈雜邊時調高。太高會吃掉細的頭髮。',
    unit: '像素',
    min: 0,
    max: 10,
    step: 0.5,
  },
  {
    key: 'feather',
    label: '邊緣柔化',
    detail: '讓輪廓變模糊，減少鋸齒。',
    unit: '像素',
    min: 0,
    max: 5,
    step: 0.5,
  },
  {
    key: 'clear',
    label: '清除殘留',
    detail: '背景還有淡淡的髒點或薄霧時調高。',
    unit: '%',
    min: 0,
    max: 45,
    step: 1,
  },
  {
    key: 'solid',
    label: '補實角色',
    detail: '角色身上變成半透明時調高。',
    unit: '%',
    min: 0,
    max: 30,
    step: 1,
  },
  {
    key: 'despill',
    label: '去綠邊範圍',
    detail: '輪廓內側泛綠時調高，邊緣顏色不對時調低。',
    unit: '像素',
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

/** Reads what was saved or sent, and leaves out frames that make no sense. */
export function readKeying(value: unknown): Keying {
  const { adjustment, frames } = Object(value) as Partial<Record<keyof Keying, unknown>>;
  const own = new Map<number, Adjustment>();
  for (const entry of Array.isArray(frames) ? frames : []) {
    const { frame, adjustment } = Object(entry) as Partial<Record<keyof FrameAdjustment, unknown>>;
    if (Number.isSafeInteger(frame) && (frame as number) >= 1) {
      own.set(frame as number, readAdjustment(adjustment));
    }
  }
  return { adjustment: readAdjustment(adjustment), frames: toFrames(own) };
}

export function toFrames(own: ReadonlyMap<number, Adjustment>): FrameAdjustment[] {
  return [...own]
    .map(([frame, adjustment]) => ({ frame, adjustment }))
    .sort((a, b) => a.frame - b.frame);
}

/** Counts the frames from another place, and drops those outside of 1 to `count`. */
export function moveFrames({ adjustment, frames }: Keying, by: number, count = Infinity): Keying {
  return {
    adjustment,
    frames: frames
      .map(({ frame, adjustment }) => ({ frame: frame + by, adjustment }))
      .filter(({ frame }) => frame >= 1 && frame <= count),
  };
}
