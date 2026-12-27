import path from 'node:path';
import { BrowserWindow, screen } from 'electron';
import type { FlightAction } from '../shared/character.ts';
import {
  FLIGHT_DONE_CHANNEL,
  FLIGHT_READY_CHANNEL,
  FLIGHT_SCENE_CHANNEL,
  type FlightScene,
} from '../shared/flight-bridge.ts';
import { isFlightUse, readContact } from '../shared/flight.ts';
import {
  FLIGHT_END_CHANNEL,
  FLIGHT_FINISH_CHANNEL,
  FLIGHT_START_CHANNEL,
} from '../shared/pet-bridge.ts';
import { UNCHANGED, type Alignment } from '../shared/placement.ts';
import { topAbove, type Rect } from './geometry.ts';

const PRELOAD_PATH = path.join(__dirname, '../preload/flight.cjs');
/** Lets the pet appear in its own window before the one of the flight goes. */
const OVERLAP_MS = 100;

export interface Flight {
  /** Removes the window of the flight, if there is one. */
  end(): void;
}

interface OpenFlight {
  window: BrowserWindow;
  /** Resolves when the first frame shows, or when it never will. */
  ready: Promise<void>;
  /** Resolves when the flight is over or was ended. */
  done: Promise<void>;
}

/**
 * Shows the pet of `window` flying in a window of its own, which reaches from
 * the ground to the top of the display and does not move. Moving a window takes
 * the main process, and the pet would jump whenever that is busy.
 */
export function handleFlight(
  window: BrowserWindow,
  url: string,
  getBounds: () => Rect,
  getCharacter: () => { id: string; placements: Alignment['placements'] },
): Flight {
  let open: OpenFlight | null = null;

  const end = (): void => {
    if (open === null) return;
    const { window: old } = open;
    open = null;
    setTimeout(() => {
      if (!old.isDestroyed()) old.destroy();
    }, OVERLAP_MS);
  };

  const { ipc } = window.webContents;
  ipc.handle(FLIGHT_START_CHANNEL, async (_event, use: unknown, action: unknown) => {
    const { name, contact } = Object(action) as Partial<FlightAction>;
    if (!isFlightUse(use) || typeof name !== 'string') return;
    end();
    const { id, placements } = getCharacter();
    const ground = getBounds();
    open = openFlight(url, ground, {
      characterId: id,
      use,
      flight: { name, contact: readContact(contact) },
      placement: new Map(placements).get(name) ?? UNCHANGED,
      size: { width: ground.width, height: ground.height },
    });
    await open.ready;
  });
  ipc.handle(FLIGHT_FINISH_CHANNEL, () => open?.done);
  ipc.on(FLIGHT_END_CHANNEL, end);
  window.once('closed', () => open?.window.destroy());
  return { end };
}

function openFlight(url: string, ground: Rect, scene: FlightScene): OpenFlight {
  const top = topAbove(
    ground,
    screen.getAllDisplays().map((display) => display.bounds),
  );
  const bounds = { ...ground, y: top, height: ground.y + ground.height - top };
  const window = new BrowserWindow({
    ...bounds,
    show: false,
    frame: false,
    transparent: true,
    hasShadow: false,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    focusable: false,
    skipTaskbar: true,
    webPreferences: {
      preload: PRELOAD_PATH,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });
  // At fractional display scales Windows creates the window a few pixels off.
  window.setBounds(bounds);
  window.setAlwaysOnTop(true, 'screen-saver');
  window.setIgnoreMouseEvents(true);

  const { webContents } = window;
  const done = new Promise<void>((resolve) => {
    webContents.ipc.once(FLIGHT_DONE_CHANNEL, () => resolve());
    webContents.once('render-process-gone', () => resolve());
    window.once('closed', () => resolve());
    window.loadURL(url).catch((error: unknown) => {
      if (!window.isDestroyed()) console.error('Could not show a flight:', error);
      resolve();
    });
  });
  const ready = new Promise<void>((resolve) => {
    webContents.ipc.once(FLIGHT_READY_CHANNEL, () => resolve());
    void done.then(resolve);
  });
  webContents.ipc.handle(FLIGHT_SCENE_CHANNEL, () => scene);
  window.once('ready-to-show', () => window.showInactive());
  return { window, ready, done };
}
