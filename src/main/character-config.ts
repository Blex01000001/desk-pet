import { MODE_USES, type ActionUse, type ModeUse } from '../shared/action-use.ts';
import type { ModeChanges } from '../shared/manage-bridge.ts';
import type { ActionGroup, CharacterActions, FlightAction, FlightUse } from '../shared/character.ts';
import { DEFAULT_DIRECTION, readFlight } from '../shared/flight.ts';
import { MAX_MODES } from '../shared/mode.ts';
import { readWeight, type WeightedAction } from '../shared/weight.ts';

const MAX_NAME_LENGTH = 40;
/** What the config file calls the contact time. */
const CONTACT_FIELDS = { start: 'landing', end: 'takeoff' } as const;

/** A group of random actions as the config file lists it. */
export interface ConfigGroup extends ActionGroup {
  /** What the pack calls the group. */
  id: string | null;
}

/** What a mode sets differently. Everything else is as in the rest of the config file. */
export interface ConfigMode {
  id: string;
  name: string;
  weights: [action: string, weight: number][];
  uses: [action: string, use: ModeUse][];
  categories: [action: string, category: string][];
}

export interface CharacterConfig {
  name: string | null;
  idle: string[];
  groups: ConfigGroup[];
  clicks: string[];
  drag: string[];
  moves: string[];
  starts: FlightAction[];
  ends: FlightAction[];
  /** The weights of single actions, which count before those of their groups. */
  weights: [action: string, weight: number][];
  modes: ConfigMode[];
}

/**
 * Reads the text of a `<id>-config.json` file. Throws when it is not JSON.
 * Any field that is missing or has the wrong type counts as absent.
 */
export function parseCharacterConfig(text: string): CharacterConfig {
  const config = parseJson(text);
  const animations = asRecord(config.animations);
  return {
    name: readableName(asRecord(asArray(config.pets)[0]).name),
    idle: asStrings(animations.idle),
    groups: asArray(animations.categories).map((entry) => {
      const { id, weight, actions } = asRecord(entry);
      return { id: readableName(id), weight: parseWeight(weight), actions: asStrings(actions) };
    }),
    clicks: [...asStrings(animations.clicks), ...asStrings(animations.impacts)],
    drag: asStrings(animations.drag),
    moves: asStrings(
      asArray(asRecord(animations.moves).actions).map((move) => asRecord(move).name),
    ),
    starts: readFlights(animations, 'start'),
    ends: readFlights(animations, 'end'),
    weights: readWeights(animations.weights),
    modes: readModes(animations.modes),
  };
}

function readWeights(value: unknown): [action: string, weight: number][] {
  return readEntries(value, readWeight);
}

/** Reads a record with the names of actions as its keys. Null stands for a value that is not usable. */
function readEntries<T>(value: unknown, read: (entry: unknown) => T | null): [string, T][] {
  return Object.entries(asRecord(value)).flatMap(([action, entry]): [string, T][] => {
    const usable = read(entry);
    return usable === null ? [] : [[action, usable]];
  });
}

function readModeUse(value: unknown): ModeUse | null {
  return MODE_USES.find((use) => use === value) ?? null;
}

function readModes(value: unknown): ConfigMode[] {
  const modes = new Map<string, ConfigMode>();
  for (const entry of asArray(value)) {
    const id = idOfMode(entry);
    if (id === null || modes.has(id)) continue;
    const { name, weights, uses, categories } = asRecord(entry);
    modes.set(id, {
      id,
      name: readableName(name) ?? id,
      weights: readWeights(weights),
      uses: readEntries(uses, readModeUse),
      categories: readEntries(categories, readableName),
    });
    if (modes.size === MAX_MODES) break;
  }
  return [...modes.values()];
}

/** Someone who writes a config file by hand can leave out the id. */
function idOfMode(entry: unknown): string | null {
  const { id, name } = asRecord(entry);
  return readableName(id) ?? readableName(name);
}

