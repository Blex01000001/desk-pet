import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';
import type { Keying } from '../shared/adjustment.ts';
import type {
  FollowRequest,
  FollowResult,
  PictureInfo,
  PreviewRequest,
} from '../shared/green-screen-bridge.ts';
import { readColor, readPoint, type Patch } from '../shared/patch.ts';
import { ImportError } from './import-error.ts';
import { filesOf, type PictureSequence } from './pictures.ts';
import { language, texts } from './texts.ts';

// The tool is a program of its own, which the person downloads separately. Its
// video encoder has a license that does not fit into this app.

/** The version of the tool's interface that this app speaks. */
const INTERFACE = 1;
/** The folder inside the tool's zip. Windows extracts it into another folder of that name. */
const INNER_FOLDER = 'green-screen-tool';
const MAX_LOG_LENGTH = 10_000;
/** The tool gives up sooner by itself, for example without a connection. */
const UPDATE_TIMEOUT_MS = 90_000;

export interface GreenScreenTool {
  folder: string;
  /** The program and its first arguments. */
  command: readonly [string, ...string[]];
  /** The same for updating the tool. Null for versions that cannot do that. */
  updateCommand: readonly [string, ...string[]] | null;
  /** The languages its messages can be in. Empty for versions that only know Chinese. */
  languages: readonly unknown[];
}

/** Whose size and place in the picture to use. */
export type Standard =
  | { kind: 'known'; name: string }
  /** Measured from the video `measure` and then remembered by the tool. */
  | { kind: 'new'; name: string; measure: string; replace: boolean };

export interface Progress {
  stage: 'measure' | 'convert';
  /** From 0 to 1. Null when the length of the video is not known. */
  fraction: number | null;
}

/** The tool while it waits for the settings to use. */
export interface Trial {
  /** The number of frames. */
  total: number;
  /** Null when this version of the tool cannot cover areas. */
  picture: PictureInfo | null;
  /** Writes a frame to a PNG file. One at a time. Rejects when the tool stops. */
  preview(request: PreviewRequest, output: string): Promise<void>;
  /** Also while a preview is under way. Rejects when the tool stops. */
  follow(request: FollowRequest): Promise<FollowResult>;
}

export type ToolResult =
  | { kind: 'done'; warnings: string[] }
  /** The tool does not know the name. It knows the ones in `known`. */
  | { kind: 'unknown'; known: string[] }
  /** A new character has the name of one that the tool knows. */
  | { kind: 'taken' }
  | { kind: 'cancelled' };

/** Finds the tool in the folder a person chose. Throws an ImportError when it is not there. */
export async function findTool(folder: string): Promise<GreenScreenTool> {
  for (const candidate of [folder, path.join(folder, INNER_FOLDER)]) {
    const text = await readFile(path.join(candidate, 'interface.json'), 'utf8').catch(() => null);
    if (text !== null) return readInterface(candidate, text);
    if ((await stat(path.join(candidate, 'app', 'main.py')).catch(() => null)) !== null) {
      throw new ImportError(texts.toolErrors.old);
    }
  }
  throw new ImportError(texts.toolErrors.missing);
}

function readInterface(folder: string, text: string): GreenScreenTool {
  let stored: Partial<
    Record<'interface' | 'command' | 'update' | 'frames' | 'languages', unknown>
  > | null = null;
  try {
    stored = JSON.parse(text);
  } catch {
    // Refused below, like any other content that makes no sense.
  }
  if (stored?.interface !== INTERFACE) {
    throw new ImportError(texts.toolErrors.incompatible);
  }
  const command = readCommand(folder, stored.command);
  if (command === null) throw new ImportError(texts.toolErrors.incomplete);
  // Every version that can do this also takes pictures and shows single frames.
  if (stored.frames !== true) throw new ImportError(texts.toolErrors.old);
  return {
    folder,
    command,
    updateCommand: readCommand(folder, stored.update),
    languages: Array.isArray(stored.languages) ? stored.languages : [],
  };
}

