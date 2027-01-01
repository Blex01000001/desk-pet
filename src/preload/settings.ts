import { contextBridge, ipcRenderer } from 'electron';
import {
  ALIGN_OPEN_CHANNEL,
  ALIGN_SAVE_CHANNEL,
  ALIGN_UNSAVED_CHANNEL,
  type AlignBridge,
} from '../shared/align-bridge.ts';
import {
  MANAGE_ADD_CHANNEL,
  MANAGE_ADD_MODE_CHANNEL,
  MANAGE_DELETE_CHANNEL,
  MANAGE_DELETE_MODE_CHANNEL,
  MANAGE_EDIT_CHANNEL,
  MANAGE_ON_DESKTOP_CHANNEL,
  MANAGE_OPEN_CHANNEL,
  MANAGE_PET_MODE_CHANNEL,
  MANAGE_PREVIEW_CHANNEL,
  MANAGE_REMAKE_CHANNEL,
  MANAGE_RENAME_MODE_CHANNEL,
  MANAGE_REPLACE_CHANNEL,
  MANAGE_TRY_CHANNEL,
  MANAGE_UNSAVED_CHANNEL,
  MANAGE_WEIGHT_CHANNEL,
  type ManageBridge,
} from '../shared/manage-bridge.ts';
import {
  SETTINGS_CHARACTERS_CHANNEL,
  SETTINGS_CHOOSE_CHARACTER_CHANNEL,
  SETTINGS_CHOOSE_TOOL_CHANNEL,
  SETTINGS_FINISH_FIRST_CHANNEL,
  SETTINGS_FINISH_ON_LEAVE_CHANNEL,
  SETTINGS_KEEP_ON_GRAB_CHANNEL,
  SETTINGS_LANGUAGE_CHANNEL,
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
  getCharacters() {
    return ipcRenderer.invoke(SETTINGS_CHARACTERS_CHANNEL);
  },
  chooseCharacter(id) {
    return ipcRenderer.invoke(SETTINGS_CHOOSE_CHARACTER_CHANNEL, id);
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
  setFinishActionOnLeave(finishFirst) {
    ipcRenderer.send(SETTINGS_FINISH_ON_LEAVE_CHANNEL, finishFirst);
  },
  setKeepActionOnGrab(keep) {
    ipcRenderer.send(SETTINGS_KEEP_ON_GRAB_CHANNEL, keep);
  },
  setLanguage(language) {
    return ipcRenderer.invoke(SETTINGS_LANGUAGE_CHANNEL, language);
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

const manageBridge: ManageBridge = {
  getCharacter() {
    return ipcRenderer.invoke(MANAGE_OPEN_CHANNEL);
  },
  isOnDesktop() {
    return ipcRenderer.invoke(MANAGE_ON_DESKTOP_CHANNEL);
  },
  add() {
    ipcRenderer.send(MANAGE_ADD_CHANNEL);
  },
  replaceVideo(action) {
    ipcRenderer.send(MANAGE_REPLACE_CHANNEL, action);
  },
  remake(action) {
    ipcRenderer.send(MANAGE_REMAKE_CHANNEL, action);
  },
  edit(action, changes) {
    return ipcRenderer.invoke(MANAGE_EDIT_CHANNEL, action, changes);
  },
  setWeight(action, weight, mode) {
    return ipcRenderer.invoke(MANAGE_WEIGHT_CHANNEL, action, weight, mode);
  },
  onPetMode(listener) {
    ipcRenderer.on(MANAGE_PET_MODE_CHANNEL, (_event, mode: string | null) => listener(mode));
  },
  addMode(name, copied) {
    return ipcRenderer.invoke(MANAGE_ADD_MODE_CHANNEL, name, copied);
  },
  renameMode(mode, name) {
    return ipcRenderer.invoke(MANAGE_RENAME_MODE_CHANNEL, mode, name);
  },
  deleteMode(mode) {
    return ipcRenderer.invoke(MANAGE_DELETE_MODE_CHANNEL, mode);
  },
  previewFlight(use, flight) {
    ipcRenderer.send(MANAGE_PREVIEW_CHANNEL, use, flight);
  },
  tryAction(action, walks) {
    ipcRenderer.send(MANAGE_TRY_CHANNEL, action, walks);
  },
  setUnsaved(action) {
    ipcRenderer.send(MANAGE_UNSAVED_CHANNEL, action);
  },
  delete(action) {
    return ipcRenderer.invoke(MANAGE_DELETE_CHANNEL, action);
  },
};

contextBridge.exposeInMainWorld('manageBridge', manageBridge);
contextBridge.exposeInMainWorld('alignBridge', alignBridge);
contextBridge.exposeInMainWorld('settingsBridge', settingsBridge);
