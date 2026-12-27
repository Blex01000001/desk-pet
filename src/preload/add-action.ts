import { contextBridge, ipcRenderer } from 'electron';
import {
  ADD_ACTION_FOLDERS_CHANNEL,
  ADD_ACTION_OPEN_CHANNEL,
  ADD_ACTION_SUBMIT_CHANNEL,
  type AddActionBridge,
} from '../shared/add-action-bridge.ts';
// The next step is shown in the same window.
import './green-screen.ts';

const addActionBridge: AddActionBridge = {
  getState() {
    return ipcRenderer.invoke(ADD_ACTION_OPEN_CHANNEL);
  },
  submit(form) {
    return ipcRenderer.invoke(ADD_ACTION_SUBMIT_CHANNEL, form);
  },
  addFolders() {
    return ipcRenderer.invoke(ADD_ACTION_FOLDERS_CHANNEL);
  },
};

contextBridge.exposeInMainWorld('addActionBridge', addActionBridge);
