import { UNCHANGED } from '../../shared/placement.ts';
import { videoUrl } from '../../shared/video-url.ts';
import { drawPlaced } from '../draw.ts';
import { findOutline, type Outline } from './outline.ts';

// The shape of the pet window. This is also the usual size of the videos.
export const STAGE = { width: 640, height: 360 };
const LOAD_TIMEOUT_MS = 10_000;

/** The first frame of an action, as the pet window shows it without a placement. */
export interface FirstFrame {
  picture: OffscreenCanvas;
  /** Null when nothing is visible yet in this frame. */
  outline: Outline | null;
}

export async function loadFirstFrame(characterId: string, action: string): Promise<FirstFrame> {
  const response = await fetch(videoUrl(characterId, action));
  if (!response.ok) throw new Error(`Could not load "${action}".`);
  const source = URL.createObjectURL(await response.blob());
  const video = document.createElement('video');
  try {
    video.muted = true;
    video.preload = 'auto';
    const loaded = nextEvent(video, 'loadeddata');
    video.src = source;
    await loaded;
    // Without this, a video that never played can still draw as an empty picture.
    const shown = nextEvent(video, 'seeked');
    video.currentTime = 0;
    await shown;

    const picture = new OffscreenCanvas(STAGE.width, STAGE.height);
    const context = picture.getContext('2d', { willReadFrequently: true })!;
    const size = { width: video.videoWidth, height: video.videoHeight };
    drawPlaced(context, video, size, UNCHANGED);
    const { data } = context.getImageData(0, 0, STAGE.width, STAGE.height);
    return { picture, outline: findOutline(data, STAGE.width, STAGE.height) };
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(source);
  }
}

/** Rejects when the video fails, or takes so long that it must be damaged. */
function nextEvent(video: HTMLVideoElement, name: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const signal = AbortSignal.timeout(LOAD_TIMEOUT_MS);
    video.addEventListener(name, () => resolve(), { once: true });
    video.addEventListener('error', () => reject(new Error('The video is damaged.')), {
      once: true,
    });
    signal.addEventListener('abort', () => reject(new Error('The video did not load.')));
  });
}