function readCommand(folder: string, stored: unknown): [string, ...string[]] | null {
  if (!Array.isArray(stored) || !stored.every((part) => typeof part === 'string')) return null;
  const [program, ...first] = stored as string[];
  return program === undefined ? null : [path.resolve(folder, program), ...first];
}

/**
 * Lets the tool replace itself with its newest version, and waits until it is done. Never
 * rejects, because the tool stays usable when that fails. Returns what the tool answered.
 */
export async function updateTool(tool: GreenScreenTool): Promise<string | null> {
  if (tool.updateCommand === null) return null;
  const [program, ...options] = tool.updateCommand;
  try {
    const { stdout } = await promisify(execFile)(program, options, {
      cwd: tool.folder,
      windowsHide: true,
      timeout: UPDATE_TIMEOUT_MS,
    });
    return String(parseEvent(stdout).event);
  } catch (error) {
    console.error('Could not update the background-removal tool:', error);
    return null;
  }
}

/** Writes the list that the tool takes in place of a video. Its name has to end in .json. */
export async function writePictureList(
  file: string,
  sequence: PictureSequence,
): Promise<void> {
  await writeFile(file, JSON.stringify({ rate: sequence.rate, pictures: filesOf(sequence) }));
}

/**
 * Removes the green background of `video`, which can also be a list made by
 * `writePictureList`, and writes the result to `output`. Before that, `adjust`
 * decides on the settings. Null from it cancels.
 * Throws an ImportError when the tool refuses the video or fails.
 */
