/** One to paint, and the others for the way to the screen. */
const FRAMES_TO_PAINT = 3;

/** Resolves when what was drawn before has reached the screen. */
export async function afterPainting(): Promise<void> {
  for (let frame = 0; frame < FRAMES_TO_PAINT; frame++) {
    await new Promise((resolve) => requestAnimationFrame(resolve));
  }
}