/** Returns the config as it is in `mode`. */
export function configIn(config: CharacterConfig, { weights, uses }: ConfigMode): CharacterConfig {
  const changed = new Set(uses.map(([action]) => action));
  const without = (names: readonly string[]): string[] => names.filter((name) => !changed.has(name));
  const namesFor = (wanted: ModeUse): string[] =>
    uses.filter(([, use]) => use === wanted).map(([action]) => action);
  return {
    ...config,
    idle: [...without(config.idle), ...namesFor('idle')],
    groups: config.groups.map((group) => ({ ...group, actions: without(group.actions) })),
    clicks: [...without(config.clicks), ...namesFor('click')],
    // Only the first one that has a video is played.
    drag: [...namesFor('drag'), ...without(config.drag)],
    moves: [...without(config.moves), ...namesFor('walk')],
    weights: [...new Map([...config.weights, ...weights])],
  };
}

function readFlights(animations: Record<string, unknown>, use: FlightUse): FlightAction[] {
  return asArray(animations[use]).flatMap((entry) => {
    const { [CONTACT_FIELDS[use]]: contact, ...fields } = asRecord(entry);
    return readFlight({ ...fields, contact }) ?? [];
  });
}

/**
 * Returns the text of a config file with `action` listed for `use` and for
 * nothing else the app plays. Fields the app does not know are kept. An idle
 * action that is replaced keeps its place, because the first one decides how
 * large the pet can get.
 */
export function setActionUse(text: string, action: string, use: ActionUse): string {
  const config = parseJson(text);
  const animations = asRecord(config.animations);
  const moves = asRecord(animations.moves);
  const without = (value: unknown): unknown[] =>
    asArray(value).filter((name) => name !== action);

  let idle = asArray(animations.idle);
  if (use !== 'idle') idle = without(idle);
  else if (!idle.includes(action)) idle = [...idle, action];
  const clicks = without(animations.clicks);
  const drag = without(animations.drag);
  const walks = asArray(moves.actions).filter((move) => asRecord(move).name !== action);
  const flightsFor = (flightUse: FlightUse): Record<string, unknown> => {
    const before = asArray(animations[flightUse]);
    const others = before.filter((entry) => asRecord(entry).name !== action);
    // One that is there already keeps its other fields.
    const isNew = others.length === before.length;
    const flights = use !== flightUse ? others : isNew ? [...before, { name: action }] : before;
    return flights.length > 0 || flightUse in animations ? { [flightUse]: flights } : {};
  };
  if (use === 'click') clicks.push(action);
  // Only the first one that has a video is played.
  if (use === 'drag') drag.unshift(action);
  if (use === 'walk') walks.push({ name: action });

  const changed = {
    ...config,
    animations: {
      ...animations,
      idle,
      clicks,
      impacts: without(animations.impacts),
      drag,
      moves: { ...moves, actions: walks },
      ...flightsFor('start'),
      ...flightsFor('end'),
      categories: asArray(animations.categories).map((entry) => {
        const group = asRecord(entry);
        return { ...group, actions: without(group.actions) };
      }),
    },
  };
  return `${JSON.stringify(changed, null, 2)}\n`;
}

/**
 * Returns the text of a config file in which the start or end action `action`
 * has other fields. Those that are absent stay as they are.
 */
export function setFlight(
  text: string,
  action: string,
  { contact, inPlace, direction }: Partial<Omit<FlightAction, 'name'>>,
): string {
  const config = parseJson(text);
  const animations = asRecord(config.animations);
  const changed = { ...animations };
  for (const use of ['start', 'end'] as const) {
    if (!(use in animations)) continue;
    const fields = {
      ...(contact !== undefined && { [CONTACT_FIELDS[use]]: contact }),
      // What an entry without the field means is not written.
      ...(inPlace !== undefined && { inPlace: inPlace || undefined }),
      ...(direction !== undefined && {
        direction: direction === DEFAULT_DIRECTION ? undefined : direction,
      }),
    };
    changed[use] = asArray(animations[use]).map((entry) =>
      asRecord(entry).name === action ? { ...asRecord(entry), ...fields } : entry,
    );
  }
  return `${JSON.stringify({ ...config, animations: changed }, null, 2)}\n`;
}

/**
 * Returns the text of a config file that gives `action` a weight of its own, only
 * in the mode `modeId` unless that is null.
 */
export function setActionWeight(
  text: string,
  action: string,
  weight: number,
  modeId: string | null = null,
): string {
  if (modeId !== null) {
    return setInMode(text, modeId, action, { weight });
  }
  const config = parseJson(text);
  const animations = asRecord(config.animations);
  const weights = { ...asRecord(animations.weights), [action]: weight };
  return `${JSON.stringify({ ...config, animations: { ...animations, weights } }, null, 2)}\n`;
}

