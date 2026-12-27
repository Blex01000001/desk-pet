import { contextBridge, ipcRenderer } from 'electron';
import {
  FLIGHT_DONE_CHANNEL,
  FLIGHT_READY_CHANNEL,
  FLIGHT_SCENE_CHANNEL,
  type FlightBridge,
} from '../shared/flight-bridge.ts';

const flightBridge: FlightBridge = {
  getScene() {
    return ipcRenderer.invoke(FLIGHT_SCENE_CHANNEL);
  },
  reportReady() {
    ipcRenderer.send(FLIGHT_READY_CHANNEL);
  },
  reportDone() {
    ipcRenderer.send(FLIGHT_DONE_CHANNEL);
  },
};

contextBridge.exposeInMainWorld('flightBridge', flightBridge);
