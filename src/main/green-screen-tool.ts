import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { ImportError } from './import-error.ts';
import type { PictureSequence } from './pictures.ts';

// The tool is a program of its own, which the person downloads separately. Its
// video encoder has a license that does not fit into this app.

/** The version of the tool's interface that this app speaks. */
const INTERFACE = 1;
/** The folder inside the tool's zip. Windows extracts it into another folder of that name. */
const INNER_FOLDER = 'green-screen-tool';
const MAX_LOG_LENGTH = 10_000;

export interface GreenScreenTool {
  folder: string;
  /** The program and its first arguments. */
  command: readonly [string, ...string[]];
  /** Whether it takes a list of pictures in place of a video. Older versions do not. */
  takesPictures: boolean;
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
      throw new ImportError('這是舊版的去背工具，桌寵還不能使用它。請換成新版。');
    }
  }
  throw new ImportError('這個資料夾裡找不到去背工具。請選工具解壓縮後的資料夾。');
}

function readInterface(folder: string, text: string): GreenScreenTool {
  let stored: { interface?: unknown; command?: unknown; pictures?: unknown } | null = null;
  try {
    stored = JSON.parse(text);
  } catch {
    // Refused below, like any other content that makes no sense.
  }
  const command = stored?.command;
  if (stored?.interface !== INTERFACE) {
    throw new ImportError('去背工具和這個版本的桌寵不相容，請把兩個都更新到最新版。');
  }
  if (!Array.isArray(command) || !command.every((part) => typeof part === 'string')) {
    throw new ImportError('去背工具的檔案不完整，請重新解壓縮一次。');
  }
  const [program, ...first] = command as string[];
  if (program === undefined) {
    throw new ImportError('去背工具的檔案不完整，請重新解壓縮一次。');
  }
  return {
    folder,
    command: [path.resolve(folder, program), ...first],
    takesPictures: stored.pictures === true,
  };
}

/** Throws an ImportError when the tool is too old for pictures. */
export function requirePictures(tool: GreenScreenTool): void {
  if (tool.takesPictures) return;
  throw new ImportError(
    `這個版本的去背工具還不能處理 PNG 圖片。請下載新版，解壓縮後蓋過原本的資料夾，再試一次。\n\n目前的資料夾：${tool.folder}`,
  );
}

/** Writes the list that the tool takes in place of a video. Its name has to end in .json. */
export async function writePictureList(
  file: string,
  { files, rate }: PictureSequence,
): Promise<void> {
  await writeFile(file, JSON.stringify({ rate, pictures: files }));
}

/**
 * Removes the green background of `video`, which can also be a list made by
 * `writePictureList`, and writes the result to `output`.
 * Throws an ImportError when the tool refuses the video or fails.
 */
export async function runTool(
  tool: GreenScreenTool,
  { video, output, standard }: { video: string; output: string; standard: Standard },
  signal: AbortSignal,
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
  const child = spawn(program, [...first, '--events', ...who, `--output=${output}`, video], {
    cwd: tool.folder,
    // Otherwise a black window opens.
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const kill = (): void => void child.kill();
  signal.addEventListener('abort', kill);
  let log = '';
  child.stderr.setEncoding('utf8').on('data', (text: string) => {
    log = (log + text).slice(-MAX_LOG_LENGTH);
  });
  const closed = once(child, 'close');

  let result: ToolResult | null = null;
  let problem: string | null = null;
  const warnings: string[] = [];
  createInterface({ input: child.stdout }).on('line', (line) => {
    const event = parseEvent(line);
    if (event.event === 'progress') {
      onProgress({
        stage: event.stage === 'measure' ? 'measure' : 'convert',
        fraction: fractionOf(event.frame, event.total),
      });
    }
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
    throw new ImportError('無法啟動去背工具。請到「設定」的「去背工具」重新選擇資料夾。', {
      cause: error,
    });
  } finally {
    signal.removeEventListener('abort', kill);
  }
  if (signal.aborted) return { kind: 'cancelled' };
  if (problem !== null) throw new ImportError(problem);
  if (result === null) {
    console.error('The green-screen tool failed:', log);
    throw new ImportError(
      '去背工具中途停止了。請再試一次，還是不行的話，把工具重新解壓縮一份再試。',
    );
  }
  return result;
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
