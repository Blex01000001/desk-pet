import {
  ADJUSTMENT_RANGES,
  DEFAULT_ADJUSTMENT,
  readAdjustment,
  type Adjustment,
} from '../../shared/adjustment.ts';
import type { GreenScreenBridge, GreenScreenView } from '../../shared/green-screen-bridge.ts';

/** Colors that make different leftovers stand out. The first one is the usual pattern. */
const BACKDROPS = [
  ['checkered', '透明格'],
  ['#000000', '黑'],
  ['#ffffff', '白'],
  ['#808080', '灰'],
  ['#00ff00', '綠'],
  ['#ff0000', '紅'],
  ['#0000ff', '藍'],
] as const;
const ZOOMS = [0, 1, 2, 4, 8];

const find = <T extends HTMLElement>(id: string): T => document.querySelector<T>(`#${id}`)!;

/** Shows single frames without their background and lets the person adjust how it is removed. */
export class Adjuster {
  readonly #bridge: GreenScreenBridge;
  readonly #stage = find('stage-area');
  readonly #canvas = find<HTMLCanvasElement>('picture');
  readonly #zoom = find<HTMLSelectElement>('zoom');
  readonly #frame = find<HTMLInputElement>('frame');
  readonly #state = find('preview-state');
  readonly #watermarks = find<HTMLInputElement>('watermarks');
  readonly #sliders = new Map<string, HTMLInputElement>();
  /** Counts the changes, to tell whether the picture is up to date. */
  #wanted = 0;
  #isLoading = false;

  constructor(bridge: GreenScreenBridge) {
    this.#bridge = bridge;
    this.#addBackdrops();
    this.#addSliders();
    this.#frame.addEventListener('input', () => this.#update());
    this.#watermarks.addEventListener('change', () => this.#update());
    find('reset').addEventListener('click', () => {
      this.#set(DEFAULT_ADJUSTMENT);
      this.#update();
    });
    find('convert').addEventListener('click', () => bridge.start(this.#adjustment));
    this.#zoom.addEventListener('change', () => this.#layOut());
    this.#stage.addEventListener('wheel', this.#zoomWithWheel, { passive: false });
    this.#stage.addEventListener('pointerdown', (event) => {
      if (event.button === 0) this.#stage.setPointerCapture(event.pointerId);
    });
    this.#stage.addEventListener('pointermove', (event) => {
      if (!this.#stage.hasPointerCapture(event.pointerId)) return;
      this.#stage.scrollBy(-event.movementX, -event.movementY);
    });
    new ResizeObserver(() => this.#layOut()).observe(this.#stage);
  }

  show({ file, total, adjustment }: Extract<GreenScreenView, { kind: 'adjust' }>): void {
    find('adjust-file').textContent = file;
    find('adjust-file').title = file;
    this.#frame.max = String(total);
    this.#frame.value = '1';
    this.#set(adjustment);
    this.#update();
  }

  get #adjustment(): Adjustment {
    const numbers = [...this.#sliders].map(([key, slider]) => [key, slider.valueAsNumber]);
    return readAdjustment({
      ...Object.fromEntries(numbers),
      watermarks: this.#watermarks.checked,
    });
  }

