import type { FlightBridge } from '../../shared/flight-bridge.ts';
import { shareAway, WAYS } from '../../shared/flight.ts';
import { Player } from '../player.ts';

declare global {
  interface Window {
    flightBridge: FlightBridge;
  }
}

/** One to paint, and the others for the way to the screen. */
const FRAMES_TO_PAINT = 3;

const bridge = window.flightBridge;
const canvas = document.querySelector<HTMLCanvasElement>('#flight')!;
const { characterId, use, flight, placement, size } = await bridge.getScene();
canvas.style.width = `${size.width}px`;
canvas.style.height = `${size.height}px`;
const way = WAYS[flight.direction];
canvas.style[way.x < 0 ? 'right' : 'left'] = '0';
canvas.style[way.y < 0 ? 'bottom' : 'top'] = '0';
const player = new Player(canvas, characterId, new Map([[flight.name, placement]]));

/** 0 is at the place of the pet, and 1 is out of sight. */
function moveAway(share: number): void {
  const x = way.x * share * window.innerWidth;
  const y = way.y * share * window.innerHeight;
  canvas.style.transform = `translate(${x}px, ${y}px)`;
}

/** Resolves when what was drawn before has reached the screen. */
async function afterPainting(): Promise<void> {
  for (let frame = 0; frame < FRAMES_TO_PAINT; frame++) {
    await new Promise((resolve) => requestAnimationFrame(resolve));
  }
}

let hasEnded = false;
// Follows the time of the video, so that the feet meet the ground even when it stalls.
function step(): void {
  if (hasEnded) return;
  moveAway(shareAway(use, flight, player.time, player.duration));
  requestAnimationFrame(step);
}

moveAway(use === 'start' ? 1 : 0);
try {
  await player.play(flight.name, new AbortController().signal, {
    onStart: () => {
      step();
      void afterPainting().then(() => bridge.reportReady());
    },
  });
} catch (error) {
  console.error(error);
}
hasEnded = true;
moveAway(use === 'start' ? 0 : 1);
bridge.reportDone();
