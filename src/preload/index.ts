import { contextBridge, ipcRenderer } from 'electron';
import {
  APPEARANCE_CHANNEL,
  CURSOR_CHANNEL,
  DRAG_CHANNEL,
  DRAG_MOVE_CHANNEL,
  HIT_CHANNEL,
  KEEP_ON_GRAB_CHANNEL,
  MENU_CHANNEL,
  PLAY_CHANNEL,
  WALK_MOVE_CHANNEL,
  WALK_START_CHANNEL,
  type PetBridge,
  type Point,
} from '../shared/pet-bridge.ts';

const petBridge: PetBridge = {
  getAppearance() {
    return ipcRenderer.invoke(APPEARANCE_CHANNEL);
  },
  onCursor(listener) {
    ipcRenderer.on(CURSOR_CHANNEL, (_event, point: Point) => listener(point));
  },
  reportHit(hit) {
    ipcRenderer.send(HIT_CHANNEL, hit);
  },
  setDragging(dragging) {
    ipcRenderer.send(DRAG_CHANNEL, dragging);
  },
  followCursor() {
    ipcRenderer.send(DRAG_MOVE_CHANNEL);
  },
  startWalk() {
    return ipcRenderer.invoke(WALK_START_CHANNEL);
  },
  moveWalk(offset) {
    ipcRenderer.send(WALK_MOVE_CHANNEL, offset);
  },
  openMenu() {
    return ipcRenderer.invoke(MENU_CHANNEL);
  },
  onPlay(listener) {
    ipcRenderer.on(PLAY_CHANNEL, (_event, action: string, finishFirst: boolean) =>
      listener(action, finishFirst),
    );
  },
  onKeepActionOnGrab(listener) {
    ipcRenderer.on(KEEP_ON_GRAB_CHANNEL, (_event, keep: boolean) => listener(keep));
  },
};

contextBridge.exposeInMainWorld('petBridge', petBridge);