  #set(adjustment: Adjustment): void {
    for (const { key } of ADJUSTMENT_RANGES) this.#sliders.get(key)!.valueAsNumber = adjustment[key];
    this.#watermarks.checked = adjustment.watermarks;
  }

  #addBackdrops(): void {
    const area = find('backdrops');
    for (const [value, name] of BACKDROPS) {
      const radio = Object.assign(document.createElement('input'), {
        type: 'radio',
        name: 'backdrop',
        value,
        title: name,
        ariaLabel: name,
        checked: value === 'checkered',
      });
      if (value !== 'checkered') radio.style.background = value;
      area.append(radio);
    }
    const custom = Object.assign(document.createElement('input'), {
      type: 'color',
      value: '#ff00ff',
      title: '自訂顏色',
      ariaLabel: '自訂顏色',
    });
    area.append(custom);
    const choose = (color: string): void => {
      this.#stage.style.background = color === 'checkered' ? '' : color;
    };
    area.addEventListener('input', ({ target }) => {
      choose((target as HTMLInputElement).value);
      if (target !== custom) return;
      for (const radio of area.querySelectorAll<HTMLInputElement>('[type="radio"]')) {
        radio.checked = false;
      }
    });
  }

  #addSliders(): void {
    for (const { key, label, detail, min, max, step } of ADJUSTMENT_RANGES) {
      const row = document.createElement('label');
      const output = document.createElement('output');
      const slider = Object.assign(document.createElement('input'), {
        type: 'range',
        id: key,
        min: String(min),
        max: String(max),
        step: String(step),
      });
      const text = document.createElement('p');
      text.textContent = detail;
      const name = document.createElement('span');
      name.textContent = label;
      row.append(name, output, slider, text);
      find('ranges').append(row);
      slider.addEventListener('input', () => this.#update());
      this.#sliders.set(key, slider);
    }
  }

  #update(): void {
    for (const { key, unit } of ADJUSTMENT_RANGES) {
      const slider = this.#sliders.get(key)!;
      slider.parentElement!.querySelector('output')!.textContent = `${slider.value} ${unit}`;
    }
    find('frame-text').textContent = `第 ${this.#frame.value} / ${this.#frame.max} 格`;
    this.#wanted += 1;
    void this.#load();
  }

  /** Asks for one picture at a time, and skips what was changed again meanwhile. */
  async #load(): Promise<void> {
    if (this.#isLoading) return;
    this.#isLoading = true;
    try {
      let shown = -1;
      while (shown !== this.#wanted) {
        shown = this.#wanted;
        this.#state.textContent = '更新預覽中…';
        const file = await this.#bridge.preview(this.#frame.valueAsNumber, this.#adjustment);
        if (file === null) {
          this.#state.textContent = '這一格無法預覽。';
          continue;
        }
        const bitmap = await createImageBitmap(new Blob([file], { type: 'image/png' }));
        this.#canvas.width = bitmap.width;
        this.#canvas.height = bitmap.height;
        this.#canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
        bitmap.close();
        this.#layOut();
        this.#state.textContent = '滾輪放大，拖曳移動。這裡看到的就是成品的樣子。';
      }
    } catch (error) {
      console.error(error);
      this.#state.textContent = '這一格無法預覽。';
    } finally {
      this.#isLoading = false;
    }
  }

  get #scale(): number {
    const { width, height } = this.#canvas;
    const { clientWidth, clientHeight } = this.#stage;
    return Number(this.#zoom.value) || Math.min(clientWidth / width, clientHeight / height);
  }

  #layOut(): void {
    const isFitted = this.#zoom.value === '0';
    this.#stage.classList.toggle('fitted', isFitted);
    const scale = this.#scale;
    this.#canvas.style.width = `${this.#canvas.width * scale}px`;
    this.#canvas.style.height = `${this.#canvas.height * scale}px`;
    // Single pixels have to be told apart.
    this.#canvas.style.imageRendering = scale >= 2 ? 'pixelated' : 'auto';
  }

  /** Zooms by one step and keeps the place under the pointer where it is. */
  readonly #zoomWithWheel = (event: WheelEvent): void => {
    event.preventDefault();
    const scale = this.#scale;
    const next =
      event.deltaY < 0
        ? ZOOMS.find((zoom) => zoom > scale)
        : (ZOOMS.findLast((zoom) => zoom !== 0 && zoom < scale && zoom > this.#fittedScale()) ?? 0);
    if (next === undefined || String(next) === this.#zoom.value) return;
    const before = this.#canvas.getBoundingClientRect();
    const x = (event.clientX - before.left) / scale;
    const y = (event.clientY - before.top) / scale;
    this.#zoom.value = String(next);
    this.#layOut();
    const after = this.#canvas.getBoundingClientRect();
    this.#stage.scrollBy(
      after.left + x * this.#scale - event.clientX,
      after.top + y * this.#scale - event.clientY,
    );
  };

  #fittedScale(): number {
    const { width, height } = this.#canvas;
    return Math.min(this.#stage.clientWidth / width, this.#stage.clientHeight / height);
  }
}
