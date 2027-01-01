import type { Point, RenamedAction } from '../shared/pet-bridge.ts';
import type { Picture } from '../shared/resize-bridge.ts';
import { placeSharply, UNCHANGED, type Placement } from '../shared/placement.ts';
import { videoUrl } from '../shared/video-url.ts';
import { drawPlaced } from './draw.ts';

// Pixels fainter than this, such as soft edges, let the mouse through.
const MIN_VISIBLE_ALPHA = 32;
const STALL_CHECK_MS = 5000;

export interface PlayOptions {
  mirrored?: boolean;
  onStart?: () => void;
}

/** Plays a character's videos on a canvas, keeping their transparency. */
export class Player {
  readonly #characterId: string;
  #placements: ReadonlyMap<string, Placement>;
  readonly #canvas: HTMLCanvasElement;
  readonly #context: CanvasRenderingContext2D;
  readonly #video = document.createElement('video');
  readonly #sources = new Map<string, string>();
  readonly #firstFrame = Promise.withResolvers<void>();
  #placement = UNCHANGED;
  #mirrored = false;
  #hasFrame = false;
  #isFrozen = false;
  #isPaused = false;
  /** Aborts when the current video has ended or failed. */
  #playing: AbortController | null = null;
  /** The time of the current video at the last check whether it still plays. */
  #checkedTime = -1;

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
    this.fit();
    // Also fires when the display scale changes.
    window.addEventListener('resize', () => this.fit());
  }

  /**
   * Places the videos differently from the next one on. A `renamed` action can
   * still be played under its old name, because a walk repeats its video.
   */
  setPlacements(
    placements: ReadonlyMap<string, Placement>,
    renamed: RenamedAction | null,
  ): void {
    if (renamed === null) {
      this.#placements = placements;
      return;
    }
    const { from, to } = renamed;
    this.#placements = new Map([[from, placements.get(to) ?? UNCHANGED], ...placements]);
    // Another action may have had the new name before.
    const source = this.#sources.get(from);
    if (source === undefined) this.#sources.delete(to);
    else this.#sources.set(to, source);
  }

  /** How far the current video has played, in seconds. */
  get time(): number {
    return this.#video.currentTime;
  }

  /** The length of the current video in seconds. Not a finite number when it is unknown. */
  get duration(): number {
    return this.#video.duration;
  }

  /** Stops at the current frame, or goes on from there. A video that starts while paused waits. */
  setPaused(paused: boolean): void {
    if (paused === this.#isPaused) return;
    this.#isPaused = paused;
    this.#checkedTime = -1;
    const video = this.#video;
    // Playing a video that has ended would start it again.
    if (this.#playing === null || this.#playing.signal.aborted || video.ended) return;
    // A video that does not go on is noticed like one that gets stuck.
    if (paused) video.pause();
    else video.play().catch(() => {});
  }

  /** Hides the canvas or shows it again, without a change to what plays. */
  setVisible(visible: boolean): void {
    this.#canvas.style.visibility = visible ? '' : 'hidden';
  }

  /** Resolves once the character is visible for the first time. */
  get firstFrame(): Promise<void> {
    return this.#firstFrame.promise;
  }

  /**
   * Plays an action once. Rejects when the video cannot be played, and when
   * `signal` aborts. `onStart` is called with the first frame. The last frame stays visible until the next video starts.
   */
  async play(
    action: string,
    signal: AbortSignal,
    { mirrored = false, onStart }: PlayOptions = {},
  ): Promise<void> {
    const source = await this.#load(action);
    signal.throwIfAborted();

    const video = this.#video;
    const placement = this.#placements.get(action) ?? UNCHANGED;
    const finished = new AbortController();
    const listening = { signal: finished.signal };
    this.#playing = finished;
    try {
      await new Promise<void>((resolve, reject) => {
        const fail = (): void => reject(new Error(`Could not play "${action}".`));
        // Watches the time instead of the frames, which stop while the screen is off.
        this.#checkedTime = -1;
        const stallCheck = setInterval(() => {
          if (this.#isPaused) return;
          if (video.currentTime === this.#checkedTime) fail();
          this.#checkedTime = video.currentTime;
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

        let hasStarted = false;
        const onFrame = (): void => {
          if (finished.signal.aborted) return;
          this.#placement = placement;
          this.#mirrored = mirrored;
          this.#hasFrame = true;
          if (!this.#isFrozen) this.#draw();
          this.#firstFrame.resolve();
          if (!hasStarted) onStart?.();
          hasStarted = true;
          video.requestVideoFrameCallback(onFrame);
        };
        video.requestVideoFrameCallback(onFrame);

        if (video.src === source) {
          video.currentTime = 0;
        } else {
          this.#hasFrame = false;
          video.src = source;
        }
        if (this.#isPaused) return;
        video.play().catch((error: unknown) => {
          // Pausing a video that is about to start is not a failure.
          const wasPaused = error instanceof DOMException && error.name === 'AbortError';
          if (!finished.signal.aborted && !wasPaused) reject(error);
        });
      });
    } finally {
      finished.abort();
    }
  }

  /**
   * Keeps showing the current frame until `goOn`, while the video plays on.
   * Returns what can be seen, or null when that is nothing.
   */
  freeze(): Picture | null {
    this.#isFrozen = true;
    const { width, height, style } = this.#canvas;
    if (style.visibility === 'hidden') return null;
    return { width, height, pixels: this.#context.getImageData(0, 0, width, height).data };
  }

  goOn(): void {
    if (!this.#isFrozen) return;
    this.#isFrozen = false;
    if (this.#hasFrame) this.#draw();
  }

  /** Takes a point of the window. */
  isVisibleAt({ x, y }: Point): boolean {
    const scale = window.devicePixelRatio;
    const { left, top } = this.#canvas.getBoundingClientRect();
    const pixel = this.#context.getImageData(
      Math.floor((x - left) * scale),
      Math.floor((y - top) * scale),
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

  /** Draws again, as large as the canvas is shown now. */
  fit(): void {
    const { width, height } = this.#canvas;
    const previous = new OffscreenCanvas(width, height);
    previous.getContext('2d')!.drawImage(this.#canvas, 0, 0);

    // Setting the size also clears the canvas.
    this.#canvas.width = Math.round(this.#canvas.clientWidth * window.devicePixelRatio);
    this.#canvas.height = Math.round(this.#canvas.clientHeight * window.devicePixelRatio);
    if (this.#hasFrame && !this.#isFrozen) {
      this.#draw();
    } else {
      // Also while the next video is loading, its predecessor stays visible.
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
