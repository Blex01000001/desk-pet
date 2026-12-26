import type { Point } from '../shared/pet-bridge.ts';
import { placeSharply, UNCHANGED, type Placement } from '../shared/placement.ts';
import { videoUrl } from '../shared/video-url.ts';
import { drawPlaced } from './draw.ts';

// Pixels fainter than this, such as soft edges, let the mouse through.
const MIN_VISIBLE_ALPHA = 32;
const STALL_CHECK_MS = 5000;

/** Plays a character's videos on a canvas, keeping their transparency. */
export class Player {
  readonly #characterId: string;
  readonly #placements: ReadonlyMap<string, Placement>;
  readonly #canvas: HTMLCanvasElement;
  readonly #context: CanvasRenderingContext2D;
  readonly #video = document.createElement('video');
  readonly #sources = new Map<string, string>();
  readonly #firstFrame = Promise.withResolvers<void>();
  #placement = UNCHANGED;
  #mirrored = false;
  #hasFrame = false;

  constructor(
    canvas: HTMLCanvasElement,
    characterId: string,
    placements: ReadonlyMap<string, Placement>,
  ) {
    this.#characterId = characterId;
    this.#placements = placements;
    this.#canvas = canvas;
    this.#context = canvas.getContext('2d', { willReadFrequently: true })!;
    this.#video.muted = true;
    this.#resize();
    // Also fires when the display scale changes.
    window.addEventListener('resize', () => this.#resize());
  }

  /** Resolves once the character is visible for the first time. */
  get firstFrame(): Promise<void> {
    return this.#firstFrame.promise;
  }

  /**
   * Plays an action once. Rejects when the video cannot be played, and when
   * `signal` aborts. The last frame stays visible until the next video starts.
   */
  async play(
    action: string,
    signal: AbortSignal,
    { mirrored = false }: { mirrored?: boolean } = {},
  ): Promise<void> {
    const source = await this.#load(action);
    signal.throwIfAborted();

    const video = this.#video;
    const finished = new AbortController();
    const listening = { signal: finished.signal };
    try {
      await new Promise<void>((resolve, reject) => {
        const fail = (): void => reject(new Error(`Could not play "${action}".`));
        // Watches the time instead of the frames, which stop while the screen is off.
        let checkedTime = -1;
        const stallCheck = setInterval(() => {
          if (video.currentTime === checkedTime) fail();
          checkedTime = video.currentTime;
        }, STALL_CHECK_MS);
        finished.signal.addEventListener('abort', () => clearInterval(stallCheck));
        const stop = (): void => {
          // Pauses right away, before the next action starts on the same element.
          video.pause();
          reject(signal.reason);
        };
        signal.addEventListener('abort', stop, listening);
        video.addEventListener('ended', () => resolve(), listening);
        video.addEventListener('error', fail, listening);

        const onFrame = (): void => {
          if (finished.signal.aborted) return;
          this.#placement = this.#placements.get(action) ?? UNCHANGED;
          this.#mirrored = mirrored;
          this.#hasFrame = true;
          this.#draw();
          this.#firstFrame.resolve();
          video.requestVideoFrameCallback(onFrame);
        };
        video.requestVideoFrameCallback(onFrame);

        if (video.src === source) {
          video.currentTime = 0;
        } else {
          this.#hasFrame = false;
          video.src = source;
        }
        video.play().catch((error: unknown) => {
          if (!finished.signal.aborted) reject(error);
        });
      });
    } finally {
      finished.abort();
    }
  }

  isVisibleAt({ x, y }: Point): boolean {
    const scale = window.devicePixelRatio;
    const pixel = this.#context.getImageData(
      Math.floor(x * scale),
      Math.floor(y * scale),
      1,
      1,
    );
    return pixel.data[3]! >= MIN_VISIBLE_ALPHA;
  }

  // The whole file is read first, so no file stays open while it plays.
  async #load(action: string): Promise<string> {
    const loaded = this.#sources.get(action);
    if (loaded !== undefined) return loaded;
    const response = await fetch(videoUrl(this.#characterId, action));
    if (!response.ok) throw new Error(`Could not load "${action}".`);
    const source = URL.createObjectURL(await response.blob());
    this.#sources.set(action, source);
    return source;
  }

  #resize(): void {
    const { width, height } = this.#canvas;
    const previous = new OffscreenCanvas(width, height);
    previous.getContext('2d')!.drawImage(this.#canvas, 0, 0);

    // Setting the size also clears the canvas.
    this.#canvas.width = Math.round(window.innerWidth * window.devicePixelRatio);
    this.#canvas.height = Math.round(window.innerHeight * window.devicePixelRatio);
    if (this.#hasFrame) {
      this.#draw();
    } else {
      // The next video is still loading, so its predecessor stays visible.
      this.#context.setTransform(1, 0, 0, 1, 0, 0);
      this.#context.drawImage(previous, 0, 0, this.#canvas.width, this.#canvas.height);
    }
  }

  #draw(): void {
    const { width, height } = this.#canvas;
    const { videoWidth, videoHeight } = this.#video;
    this.#context.setTransform(1, 0, 0, 1, 0, 0);
    this.#context.clearRect(0, 0, width, height);
    if (this.#mirrored) this.#context.setTransform(-1, 0, 0, 1, width, 0);
    drawPlaced(
      this.#context,
      this.#video,
      { width: videoWidth, height: videoHeight },
      this.#placement,
      placeSharply,
    );
  }
}
