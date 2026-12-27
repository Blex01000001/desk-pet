import { screen, type BrowserWindow } from 'electron';
import { FLIGHT_MOVE_CHANNEL, FLIGHT_START_CHANNEL } from '../shared/pet-bridge.ts';
import { heightToLeave, resizeFromFeet, topAbove, type Rect, type Size } from './geometry.ts';

export interface Flight {
  /** Where the pet stands when it does not fly. Null while it is not flying. */
  readonly ground: Rect | null;
  /** Puts the pet on the ground, if it is flying. */
  end(): void;
}

/** Moves the window up and down while the page plays an animation of flying. */
export function handleFlight(window: BrowserWindow, getSize: () => Size): Flight {
  /** `top` is the upper edge of the displays above the pet. */
  let flight: { ground: Rect; top: number } | null = null;

  // The size may have been changed on the way.
  const groundOf = ({ ground }: { ground: Rect }): Rect => resizeFromFeet(ground, getSize());
  const end = (): void => {
    if (flight === null) return;
    const ground = groundOf(flight);
    flight = null;
    window.setBounds(ground);
  };

  const { ipc } = window.webContents;
  ipc.handle(FLIGHT_START_CHANNEL, (): number => {
    // A pet that has flown up may come down again without touching the ground first.
    if (flight === null) {
      const ground = { ...window.getBounds(), ...getSize() };
      const displays = screen.getAllDisplays().map((display) => display.bounds);
      flight = { ground, top: topAbove(ground, displays) };
    }
    return heightToLeave(groundOf(flight), flight.top);
  });
  ipc.on(FLIGHT_MOVE_CHANNEL, (_event, height: unknown) => {
    if (flight === null || typeof height !== 'number' || !Number.isFinite(height)) return;
    if (height <= 0) {
      end();
      return;
    }
    const ground = groundOf(flight);
    const offset = Math.min(height, heightToLeave(ground, flight.top));
    window.setBounds({ ...ground, y: Math.round(ground.y - offset) });
  });

  return {
    get ground() {
      return flight && groundOf(flight);
    },
    end,
  };
}
