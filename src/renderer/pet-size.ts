import { easeSize } from '../shared/ease-size.ts';
import type { DrawSize } from '../shared/resize-bridge.ts';

/**
 * Gives the canvas a size of its own inside a larger window. Changing the size
 * of the window for every step makes the pet flicker on Windows.
 */
export class PetSize {
  readonly #canvas: HTMLCanvasElement;
  readonly #onChange: () => void;
  #size: DrawSize | null = null;
  /** The size to grow or shrink to, and who waits for it. */
  #target: DrawSize | null = null;
  #arrival = Promise.withResolvers<void>();
  #isEasing = false;

  /** `onChange` is called when the canvas has another size than before. */
  constructor(canvas: HTMLCanvasElement, onChange: () => void) {
    this.#canvas = canvas;
    this.#onChange = onChange;
    window.addEventListener('resize', () => this.#place());
  }

  /** Resolves when the canvas has the size, or a later one. */
  async set(size: DrawSize | null): Promise<void> {
    this.#target = size;
    if (size === null || !size.isSmooth || this.#size === null) {
      this.#show(size);
      return;
    }
    if (!this.#isEasing) {
      this.#isEasing = true;
      this.#arrival = Promise.withResolvers<void>();
      this.#ease(performance.now());
    }
    await this.#arrival.promise;
  }

  #ease(before: number): void {
    requestAnimationFrame((now) => {
      const target = this.#target;
      if (target !== null && this.#size !== null && this.#size.width !== target.width) {
        this.#show({ ...target, ...easeSize(this.#size, target, now - before) });
        this.#ease(now);
        return;
      }
      this.#isEasing = false;
      this.#arrival.resolve();
    });
  }

  #show(size: DrawSize | null): void {
    this.#size = size;
    this.#place();
    this.#onChange();
  }

  /** The feet stand in the middle of the bottom edge. */
  #place(): void {
    const { style } = this.#canvas;
    const size = this.#size;
    style.width = size === null ? '' : `${size.width}px`;
    style.height = size === null ? '' : `${size.height}px`;
    // Rounded like the place of the window.
    style.left = size === null ? '' : `${Math.floor((window.innerWidth - size.width) / 2)}px`;
  }
}
