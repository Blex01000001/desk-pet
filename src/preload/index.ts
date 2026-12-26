import { contextBridge, ipcRenderer } from 'electron';
import {
  CURSOR_CHANNEL,
  DRAG_CHANNEL,
  HIT_CHANNEL,
  type PetBridge,
  type Point,
} from '../shared/pet-bridge.ts';

const petBridge: PetBridge = {
  onCursor(listener) {
    ipcRenderer.on(CURSOR_CHANNEL, (_event, point: Point) => listener(point));
  },
  reportHit(hit) {
    ipcRenderer.send(HIT_CHANNEL, hit);
  },
  setDragging(dragging) {
    ipcRenderer.send(DRAG_CHANNEL, dragging);
  },
};

contextBridge.exposeInMainWorld('petBridge', petBridge);
