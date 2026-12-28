import {
  ADJUSTMENT_RANGES,
  DEFAULT_ADJUSTMENT,
  readAdjustment,
  toFrames,
  type Adjustment,
  type Keying,
} from '../../shared/adjustment.ts';
import type { FramePart, GreenScreenBridge, GreenScreenView } from '../../shared/green-screen-bridge.ts';
import { texts } from '../texts.ts';
import { Patcher } from './patcher.ts';

/** Colors that make different leftovers stand out. The first one is the usual pattern. */
const BACKDROPS = [
  ['checkered', texts.adjust.backdrops.checkered],
  ['#000000', texts.adjust.backdrops.black],
  ['#ffffff', texts.adjust.backdrops.white],
  ['#808080', texts.adjust.backdrops.gray],
  ['#00ff00', texts.adjust.backdrops.green],
  ['#ff0000', texts.adjust.backdrops.red],
  ['#0000ff', texts.adjust.backdrops.blue],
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
  readonly #from = find<HTMLInputElement>('from');
  readonly #to = find<HTMLInputElement>('to');
  readonly #patcher: Patcher;
  /** Whether the frame is shown as it is, with its background. */
  #isOriginal = false;
  /** The settings of all frames that were not adjusted one by one. */
  #common: Adjustment = DEFAULT_ADJUSTMENT;
  readonly #own = new Map<number, Adjustment>();
  /** Whether the person knows that changes are for one frame until they are applied to more. */
  #knowsScope = false;
  /** The button that has to be pressed again. */
  #asking: HTMLElement | null = null;
  /** Counts the changes, to tell whether the picture is up to date. */
  #wanted = 0;
  #isLoading = false;
  #parts: readonly FramePart[] = [];
  /** Whether the tool can show frames. */
  #isReady = false;

  constructor(bridge: GreenScreenBridge) {
    this.#bridge = bridge;
    this.#patcher = new Patcher({
      showOriginal: (isOriginal) => {
        if (isOriginal === this.#isOriginal) return;
        this.#setOriginal(isOriginal);
        this.#update();
      },
      showFrame: (frame) => this.#showFrame(frame),
      follow: (request) => bridge.follow(request),
      // The original does not change, and the patches are drawn on top of it.
      onChange: () => {
        if (!this.#isOriginal) this.#update();
      },
    });
    this.#addBackdrops();
    this.#addSliders();
    find('views').addEventListener('change', ({ target }) => {
      this.#setOriginal((target as HTMLInputElement).value === 'original');
      this.#update();
    });
    document.addEventListener('keydown', ({ key }) => {
      if (key === 'Escape') this.#patcher.leave();
    });
    this.#frame.addEventListener('input', () => this.#update());
    for (const [id, by] of [['earlier', -1], ['later', 1]] as const) {
      find(id).addEventListener('click', () => this.#showFrame(this.#current + by));
    }
    this.#watermarks.addEventListener('change', () => this.#change(this.#shown));
    find('reset').addEventListener('click', () => this.#change(DEFAULT_ADJUSTMENT));
    this.#addScope();
    const convert = find('convert');
    convert.addEventListener('click', () => {
      // Easily happens to someone who forgets to apply the settings to all frames.
      const [only] = this.#own.size === 1 ? this.#own.keys() : [];
      const isDoubtful = only !== undefined && !this.#knowsScope;
      if (this.#confirm(convert, isDoubtful, texts.adjust.confirmSingle(only!))) {
        bridge.start(this.#keying);
      }
    });
    find('back').addEventListener('click', () => bridge.back(this.#keying));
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

  show(view: Extract<GreenScreenView, { kind: 'adjust' }>): void {
    const { file, total, keying, canGoBack, parts, picture } = view;
    find('adjust-file').textContent = file;
    find('adjust-file').title = file;
    find('back').hidden = !canGoBack;
    find('adjust-step').hidden = !canGoBack;
    this.#parts = parts ?? [];
    const isLoading = total === null;
    find<HTMLFieldSetElement>('settings').disabled = isLoading;
    for (const id of ['frame', 'convert']) find<HTMLInputElement>(id).disabled = isLoading;
    this.#isReady = !isLoading;
    this.#frame.max = String(total ?? 1);
    this.#frame.value = '1';
    for (const input of [this.#from, this.#to]) {
      input.max = this.#frame.max;
      input.value = '1';
    }
    this.#to.value = this.#frame.max;
    this.#common = keying.adjustment;
    this.#own.clear();
    for (const { frame, adjustment } of keying.frames) this.#own.set(frame, adjustment);
    this.#knowsScope = this.#own.size > 1;
    this.#setOriginal(false);
    find('views').hidden = picture === null;
    this.#patcher.show(view);
    this.#update();
  }

  get #keying(): Keying {
    return {
      adjustment: this.#common,
      frames: toFrames(this.#own),
      patches: this.#patcher.patches,
    };
  }

  get #current(): number {
    return this.#frame.valueAsNumber;
  }

  /** The settings of the frame in view. */
  get #effective(): Adjustment {
    return this.#own.get(this.#current) ?? this.#common;
  }

  #setOriginal(isOriginal: boolean): void {
    this.#isOriginal = isOriginal;
    const value = isOriginal ? 'original' : 'result';
    document.querySelector<HTMLInputElement>(`#views [value="${value}"]`)!.checked = true;
    find('backdrops').classList.toggle('unused', isOriginal);
    this.#patcher.setOriginal(isOriginal);
  }

  #showFrame(frame: number): void {
    this.#frame.valueAsNumber = frame;
    this.#update();
  }

  /** Uses new settings for the frame in view. */
  #change(adjustment: Adjustment): void {
    this.#setOwn(this.#current, adjustment);
    this.#update();
  }

  #setOwn(frame: number, adjustment: Adjustment): void {
    if (isSame(adjustment, this.#common)) this.#own.delete(frame);
    else this.#own.set(frame, adjustment);
  }

  #addScope(): void {
    find('apply-all').addEventListener('click', ({ currentTarget }) => {
      const adjustment = this.#effective;
      const others = [...this.#own.keys()].filter((frame) => frame !== this.#current);
      if (!this.#confirmOverwriting(currentTarget as HTMLElement, others.length)) return;
      this.#common = adjustment;
      this.#own.clear();
      this.#knowsScope = true;
      this.#update();
    });
    find('apply-span').addEventListener('click', ({ currentTarget }) => {
      if (![this.#from, this.#to].every((input) => input.reportValidity() && input.value !== '')) {
        return;
      }
      const [first, last] = [this.#from.valueAsNumber, this.#to.valueAsNumber].sort((a, b) => a - b);
      const adjustment = this.#effective;
      const isInside = (frame: number): boolean => frame >= first! && frame <= last!;
      const others = [...this.#own.keys()].filter(
        (frame) => isInside(frame) && frame !== this.#current,
      );
      if (!this.#confirmOverwriting(currentTarget as HTMLElement, others.length)) return;
      for (let frame = first!; frame <= last!; frame++) this.#setOwn(frame, adjustment);
      this.#knowsScope = true;
      this.#update();
    });
    find('drop-own').addEventListener('click', () => {
      this.#own.delete(this.#current);
      this.#update();
    });
  }

  #confirmOverwriting(button: HTMLElement, count: number): boolean {
    return this.#confirm(button, count > 0, texts.adjust.confirmOverwriting(count));
  }

  /** Whether to go on. When it is doubtful, the button first asks to be pressed again. */
  #confirm(button: HTMLElement, isDoubtful: boolean, question: string): boolean {
    if (!isDoubtful || this.#asking === button) return true;
    this.#describeScope();
    this.#asking = button;
    button.textContent = question;
    return false;
  }

  /** Shows whom the settings are for. */
  #describeScope(): void {
    const current = this.#current;
    const isOwn = this.#own.has(current);
    this.#asking = null;
    find('scope').textContent = texts.adjust.scopeOf(current);
    find('scope-hint').textContent = isOwn
      ? texts.adjust.ownScope
      : texts.adjust.commonScope;
    const applyAll = find<HTMLButtonElement>('apply-all');
    applyAll.textContent = texts.adjust.applyToAll(current);
    applyAll.disabled = this.#own.size === 0;
    find('own-tools').hidden = !isOwn;
    find('apply-span').textContent = texts.adjust.apply;
    find('drop-own').textContent = texts.adjust.dropOwn(current);
    find('convert').textContent = texts.adjust.convert;

    const list = find('own-frames');
    list.hidden = this.#own.size === 0;
    list.replaceChildren(
      texts.adjust.ownFrames,
      ...groupFrames([...this.#own.keys()]).map(([first, last]) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = first === last ? String(first) : `${first}–${last}`;
        button.addEventListener('click', () => this.#showFrame(first));
        return button;
      }),
    );
  }

  /** The settings as the controls show them. */
  get #shown(): Adjustment {
    const numbers = [...this.#sliders].map(([key, slider]) => [key, slider.valueAsNumber]);
    return readAdjustment({
      ...Object.fromEntries(numbers),
      watermarks: this.#watermarks.checked,
    });
  }

  #setControls(adjustment: Adjustment): void {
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
      title: texts.adjust.backdrops.custom,
      ariaLabel: texts.adjust.backdrops.custom,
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
    for (const { key, min, max, step } of ADJUSTMENT_RANGES) {
      const { label, detail } = texts.adjust.settings[key];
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
      slider.addEventListener('input', () => this.#change(this.#shown));
      this.#sliders.set(key, slider);
    }
  }

  #update(): void {
    this.#setControls(this.#effective);
    this.#describeScope();
    this.#patcher.showFrame(this.#current);
    find<HTMLButtonElement>('earlier').disabled = !this.#isReady || this.#current <= 1;
    find<HTMLButtonElement>('later').disabled =
      !this.#isReady || this.#current >= Number(this.#frame.max);
    for (const { key, unit } of ADJUSTMENT_RANGES) {
      const slider = this.#sliders.get(key)!;
      const output = slider.parentElement!.querySelector('output')!;
      output.textContent = `${slider.value} ${texts.adjust.units[unit]}`;
    }
    find('frame-text').textContent = this.#isReady
      ? texts.adjust.frameOf(this.#frame.value, this.#frame.max)
      : '';
    find('frame-place').textContent = this.#isReady ? this.#describePlace() : '';
    this.#wanted += 1;
    if (!this.#isReady) {
      this.#canvas.width = 1;
      this.#state.textContent = texts.adjust.loading;
      return;
    }
    void this.#load();
  }

  /** Tells which picture the frame in view is. Empty for a video. */
  #describePlace(): string {
    let number = this.#current;
    for (const { name, first, count } of this.#parts) {
      if (number <= count) return texts.adjust.pictureOf(name, first + number - 1);
      number -= count;
    }
    return '';
  }

  /** Asks for one picture at a time, and skips what was changed again meanwhile. */
  async #load(): Promise<void> {
    if (this.#isLoading) return;
    this.#isLoading = true;
    try {
      let shown = -1;
      while (shown !== this.#wanted) {
        shown = this.#wanted;
        this.#state.textContent = texts.adjust.updating;
        const isOriginal = this.#isOriginal;
        const file = await this.#bridge.preview({
          frame: this.#current,
          adjustment: this.#effective,
          patches: isOriginal ? [] : this.#patcher.patches,
          isOriginal,
        });
        if (file === null) {
          this.#state.textContent = texts.adjust.noPreview;
          continue;
        }
        const bitmap = await createImageBitmap(new Blob([file], { type: 'image/png' }));
        this.#canvas.width = bitmap.width;
        this.#canvas.height = bitmap.height;
        this.#canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
        bitmap.close();
        this.#layOut();
        this.#state.textContent = isOriginal
          ? texts.adjust.originalHint
          : texts.adjust.resultHint;
      }
      this.#patcher.showChanges();
    } catch (error) {
      console.error(error);
      this.#state.textContent = texts.adjust.noPreview;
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
    this.#patcher.render();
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

/** Joins neighboring frames to pairs of the first and the last one. */
function groupFrames(frames: number[]): [number, number][] {
  const groups: [number, number][] = [];
  for (const frame of frames.sort((a, b) => a - b)) {
    const group = groups.at(-1);
    if (group !== undefined && group[1] === frame - 1) group[1] = frame;
    else groups.push([frame, frame]);
  }
  return groups;
}

function isSame(a: Adjustment, b: Adjustment): boolean {
  return a.watermarks === b.watermarks && ADJUSTMENT_RANGES.every(({ key }) => a[key] === b[key]);
}
