import { ipcRenderer } from 'electron';
import { ANSWER_CHANNEL } from '../shared/resize-bridge.ts';

/** Answers what the main process asks through `channel`. */
export function answer<Question>(
  channel: string,
  listener: (question: Question) => unknown,
): void {
  ipcRenderer.on(channel, async (_event, id: number, question: Question) => {
    ipcRenderer.send(ANSWER_CHANNEL, id, await listener(question));
  });
}
