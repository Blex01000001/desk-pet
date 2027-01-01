/** The uses a person can choose for an action. */
export type ActionUse = 'idle' | 'click' | 'drag' | 'walk' | 'start' | 'end';

export const ACTION_USES: readonly ActionUse[] = ['idle', 'click', 'drag', 'walk', 'start', 'end'];

/** The uses a mode can give to an action. Arriving and leaving are the same in every mode. */
export const MODE_USES = ['idle', 'click', 'drag', 'walk'] as const;
export type ModeUse = (typeof MODE_USES)[number];
