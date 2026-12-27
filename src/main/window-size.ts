import { screen, type Rectangle } from 'electron';

/** For windows that show a picture beside what can be set. */
export const LARGE_WINDOW = { width: 1200, height: 840 };

/** Makes a size fit on the display that shows most of `place`, or the one with the pointer. */
export function fitOnDisplay(
  { width, height }: { width: number; height: number },
  place?: Rectangle,
): { width: number; height: number } {
  const display =
    place === undefined
      ? screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
      : screen.getDisplayMatching(place);
  const { workArea } = display;
  // The frame of the window needs some room too.
  return {
    width: Math.min(width, workArea.width - 40),
    height: Math.min(height, workArea.height - 60),
  };
}
