import { contextBridge, ipcRenderer } from 'electron';
import {
  ALIGN_OPEN_CHANNEL,
  ALIGN_SAVE_CHANNEL,
  ALIGN_UNSAVED_CHANNEL,
  type AlignBridge,
} from '../shared/align-bridge.ts';

const alignBridge: AlignBridge = {
  getSubject() {
    return ipcRenderer.invoke(ALIGN_OPEN_CHANNEL);
  },
  save(alignment) {
    return ipcRenderer.invoke(ALIGN_SAVE_CHANNEL, alignment);
  },
  setUnsaved(unsaved) {
    ipcRenderer.send(ALIGN_UNSAVED_CHANNEL, unsaved);
  },
};

contextBridge.exposeInMainWorld('alignBridge', alignBridge);