/**
 * Returns the text of a config file in which a mode sets other things for `action`.
 * Null makes it follow the normal mode again.
 */
export function setInMode(
  text: string,
  modeId: string,
  action: string,
  { weight, use, category }: Omit<ModeChanges, 'id'>,
): string {
  const set = (values: unknown, value: unknown): Record<string, unknown> => {
    const { [action]: _before, ...others } = asRecord(values);
    return value === null ? others : { ...others, [action]: value };
  };
  return changeMode(text, modeId, (mode) => ({
    ...mode,
    ...(weight !== undefined && { weights: set(mode.weights, weight) }),
    ...(use !== undefined && { uses: set(mode.uses, use) }),
    ...(category !== undefined && { categories: set(mode.categories, category) }),
  }));
}

/** Returns the text of a config file with another mode, which starts like `copiedId` unless that is null. */
export function addMode(text: string, id: string, name: string, copiedId: string | null): string {
  return mapModes(text, (modes) => {
    const copied = modes.find((mode) => copiedId !== null && idOfMode(mode) === copiedId);
    return [...modes, { ...asRecord(copied), id, name }];
  });
}

/** Returns the text of a config file in which a mode has another name. */
export function renameMode(text: string, id: string, name: string): string {
  return changeMode(text, id, (mode) => ({ ...mode, name }));
}

/** Returns the text of a config file without a mode. */
export function removeMode(text: string, id: string): string {
  return mapModes(text, (modes) => modes.filter((mode) => idOfMode(mode) !== id));
}

function changeMode(
  text: string,
  id: string,
  change: (mode: Record<string, unknown>) => Record<string, unknown>,
): string {
  return mapModes(text, (modes) =>
    // The id is written down, because without one it follows the name.
    modes.map((mode) => (idOfMode(mode) === id ? { ...change(asRecord(mode)), id } : mode)),
  );
}

function mapModes(text: string, change: (modes: unknown[]) => unknown[]): string {
  const config = parseJson(text);
  const animations = asRecord(config.animations);
  const modes = change(asArray(animations.modes));
  return `${JSON.stringify({ ...config, animations: { ...animations, modes } }, null, 2)}\n`;
}

/** Returns the text of a config file that lists `action` under the name `name`. */
export function renameAction(text: string, action: string, name: string): string {
  // The new name may be listed already, for a video that the pack lacks.
  return mapActions(text, (other) => (other === action ? name : other === name ? null : other));
}

/** Returns the text of a config file that does not list `action` any more. */
export function removeAction(text: string, action: string): string {
  return mapActions(text, (other) => (other === action ? null : other));
}

/** Changes the names in every list of actions the app reads. Null removes an entry. */
function mapActions(text: string, change: (name: string) => string | null): string {
  const config = parseJson(text);
  const animations = asRecord(config.animations);
  const mapNames = (value: unknown): unknown[] =>
    asArray(value)
      .map((name) => (typeof name === 'string' ? change(name) : name))
      .filter((name) => name !== null);
  /** For lists of objects that have a name. */
  const mapEntries = (value: unknown): unknown[] =>
    asArray(value).flatMap((entry) => {
      const { name } = asRecord(entry);
      if (typeof name !== 'string') return [entry];
      const newName = change(name);
      return newName === null ? [] : [{ ...asRecord(entry), name: newName }];
    });

  /** For records whose keys are names of actions. */
  const mapKeys = (value: unknown): Record<string, unknown> =>
    Object.fromEntries(
      Object.entries(asRecord(value)).flatMap(([name, entry]) => {
        const newName = change(name);
        return newName === null ? [] : [[newName, entry]];
      }),
    );

  const changed: Record<string, unknown> = { ...animations };
  for (const list of ['idle', 'clicks', 'impacts', 'drag']) {
    if (list in animations) changed[list] = mapNames(animations[list]);
  }
  if ('moves' in animations) {
    const moves = asRecord(animations.moves);
    changed.moves = { ...moves, actions: mapEntries(moves.actions) };
  }
  for (const use of ['start', 'end']) {
    if (use in animations) changed[use] = mapEntries(animations[use]);
  }
  if ('weights' in animations) changed.weights = mapKeys(animations.weights);
  if ('modes' in animations) {
    changed.modes = asArray(animations.modes).map((entry) => {
      const mode = { ...asRecord(entry) };
      for (const key of ['weights', 'uses', 'categories']) {
        if (key in mode) mode[key] = mapKeys(mode[key]);
      }
      return mode;
    });
  }
  if ('categories' in animations) {
    changed.categories = asArray(animations.categories).map((entry) => {
      const group = asRecord(entry);
      return { ...group, actions: mapNames(group.actions) };
    });
  }
  return `${JSON.stringify({ ...config, animations: changed }, null, 2)}\n`;
}