export async function runTool(
  tool: GreenScreenTool,
  { video, output, standard }: { video: string; output: string; standard: Standard },
  signal: AbortSignal,
  adjust: (trial: Trial) => Promise<Keying | null>,
  onProgress: (progress: Progress) => void,
): Promise<ToolResult> {
  if (signal.aborted) return { kind: 'cancelled' };
  const [program, ...first] = tool.command;
  // In one piece, so that a name that begins with "-" is not taken for an option.
  const who =
    standard.kind === 'known'
      ? [`--character=${standard.name}`]
      : [
          `--new-character=${standard.name}`,
          `--measure=${standard.measure}`,
          ...(standard.replace ? ['--replace'] : []),
        ];
  const speaks = tool.languages.includes(language) ? [`--language=${language}`] : [];
  const options = ['--events', '--adjust', ...speaks, ...who, `--output=${output}`];
  const child = spawn(program, [...first, ...options, video], {
    cwd: tool.folder,
    // Otherwise a black window opens.
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const kill = (): void => void child.kill();
  signal.addEventListener('abort', kill);
  // The tool may have stopped already, which is noticed below.
  child.stdin.on('error', () => {});
  const send = (request: object): void => void child.stdin.write(`${JSON.stringify(request)}\n`);
  let log = '';
  child.stderr.setEncoding('utf8').on('data', (text: string) => {
    log = (log + text).slice(-MAX_LOG_LENGTH);
  });
  const closed = once(child, 'close');

  let result: ToolResult | null = null;
  let problem: string | null = null;
  let wasDeclined = false;
  // The tool answers in the order of the requests.
  const pending: PromiseWithResolvers<Record<string, unknown>>[] = [];
  const ask = async (request: object): Promise<Record<string, unknown>> => {
    if (child.exitCode !== null) throw new Error('The tool has stopped.');
    const answer = Promise.withResolvers<Record<string, unknown>>();
    pending.push(answer);
    send(request);
    return answer.promise;
  };
  const preview: Trial['preview'] = async (
    { frame, adjustment, patches, isOriginal },
    output,
  ) => {
    await ask({
      preview: frame,
      settings: adjustment,
      patches: patches.map(describePatch),
      original: isOriginal,
      output,
    });
  };
  const follow: Trial['follow'] = async ({ frame, x, y, tolerance, target, isSingle }) =>
    readFollowed(await ask({ follow: frame, x, y, tolerance, target, single: isSingle }));
  const decide = async (total: number, picture: PictureInfo | null): Promise<void> => {
    const keying = await adjust({ total, picture, preview, follow }).catch((error: unknown) => {
      console.error('Could not adjust the background removal:', error);
      return null;
    });
    if (keying !== null) {
      const frames = keying.frames.map(({ frame, adjustment }) => ({ frame, settings: adjustment }));
      const patches = keying.patches.map(describePatch);
      return send({ convert: keying.adjustment, frames, patches });
    }
    wasDeclined = true;
    child.kill();
  };
  const warnings: string[] = [];
  createInterface({ input: child.stdout }).on('line', (line) => {
    const event = parseEvent(line);
    if (event.event === 'progress') {
      onProgress({
        stage: event.stage === 'measure' ? 'measure' : 'convert',
        fraction: fractionOf(event.frame, event.total),
      });
    }
    if (event.event === 'adjust') {
      const total = typeof event.total === 'number' ? Math.max(1, Math.floor(event.total)) : 1;
      void decide(total, readPicture(event));
    }
    if (event.event === 'preview' || event.event === 'followed') pending.shift()?.resolve(event);
    if (event.event === 'warning') warnings.push(String(event.text));
    if (event.event === 'problem') problem = String(event.text);
    if (event.event === 'finished') result = { kind: 'done', warnings };
    if (event.event === 'known-character') result = { kind: 'taken' };
    if (event.event === 'unknown-character') {
      const known = Array.isArray(event.known) ? event.known : [];
      result = { kind: 'unknown', known: known.filter((name) => typeof name === 'string') };
    }
  });

  try {
    await closed;
  } catch (error) {
    throw new ImportError(texts.toolErrors.notStarted, {
      cause: error,
    });
  } finally {
    signal.removeEventListener('abort', kill);
    for (const answer of pending) answer.reject(new Error('The tool has stopped.'));
  }
  if (signal.aborted || wasDeclined) return { kind: 'cancelled' };
  if (problem !== null) throw new ImportError(problem);
  if (result === null) {
    console.error('The green-screen tool failed:', log);
    throw new ImportError(texts.toolErrors.stopped);
  }
  return result;
}

/** Earlier versions of the tool do not tell this. */
function readPicture({ crop, background, spots, brush }: Record<string, unknown>): PictureInfo | null {
  const isList = (value: unknown, length: number): value is number[] =>
    Array.isArray(value) && value.length === length && value.every(Number.isFinite);
  if (!isList(crop, 4) || !isList(background, 3)) return null;
  const [x, y, width, height] = crop as [number, number, number, number];
  const [red, green, blue] = background as [number, number, number];
  return {
    crop: { x, y, width, height },
    background: [red, green, blue],
    canFollow: spots === true,
    canPaint: brush === true,
  };
}

function readFollowed({ points, target, large }: Record<string, unknown>): FollowResult {
  const known = (Array.isArray(points) ? points : []).map((point) => {
    const [frame, x, y] = Array.isArray(point) ? point : [];
    return readPoint({ frame, x, y });
  });
  return {
    points: known.filter((point) => point !== null),
    target: readColor(target) ?? [255, 255, 255],
    isTooLarge: large === true,
  };
}

/** The way the tool takes a patch. */
function describePatch(described: Patch): object {
  if (described.shape === 'spot') {
    const { points, ...spot } = described;
    return { ...spot, points: points.map(({ frame, x, y }) => [frame, x, y]) };
  }
  if (described.shape === 'brush') {
    const strokes = described.strokes.map(({ isEraser, ...stroke }) => ({
      ...stroke,
      erase: isEraser,
    }));
    return { ...described, strokes };
  }
  const { spans, ...patch } = described;
  return { ...patch, frames: spans?.map(({ first, last }) => [first, last]) ?? null };
}

function parseEvent(line: string): Record<string, unknown> {
  try {
    return Object(JSON.parse(line));
  } catch {
    return {};
  }
}

function fractionOf(frame: unknown, total: unknown): number | null {
  if (typeof frame !== 'number' || typeof total !== 'number' || !(total > 0)) return null;
  return Math.min(1, Math.max(0, frame / total));
}
