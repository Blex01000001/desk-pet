import { contextBridge, ipcRenderer } from 'electron';
import {
  CHARACTER_CHANNEL,
  CURSOR_CHANNEL,
  DRAG_CHANNEL,
  DRAG_MOVE_CHANNEL,
  HIT_CHANNEL,
  WALK_MOVE_CHANNEL,
  WALK_START_CHANNEL,
  type PetBridge,
  type Point,
} from '../shared/pet-bridge.ts';

const petBridge: PetBridge = {
  getCharacter() {
    return ipcRenderer.invoke(CHARACTER_CHANNEL);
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
};

contextBridge.exposeInMainWorld('petBridge', petBridge);