/**
 * Sorts the videos a character really has. Each one belongs to the first match
 * of drag, click, start, end, idle and other, so an action listed for clicks is not also
 * played at random. Actions without a video are skipped. A character without an
 * idle action rests with those in `otherRest`, if there are any.
 */
export function classifyActions(
  config: CharacterConfig,
  videos: readonly string[],
  otherRest: readonly string[] = [],
): CharacterActions {
  const drag = new Set(config.drag);
  const click = new Set(config.clicks);
  const starts = new Map(config.starts.map((start) => [start.name, start]));
  const ends = new Map(config.ends.map((end) => [end.name, end]));
  const idle = new Set([...config.idle, ...config.groups.flatMap((group) => group.actions)]);
  const moves = new Set(config.moves);

  const isClick = (name: string): boolean => !drag.has(name) && click.has(name);
  const isStart = (name: string): boolean =>
    !drag.has(name) && !click.has(name) && starts.has(name);
  const isEnd = (name: string): boolean =>
    !drag.has(name) && !click.has(name) && !starts.has(name) && ends.has(name);
  const isIdle = (name: string): boolean =>
    !drag.has(name) &&
    !click.has(name) &&
    !starts.has(name) &&
    !ends.has(name) &&
    idle.has(name);
  const others = videos.filter(
    (name) =>
      !drag.has(name) &&
      !click.has(name) &&
      !starts.has(name) &&
      !ends.has(name) &&
      !idle.has(name),
  );
  const available = new Set(videos);
  const keepIdle = (names: readonly string[]): string[] =>
    [...new Set(names)].filter((name) => available.has(name) && isIdle(name));

  const weights = config.weights.filter(([name]) => available.has(name));
  const random = weighRandom(
    config.groups.map(({ weight, actions }) => ({ weight, actions: keepIdle(actions) })),
    new Map(weights),
  );

  // A pack may name no usable idle action, but the pet must still show something.
  const fallbacks = [
    keepIdle(config.idle),
    [...otherRest],
    random.filter(({ weight }) => weight > 0).map(({ name }) => name),
    videos.filter((name) => !isStart(name) && !isEnd(name)).slice(0, 1),
    videos.slice(0, 1),
  ];

  return {
    rest: fallbacks.find((names) => names.length > 0) ?? [],
    random,
    walk: others.filter((name) => moves.has(name)),
    drag: config.drag.find((name) => available.has(name)) ?? null,
    click: videos.filter(isClick),
    start: videos.filter(isStart).map((name) => starts.get(name)!),
    end: videos.filter(isEnd).map((name) => ends.get(name)!),
    other: others.filter((name) => !moves.has(name)),
    weights,
  };
}

/** Splits the weight of each group among its actions that have none of their own. */
function weighRandom(
  groups: readonly ActionGroup[],
  weights: ReadonlyMap<string, number>,
): WeightedAction[] {
  const shares = new Map<string, number>();
  for (const { weight, actions } of groups) {
    for (const name of actions) {
      shares.set(name, (shares.get(name) ?? 0) + weight / actions.length);
    }
  }
  return [...shares].map(([name, share]) => ({ name, weight: weights.get(name) ?? share }));
}

function parseJson(text: string): Record<string, unknown> {
  return asRecord(JSON.parse(text.replace(/^\uFEFF/, '')));
}

/** Cleans up a name from a pack for the menu. Returns null when nothing is left. */
export function readableName(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  // Control characters could disguise the name in the menu.
  const readable = value.replace(/[\p{Cc}\p{Bidi_Control}]/gu, '').trim();
  return [...readable].slice(0, MAX_NAME_LENGTH).join('') || null;
}

function parseWeight(value: unknown): number {
  return typeof value === 'number' && value >= 0 ? value : 1;
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asStrings(value: unknown): string[] {
  return asArray(value).filter((item) => typeof item === 'string');
}
