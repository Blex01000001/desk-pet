import { contextBridge, ipcRenderer } from 'electron';
import {
  ALIGN_OPEN_CHANNEL,
  ALIGN_SAVE_CHANNEL,
  ALIGN_UNSAVED_CHANNEL,
  type AlignBridge,
} from '../shared/align-bridge.ts';
import {
  SETTINGS_CHOOSE_TOOL_CHANNEL,
  SETTINGS_FINISH_FIRST_CHANNEL,
  SETTINGS_KEEP_ON_GRAB_CHANNEL,
  SETTINGS_OPEN_CHANNEL,
  SETTINGS_SIZE_CHANGED_CHANNEL,
  SETTINGS_SIZE_CHANNEL,
  type SettingsBridge,
  type ShownSize,
} from '../shared/settings-bridge.ts';

const settingsBridge: SettingsBridge = {
  getState() {
    return ipcRenderer.invoke(SETTINGS_OPEN_CHANNEL);
  },
  setSize(size, isFinal) {
    ipcRenderer.send(SETTINGS_SIZE_CHANNEL, size, isFinal);
  },
  onSizeChanged(listener) {
    ipcRenderer.on(SETTINGS_SIZE_CHANGED_CHANNEL, (_event, shown: ShownSize) => listener(shown));
  },
  setFinishActionFirst(finishFirst) {
    ipcRenderer.send(SETTINGS_FINISH_FIRST_CHANNEL, finishFirst);
  },
  setKeepActionOnGrab(keep) {
    ipcRenderer.send(SETTINGS_KEEP_ON_GRAB_CHANNEL, keep);
  },
  chooseTool() {
    return ipcRenderer.invoke(SETTINGS_CHOOSE_TOOL_CHANNEL);
  },
};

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
contextBridge.exposeInMainWorld('settingsBridge', settingsBridge);
