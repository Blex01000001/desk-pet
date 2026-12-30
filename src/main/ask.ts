import type { BrowserWindow, IpcMainEvent } from 'electron';
import { ANSWER_CHANNEL } from '../shared/resize-bridge.ts';

/** For a question whose answer nobody waits for. */
const NO_ID = 0;
const MAX_WAIT_MS = 1000;
let lastId = NO_ID;

/** Asks a page and returns its answer, or undefined when none comes in time. */
export async function ask(
  window: BrowserWindow,
  channel: string,
  question: unknown,
): Promise<unknown> {
  if (window.isDestroyed()) return undefined;
  const { webContents } = window;
  const id = ++lastId;
  return new Promise((resolve) => {
    const finish = (answer?: unknown): void => {
      clearTimeout(timer);
      if (!window.isDestroyed()) webContents.ipc.off(ANSWER_CHANNEL, listen);
      resolve(answer);
    };
    const listen = (_event: IpcMainEvent, answered: unknown, answer: unknown): void => {
      if (answered === id) finish(answer);
    };
    const timer = setTimeout(finish, MAX_WAIT_MS);
    webContents.ipc.on(ANSWER_CHANNEL, listen);
    webContents.send(channel, id, question);
  });
}

/** Like `ask`, for when the answer does not matter. */
export function tell(window: BrowserWindow, channel: string, question: unknown): void {
  if (!window.isDestroyed()) window.webContents.send(channel, NO_ID, question);
}
