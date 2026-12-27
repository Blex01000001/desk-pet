import { contextBridge, ipcRenderer } from 'electron';
import {
  GREEN_SCREEN_BACK_CHANNEL,
  GREEN_SCREEN_FOLLOW_CHANNEL,
  GREEN_SCREEN_OPEN_CHANNEL,
  GREEN_SCREEN_PREVIEW_CHANNEL,
  GREEN_SCREEN_START_CHANNEL,
  GREEN_SCREEN_SUBMIT_CHANNEL,
  GREEN_SCREEN_VIDEO_CHANNEL,
  GREEN_SCREEN_VIEW_CHANNEL,
  type GreenScreenBridge,
  type GreenScreenView,
} from '../shared/green-screen-bridge.ts';

const greenScreenBridge: GreenScreenBridge = {
  getView() {
    return ipcRenderer.invoke(GREEN_SCREEN_OPEN_CHANNEL);
  },
  onView(listener) {
    ipcRenderer.on(GREEN_SCREEN_VIEW_CHANNEL, (_event, view: GreenScreenView) => listener(view));
  },
  chooseVideo() {
    return ipcRenderer.invoke(GREEN_SCREEN_VIDEO_CHANNEL);
  },
  submit(answer) {
    ipcRenderer.send(GREEN_SCREEN_SUBMIT_CHANNEL, answer);
  },
  preview(request) {
    return ipcRenderer.invoke(GREEN_SCREEN_PREVIEW_CHANNEL, request);
  },
  follow(request) {
    return ipcRenderer.invoke(GREEN_SCREEN_FOLLOW_CHANNEL, request);
  },
  start(keying) {
    ipcRenderer.send(GREEN_SCREEN_START_CHANNEL, keying);
  },
  back(keying) {
    ipcRenderer.send(GREEN_SCREEN_BACK_CHANNEL, keying);
  },
};

contextBridge.exposeInMainWorld('greenScreenBridge', greenScreenBridge);
