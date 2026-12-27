import type { FlightBridge } from '../../shared/flight-bridge.ts';
import { heightShare } from '../../shared/flight.ts';
import { Player } from '../player.ts';

declare global {
  interface Window {
    flightBridge: FlightBridge;
  }
}

const bridge = window.flightBridge;
const canvas = document.querySelector<HTMLCanvasElement>('#flight')!;
const { characterId, use, flight, placement, size } = await bridge.getScene();
canvas.style.width = `${size.width}px`;
canvas.style.height = `${size.height}px`;
const player = new Player(canvas, characterId, new Map([[flight.name, placement]]));

/** 0 is on the ground, and 1 is out of sight above the display. */
function rise(share: number): void {
  canvas.style.transform = `translateY(${-share * window.innerHeight}px)`;
}

let hasEnded = false;
// Follows the time of the video, so that the feet meet the ground even when it stalls.
function step(): void {
  if (hasEnded) return;
  rise(heightShare(use, flight, player.time, player.duration));
  requestAnimationFrame(step);
}

rise(use === 'start' ? 1 : 0);
try {
  await player.play(flight.name, new AbortController().signal, {
    onStart: () => {
      bridge.reportReady();
      step();
    },
  });
} catch (error) {
  console.error(error);
}
hasEnded = true;
rise(use === 'start' ? 0 : 1);
bridge.reportDone();
