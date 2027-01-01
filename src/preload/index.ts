import { contextBridge, ipcRenderer } from 'electron';
import type { CharacterActions, FlightAction, FlightUse } from '../shared/character.ts';
import {
  ACTIONS_CHANNEL,
  APPEARANCE_CHANNEL,
  CURSOR_CHANNEL,
  DRAG_CHANNEL,
  DRAG_MOVE_CHANNEL,
  FLIGHT_END_CHANNEL,
  FLIGHT_FINISH_CHANNEL,
  FLIGHT_START_CHANNEL,
  HIT_CHANNEL,
  KEEP_ON_GRAB_CHANNEL,
  LEAVE_CHANNEL,
  LEFT_CHANNEL,
  MENU_CHANNEL,
  PLAY_CHANNEL,
  PREVIEW_CHANNEL,
  TRY_CHANNEL,
  WALK_MOVE_CHANNEL,
  WALK_START_CHANNEL,
  type PetBridge,
  type Point,
} from '../shared/pet-bridge.ts';
import {
  DRAW_SIZE_CHANNEL,
  FREEZE_CHANNEL,
  GO_ON_CHANNEL,
  HIDE_CHANNEL,
} from '../shared/resize-bridge.ts';
import { answer } from './answer.ts';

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
  startFlight(use, flight) {
    return ipcRenderer.invoke(FLIGHT_START_CHANNEL, use, flight);
  },
  finishFlight() {
    return ipcRenderer.invoke(FLIGHT_FINISH_CHANNEL);
  },
  endFlight() {
    ipcRenderer.send(FLIGHT_END_CHANNEL);
  },
  openMenu() {
    return ipcRenderer.invoke(MENU_CHANNEL);
  },
  onPlay(listener) {
    ipcRenderer.on(PLAY_CHANNEL, (_event, action: string, finishFirst: boolean) =>
      listener(action, finishFirst),
    );
  },
  onPreview(listener) {
    ipcRenderer.on(PREVIEW_CHANNEL, (_event, use: FlightUse, flight: FlightAction) =>
      listener(use, flight),
    );
  },
  onTry(listener) {
    ipcRenderer.on(TRY_CHANNEL, (_event, action: string, walks: boolean) =>
      listener(action, walks),
    );
  },
  onLeave(listener) {
    ipcRenderer.on(LEAVE_CHANNEL, (_event, finishFirst: boolean) => listener(finishFirst));
  },
  reportLeft() {
    ipcRenderer.send(LEFT_CHANNEL);
  },
  onKeepActionOnGrab(listener) {
    ipcRenderer.on(KEEP_ON_GRAB_CHANNEL, (_event, keep: boolean) => listener(keep));
  },
  onActions(listener) {
    ipcRenderer.on(ACTIONS_CHANNEL, (_event, actions: CharacterActions) => listener(actions));
  },
  onResize({ drawSize, freeze, goOn, hide }) {
    answer(DRAW_SIZE_CHANNEL, drawSize);
    answer(FREEZE_CHANNEL, freeze);
    answer(GO_ON_CHANNEL, goOn);
    answer(HIDE_CHANNEL, hide);
  },
};

contextBridge.exposeInMainWorld('petBridge', petBridge);
