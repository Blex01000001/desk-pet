import { contextBridge, ipcRenderer } from 'electron';
import {
  SETTINGS_ALIGN_CHANNEL,
  SETTINGS_FINISH_FIRST_CHANNEL,
  SETTINGS_OPEN_CHANNEL,
  SETTINGS_SIZE_CHANNEL,
  type SettingsBridge,
} from '../shared/settings-bridge.ts';

const settingsBridge: SettingsBridge = {
  getState() {
    return ipcRenderer.invoke(SETTINGS_OPEN_CHANNEL);
  },
  setSize(size, isFinal) {
    ipcRenderer.send(SETTINGS_SIZE_CHANNEL, size, isFinal);
  },
  setFinishActionFirst(finishFirst) {
    ipcRenderer.send(SETTINGS_FINISH_FIRST_CHANNEL, finishFirst);
  },
  alignActions() {
    ipcRenderer.send(SETTINGS_ALIGN_CHANNEL);
  },
};

contextBridge.exposeInMainWorld('settingsBridge', settingsBridge);
