import { contextBridge } from 'electron';
import { COVER_CHANNEL, type CoverBridge } from '../shared/resize-bridge.ts';
import { answer } from './answer.ts';

const coverBridge: CoverBridge = {
  onPicture(listener) {
    answer(COVER_CHANNEL, listener);
  },
};

contextBridge.exposeInMainWorld('coverBridge', coverBridge);
