import { newPictureUrl, type PictureRange } from '../../shared/add-action-bridge.ts';

/** Memory for all pictures of a preview together, in pixels of 4 bytes. */
const MAX_PIXELS = 60_000_000;
const MAX_SIDE = 640;
const LOADERS = 4;
const DEFAULT_RATE = 24;
const MAX_RATE = 60;

const find = <T extends HTMLElement>(id: string): T => document.querySelector<T>(`#${id}`)!;

/** Shows pictures as a video and lets the person choose where it starts and ends. */
export class PicturePreview {
  readonly #canvas = find<HTMLCanvasElement>('pictures');
  readonly #playButton = find<HTMLButtonElement>('play');
  readonly #position = find<HTMLInputElement>('position');
  readonly #first = find<HTMLInputElement>('first');
  readonly #last = find<HTMLInputElement>('last');
  readonly #rate = find<HTMLInputElement>('rate');
  readonly #names: readonly string[];
  /** Undefined until loaded, null when a file cannot be read. */
  readonly #bitmaps: (ImageBitmap | null | undefined)[];
  readonly #onChange: () => void;
  /** Counts from 1. */
  #current = 1;
  #isPlaying = true;
  /** When the current picture was due. */
  #shownAt = 0;

  /** Starts with `range`, or with all pictures. `onChange` is called after each change of it. */
  constructor(names: readonly string[], range: PictureRange | null, onChange: () => void) {
    this.#names = names;
    this.#bitmaps = names.map(() => undefined);
    this.#onChange = onChange;
    const count = String(names.length);
    for (const input of [this.#position, this.#first, this.#last]) input.max = count;
    this.#first.value = String(range?.first ?? 1);
    this.#last.value = String(range?.last ?? count);
    this.#rate.value = String(range?.rate ?? DEFAULT_RATE);
    this.#rate.max = String(MAX_RATE);

    this.#playButton.addEventListener('click', () => this.#play(!this.#isPlaying));
    this.#position.addEventListener('input', () => this.#hold(this.#position.valueAsNumber));
    // Shows the picture that is being chosen.
    for (const input of [this.#first, this.#last]) {
      input.addEventListener('input', () => {
        if (input.validity.valid && input.value !== '') this.#hold(input.valueAsNumber);
        this.#update();
      });
    }
    this.#rate.addEventListener('input', () => this.#update());
    this.#update();
    this.#play(true);
    void this.#load();
    requestAnimationFrame(this.#tick);
  }

  /** Null while the numbers make no sense. */
  get range(): PictureRange | null {
    const inputs = [this.#first, this.#last, this.#rate];
    if (!inputs.every((input) => input.validity.valid && input.value !== '')) return null;
    const [first, last, rate] = inputs.map((input) => input.valueAsNumber) as [
      number,
      number,
      number,
    ];
    return first < last ? { first, last, rate } : null;
  }

  set isDisabled(value: boolean) {
    find<HTMLFieldSetElement>('range').disabled = value;
  }

  #update(): void {
    const { range } = this;
    const total = this.#names.length;
    const hint = find('range-hint');
    hint.classList.toggle('problem', range === null);
    if (range === null) {
      hint.textContent = `張數要在 1 到 ${total} 之間，開頭要在結尾之前；每秒 1 到 ${MAX_RATE} 張。`;
    } else {
      const count = range.last - range.first + 1;
      const seconds = (count / range.rate).toFixed(1);
      hint.textContent = `全部 ${total} 張，會用 ${count} 張，長 ${seconds} 秒。`;
    }
    this.#onChange();
  }

  #play(isPlaying: boolean): void {
    this.#isPlaying = isPlaying;
    this.#shownAt = performance.now();
    this.#playButton.textContent = isPlaying ? '暫停' : '播放';
  }

  #hold(number: number): void {
    this.#play(false);
    this.#show(number);
  }

  #show(number: number): void {
    this.#current = number;
    this.#position.value = String(number);
    const name = this.#names[number - 1]!;
    find('position-text').textContent = `第 ${number} 張`;
    find('picture-name').textContent = name;
    const bitmap = this.#bitmaps[number - 1];
    if (!bitmap) return;
    const context = this.#canvas.getContext('2d')!;
    context.clearRect(0, 0, this.#canvas.width, this.#canvas.height);
    context.drawImage(bitmap, 0, 0, this.#canvas.width, this.#canvas.height);
  }

  readonly #tick = (now: number): void => {
    requestAnimationFrame(this.#tick);
    const { range } = this;
    if (!this.#isPlaying || range === null) return;
    const { first, last, rate } = range;
    const step = 1000 / rate;
    if (now - this.#shownAt < step) return;
    const isInside = this.#current >= first && this.#current < last;
    const next = isInside ? this.#current + 1 : first;
    // Waits for pictures that are still loading.
    if (this.#bitmaps[next - 1] === undefined) return;
    // Keeps the pace, but does not catch up after a long wait.
    this.#shownAt = Math.max(this.#shownAt + step, now - step);
    this.#show(next);
  };

  async #load(): Promise<void> {
    const total = this.#names.length;
    const side = Math.min(MAX_SIDE, Math.floor(Math.sqrt(MAX_PIXELS / total)));
    const details = find('details');
    const unreadable: string[] = [];
    let next = 1;
    const loadRest = async (): Promise<void> => {
      while (next <= total) {
        const number = next++;
        this.#bitmaps[number - 1] = await this.#read(number, side).catch((error: unknown) => {
          console.error(error);
          unreadable.push(this.#names[number - 1]!);
          return null;
        });
        if (number === this.#current) this.#show(number);
      }
    };
    await Promise.all(Array.from({ length: LOADERS }, loadRest));
    if (unreadable.length > 0) {
      details.textContent = `有 ${unreadable.length} 張圖片讀不到，例如「${unreadable[0]}」。`;
    }
  }

  /** Reads a picture and makes it small enough to keep. */
  async #read(number: number, side: number): Promise<ImageBitmap> {
    const response = await fetch(newPictureUrl(number));
    if (!response.ok) throw new Error(`Picture ${number} cannot be read.`);
    const full = await createImageBitmap(await response.blob());
    const { width, height } = full;
    const scale = Math.min(1, side / Math.max(width, height));
    if (number === 1) {
      this.#canvas.width = Math.round(width * scale);
      this.#canvas.height = Math.round(height * scale);
      this.#canvas.style.setProperty('--ratio', String(width / height));
      find('details').textContent = `${width} × ${height}。加入前會先去背`;
    }
    const small = await createImageBitmap(full, {
      resizeWidth: Math.max(1, Math.round(width * scale)),
      resizeHeight: Math.max(1, Math.round(height * scale)),
      resizeQuality: 'medium',
    });
    full.close();
    return small;
  }
}
