import type {
  FollowRequest,
  FollowResult,
  GreenScreenView,
  PictureInfo,
} from '../../shared/green-screen-bridge.ts';
import {
  isArea,
  isUsed,
  spansOf,
  TOLERANCE,
  type AreaPatch,
  type Box,
  type BrushPatch,
  type Color,
  type Patch,
  type SpotPatch,
  type SpotPoint,
  type Stroke,
} from '../../shared/patch.ts';

const NAMES = { rectangle: '方形', ellipse: '橢圓形', spot: '小塊', brush: '筆刷' } as const;
/** The sides that each handle moves: x, then y. */
const HANDLES = [
  [-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1],
] as const;
const CURSORS = ['nwse', 'ns', 'nesw', 'ew', 'ew', 'nesw', 'ns', 'nwse'];
/** In pixels of the screen. Anything smaller was a click. */
const MIN_DRAG = 4;
const HANDLE_SIZE = 9;
/** A smaller patch only has handles at its corners, outside of it, so that it can be seen and moved. */
const SMALL_PATCH = 4 * HANDLE_SIZE;
/** The ring around a spot, which must not hide it. */
const RING_RADIUS = 14;
/** In pixels of the screen. Places of a stroke that are closer to each other are left out. */
const STROKE_STEP = 1.5;
/** In pixels of the screen. The ring of a smaller brush is hard to see, so the cursor stays. */
const MIN_RING = 8;
/**
 * What the slider of the brush goes through, in percent of the width of the picture. The first
 * one is a single pixel in most pictures, and small ones are close to each other.
 */
const BRUSH_SIZES = [
  0.05, 0.1, 0.15, 0.2, 0.3, 0.4, 0.5, 0.6, 0.8, 1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10,
];
const NO_PICTURE: PictureInfo = {
  crop: { x: 0, y: 0, width: 1, height: 1 },
  background: [0, 255, 0],
  canFollow: false,
  canPaint: false,
};

const find = <T extends Element = HTMLElement>(id: string): T => document.querySelector<T>(`#${id}`)!;
const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

interface Drag {
  /** Where the pointer went down, in shares of the whole picture. */
  startX: number;
  startY: number;
  box: Box;
  handle: readonly [number, number] | null;
}

/** What the next click or drag on the picture does. Null moves patches and the view. */
type Mode =
  | { kind: 'draw'; shape: AreaPatch['shape'] }
  | { kind: 'pick' }
  /** A click adds a spot, or frames that `patch` lacks. */
  | { kind: 'spot'; patch: SpotPatch | null }
  /** Drags paint until another button is pressed. */
  | { kind: 'brush'; isEraser: boolean }
  | null;

export interface PatcherOptions {
  /** Shows the frame with or without its background. */
  showOriginal(isOriginal: boolean): void;
  showFrame(frame: number): void;
  /** Looks for a spot. Null when the tool cannot answer. */
  follow(request: FollowRequest): Promise<FollowResult | null>;
  /** Called after every change, but only at the end of a drag. */
  onChange(): void;
}

/** Lets the person cover areas of the original picture, and small spots that move. */
export class Patcher {
  readonly #options: PatcherOptions;
  readonly #canvas = find<HTMLCanvasElement>('picture');
  readonly #overlay = find<SVGSVGElement>('overlay');
  readonly #list = find('patch-list');
  readonly #color = find<HTMLInputElement>('patch-color');
  readonly #isGreen = find<HTMLInputElement>('patch-green');
  readonly #isColored = find<HTMLInputElement>('patch-colored');
  readonly #always = find<HTMLInputElement>('patch-always');
  readonly #sometimes = find<HTMLInputElement>('patch-sometimes');
  readonly #from = find<HTMLInputElement>('patch-from');
  readonly #to = find<HTMLInputElement>('patch-to');
  readonly #size = find<HTMLInputElement>('brush-size');
  readonly #tolerance = find<HTMLInputElement>('spot-tolerance');
  #patches: Patch[] = [];
  #last: Patch[] = [];
  #picture: PictureInfo = NO_PICTURE;
  #isMeasured = false;
  #selected: Patch | null = null;
  #mode: Mode = null;
  #drag: Drag | null = null;
  #frame = 1;
  #isOriginal = false;
  /** Tells what came of the last search. Empty when there is nothing to tell. */
  #note = '';
  #isSearching = false;
  /** The stroke that is being drawn. */
  #stroke: Stroke | null = null;
  /** Strokes that the picture without its background does not show yet. */
  #fresh: Stroke[] = [];
  /** Where the pointer is, in shares of the whole picture. */
  #pointer: { x: number; y: number } | null = null;
  /** Counts what is shown, to leave out answers that come too late. */
  #shown = 0;

  constructor(options: PatcherOptions) {
    this.#options = options;
    for (const shape of ['rectangle', 'ellipse'] as const) {
      find(`add-${shape}`).addEventListener('click', () => {
        const isActive = this.#mode?.kind === 'draw' && this.#mode.shape === shape;
        this.#setMode(isActive ? null : { kind: 'draw', shape });
      });
    }
    find('add-spot').addEventListener('click', () => {
      const isActive = this.#mode?.kind === 'spot' && this.#mode.patch === null;
      this.#setMode(isActive ? null : { kind: 'spot', patch: null });
    });
    find('spot-more').addEventListener('click', () => {
      if (this.#selected?.shape !== 'spot') return;
      const isActive = this.#mode?.kind === 'spot' && this.#mode.patch !== null;
      this.#setMode(isActive ? null : { kind: 'spot', patch: this.#selected });
    });
    find('spot-drop').addEventListener('click', () => {
      this.#keepPoints(({ frame }) => frame !== this.#frame);
    });
    find('spot-only').addEventListener('click', () => {
      this.#keepPoints(({ frame }) => frame === this.#frame);
    });
    for (const [id, isEraser] of [['add-brush', false], ['erase-brush', true]] as const) {
      find(id).addEventListener('click', () => this.#takeBrush(isEraser));
    }
    find('brush-undo').addEventListener('click', () => this.#undoStroke());
    this.#size.addEventListener('input', () => this.render());
    this.#tolerance.min = String(TOLERANCE.min);
    this.#tolerance.max = String(TOLERANCE.max);
    this.#tolerance.addEventListener('input', () => this.#showTolerance());
    this.#tolerance.addEventListener('change', () => void this.#changeTolerance());
    find('reuse-patches').addEventListener('click', () => {
      this.#patches.push(...this.#last.map((patch) => ({ ...patch })));
      this.#selected = this.#patches.at(-1)!;
      options.showOriginal(true);
      this.#changed();
    });
    for (const choice of [this.#isGreen, this.#isColored]) {
      choice.addEventListener('change', () =>
        this.#edit({ color: this.#isGreen.checked ? null : fromHex(this.#color.value) }),
      );
    }
    this.#color.addEventListener('input', () => this.#edit({ color: fromHex(this.#color.value) }));
    find('pick-color').addEventListener('click', () =>
      this.#setMode(this.#mode?.kind === 'pick' ? null : { kind: 'pick' }),
    );
    for (const field of [this.#always, this.#sometimes, this.#from, this.#to]) {
      field.addEventListener('change', () => this.#editSpan());
    }
    this.#overlay.addEventListener('pointerdown', this.#onPointerDown);
    this.#overlay.addEventListener('pointermove', this.#onPointerMove);
    this.#overlay.addEventListener('pointerup', this.#onPointerUp);
    this.#overlay.addEventListener('pointercancel', this.#onPointerUp);
    this.#overlay.addEventListener('pointerleave', () => {
      this.#pointer = null;
      if (this.#mode?.kind === 'brush') this.#renderOverlay();
    });
    this.#overlay.addEventListener('keydown', this.#onKeyDown);
  }

  get patches(): Patch[] {
    return this.#patches;
  }

  show(view: Extract<GreenScreenView, { kind: 'adjust' }>): void {
    const { keying, total, picture, lastPatches, isMeasured } = view;
    this.#patches = keying.patches.map((patch) => ({ ...patch }));
    this.#last = lastPatches;
    this.#picture = picture ?? NO_PICTURE;
    this.#isMeasured = isMeasured;
    this.#selected = null;
    this.#mode = null;
    this.#drag = null;
    this.#note = '';
    this.#isSearching = false;
    this.#stroke = null;
    this.#fresh = [];
    this.#shown += 1;
    const isTooOld = total !== null && !picture?.canPaint;
    const missing = picture === null ? '修補' : picture.canFollow ? '筆刷' : '點選清除和筆刷';
    find<HTMLFieldSetElement>('patches').disabled = picture === null;
    find<HTMLButtonElement>('add-spot').disabled = !picture?.canFollow;
    find<HTMLButtonElement>('add-brush').disabled = !picture?.canPaint;
    find('patch-too-old').textContent = `去背工具要更新到新版才能使用${missing}。`;
    find('patch-too-old').hidden = !isTooOld;
    for (const input of [this.#from, this.#to]) input.max = String(total ?? 1);
    this.render();
  }

  /** Has to be called when the frame is shown with or without its background. */
  setOriginal(isOriginal: boolean): void {
    this.#isOriginal = isOriginal;
    if (!isOriginal && !worksOnResult(this.#mode)) this.#mode = null;
    this.render();
  }

  showFrame(frame: number): void {
    this.#frame = frame;
    this.render();
  }

  /** Has to be called when the picture shows all changes. */
  showChanges(): void {
    if (this.#fresh.length === 0) return;
    this.#fresh = [];
    this.#renderOverlay();
  }

  /** Has to be called when the picture has another size on the screen, too. */
  render(): void {
    this.#renderPanel();
    this.#renderOverlay();
  }

  /** Stops waiting for a click or a drag on the picture. */
  leave(): void {
    if (this.#mode !== null) this.#setMode(null);
  }

  #changed(): void {
    this.#note = '';
    this.render();
    this.#options.onChange();
  }

  #setMode(mode: Mode): void {
    this.#mode = mode;
    this.#note = '';
    // What is left over is easier to see without the background.
    if (mode !== null && !worksOnResult(mode)) this.#options.showOriginal(true);
    this.render();
  }

  /** Changes the selected patch. */
  #edit(changes: Partial<AreaPatch> | Partial<SpotPatch> | Partial<BrushPatch>): void {
    if (this.#selected === null) return;
    Object.assign(this.#selected, changes);
    this.#changed();
  }

  #editSpan(): void {
    if (this.#always.checked) return this.#edit({ spans: null });
    if (this.#from.value === '' || this.#to.value === '') {
      // Chosen for the first time. The frame in view is a start.
      return this.#edit({ spans: [{ first: this.#frame, last: this.#frame }] });
    }
    if (![this.#from, this.#to].every((input) => input.reportValidity())) return;
    const [first, last] = [this.#from.valueAsNumber, this.#to.valueAsNumber].sort((a, b) => a - b);
    this.#edit({ spans: [{ first: first!, last: last! }] });
  }

  #takeBrush(isEraser: boolean): void {
    const isActive = this.#mode?.kind === 'brush' && this.#mode.isEraser === isEraser;
    if (this.#selected?.shape !== 'brush') {
      // The eraser needs something to erase, best of all in this frame.
      const brushes = this.#patches.filter((patch) => patch.shape === 'brush');
      this.#selected = isEraser
        ? (brushes.findLast((patch) => isUsed(patch, this.#frame)) ?? brushes.at(-1) ?? null)
        : null;
    }
    this.#setMode(isActive ? null : { kind: 'brush', isEraser });
  }

  #endStroke(stroke: Stroke): void {
    this.#stroke = null;
    this.#fresh.push(stroke);
    if (this.#selected?.shape === 'brush') this.#selected.strokes.push(stroke);
    else {
      const patch: BrushPatch = { shape: 'brush', color: null, strokes: [stroke] };
      this.#patches.push(patch);
      this.#selected = patch;
    }
    this.#changed();
  }

  /** Takes back the last stroke in this frame. */
  #undoStroke(): void {
    const patch = this.#selected;
    if (patch?.shape !== 'brush') return;
    const index = patch.strokes.findLastIndex(({ frame }) => frame === this.#frame);
    if (index === -1) return;
    const strokes = patch.strokes.toSpliced(index, 1);
    if (strokes.length > 0) return this.#edit({ strokes });
    this.#patches = this.#patches.filter((other) => other !== patch);
    this.#selected = null;
    this.#changed();
  }

  /** Leaves out frames of the selected spot, but never all of them. */
  #keepPoints(isKept: (point: SpotPoint) => boolean): void {
    if (this.#selected?.shape !== 'spot') return;
    const points = this.#selected.points.filter(isKept);
    if (points.length > 0) this.#edit({ points });
  }

  /** Asks the tool. Null when there is nothing to change, which the note tells about. */
  async #search(request: FollowRequest): Promise<FollowResult | null> {
    if (this.#isSearching) return null;
    const shown = this.#shown;
    this.#isSearching = true;
    this.#note = request.isSingle ? '檢查中…' : '正在前後的格裡找同一塊…';
    this.render();
    const result = await this.#options.follow(request);
    // Another video is shown by now.
    if (shown !== this.#shown) return null;
    this.#isSearching = false;
    this.#note = '';
    if (result !== null && result.points.length > 0) return result;
    if (result === null) this.#note = '去背工具沒有回應，請再試一次。';
    else if (result.isTooLarge) {
      this.#note = '選到的範圍太大，沒有清除。這個功能只清小塊，大塊的請用方形或橢圓形蓋住。';
    } else if (request.target !== null) {
      this.#note = '這裡沒有顏色相近的小塊。顏色不同的請按「點選清除」另外加一塊。';
    } else this.#note = '這裡找不到可以清除的小塊，請再點一次。';
    this.render();
    return null;
  }

  async #addSpot(place: SpotPoint, patch: SpotPatch | null): Promise<void> {
    const tolerance = patch?.tolerance ?? TOLERANCE.usual;
    const target = patch?.target ?? null;
    const result = await this.#search({ ...place, tolerance, target, isSingle: false });
    if (result === null) return;
    this.#mode = null;
    if (patch === null) {
      patch = {
        shape: 'spot',
        target: result.target,
        tolerance,
        color: null,
        points: result.points,
      };
      this.#patches.push(patch);
    } else if (this.#patches.includes(patch)) {
      // Other frames that were found before stay as they are.
      const points = new Map(result.points.map((point) => [point.frame, point]));
      for (const point of patch.points) {
        if (point.frame !== place.frame) points.set(point.frame, point);
      }
      patch.points = [...points.values()].sort((a, b) => a.frame - b.frame);
    }
    this.#selected = patch;
    this.#changed();
  }

  #showTolerance(): void {
    find('spot-tolerance-text').textContent = this.#tolerance.value;
  }

  async #changeTolerance(): Promise<void> {
    const patch = this.#selected;
    if (patch?.shape !== 'spot') return;
    const tolerance = this.#tolerance.valueAsNumber;
    const place = patch.points.find(({ frame }) => frame === this.#frame) ?? patch.points[0]!;
    const { target } = patch;
    // Otherwise nothing would be cleared, without any hint why.
    if ((await this.#search({ ...place, tolerance, target, isSingle: true })) === null) return;
    patch.tolerance = tolerance;
    this.#changed();
  }

  #remove(patch: Patch): void {
    this.#patches = this.#patches.filter((other) => other !== patch);
    if (this.#selected === patch) this.#selected = null;
    this.#mode = null;
    this.#changed();
  }

  #select(patch: Patch): void {
    this.#selected = patch;
    this.#mode = null;
    this.#note = '';
    if (isArea(patch)) this.#options.showOriginal(true);
    if (!isUsed(patch, this.#frame)) this.#options.showFrame(spansOf(patch)![0]!.first);
    this.render();
  }

  #renderPanel(): void {
    const selected = this.#selected;
    const mode = this.#mode;
    for (const shape of ['rectangle', 'ellipse'] as const) {
      const isActive = mode?.kind === 'draw' && mode.shape === shape;
      find(`add-${shape}`).setAttribute('aria-pressed', String(isActive));
    }
    const isAdding = mode?.kind === 'spot' && mode.patch === null;
    find('add-spot').setAttribute('aria-pressed', String(isAdding));
    find('spot-more').setAttribute('aria-pressed', String(mode?.kind === 'spot' && !isAdding));
    const isPainting = mode?.kind === 'brush';
    find('add-brush').setAttribute('aria-pressed', String(isPainting && !mode.isEraser));
    find('erase-brush').setAttribute('aria-pressed', String(isPainting && mode.isEraser));
    find<HTMLButtonElement>('erase-brush').disabled = !this.#patches.some(
      ({ shape }) => shape === 'brush',
    );
    find('pick-color').setAttribute('aria-pressed', String(mode?.kind === 'pick'));
    find('reuse-patches').hidden = this.#last.length === 0 || this.#patches.length > 0;
    find('patch-hint').textContent = this.#note || describeMode(mode);
    find('patch-measured').hidden = !this.#isMeasured || this.#patches.length === 0;

    this.#list.hidden = this.#patches.length === 0;
    this.#list.replaceChildren(
      ...this.#patches.map((patch, index) => {
        const row = document.createElement('li');
        const choose = document.createElement('button');
        choose.type = 'button';
        choose.setAttribute('aria-pressed', String(patch === selected));
        const swatch = document.createElement('span');
        swatch.className = 'swatch';
        swatch.style.background = this.#colorOf(patch);
        const label = `${index + 1}. ${NAMES[patch.shape]}`;
        choose.append(swatch, `${label}（${describeSpans(patch)}）`);
        choose.addEventListener('click', () => this.#select(patch));
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.textContent = '✕';
        remove.title = '刪除';
        remove.ariaLabel = `刪除 ${label}`;
        remove.addEventListener('click', () => this.#remove(patch));
        row.append(choose, remove);
        return row;
      }),
    );

    find('patch-tools').hidden = selected === null && !isPainting;
    find('fill-tools').hidden = selected === null;
    find('area-tools').hidden = selected === null || !isArea(selected);
    find('spot-tools').hidden = selected?.shape !== 'spot';
    find('brush-tools').hidden = selected?.shape !== 'brush' && !isPainting;
    find('brush-size-text').textContent = `${BRUSH_SIZES[this.#size.valueAsNumber]}%`;
    find<HTMLButtonElement>('brush-undo').disabled =
      selected?.shape !== 'brush' || !isUsed(selected, this.#frame);
    if (selected === null) return;
    this.#isGreen.checked = selected.color === null;
    this.#isColored.checked = selected.color !== null;
    if (selected.color !== null) this.#color.value = toHex(selected.color);
    if (selected.shape === 'spot') {
      const isHere = isUsed(selected, this.#frame);
      const isLast = selected.points.length === 1;
      for (const id of ['spot-drop', 'spot-only']) {
        find<HTMLButtonElement>(id).disabled = !isHere || isLast || this.#isSearching;
      }
      find<HTMLButtonElement>('spot-more').disabled = this.#isSearching;
      this.#tolerance.disabled = this.#isSearching;
      if (!this.#isSearching) this.#tolerance.valueAsNumber = selected.tolerance;
      this.#showTolerance();
      return;
    }
    if (!isArea(selected)) return;
    const spans = selected.spans;
    this.#always.checked = spans === null;
    this.#sometimes.checked = spans !== null;
    this.#from.value = spans === null ? '' : String(spans[0]!.first);
    this.#to.value = spans === null ? '' : String(spans.at(-1)!.last);
    this.#from.disabled = this.#to.disabled = spans === null;
  }

  #renderOverlay(): void {
    const { width, height } = this.#canvas;
    this.#overlay.setAttribute('viewBox', `0 0 ${width} ${height}`);
    const isAiming = this.#mode !== null;
    this.#overlay.classList.toggle('aiming', isAiming);
    // The result can be dragged, except for a click on a spot.
    this.#overlay.classList.toggle('passive', !this.#isOriginal && !isAiming);
    const scale = this.#canvas.clientWidth / width || 1;
    const hasRing =
      this.#mode?.kind === 'brush' && this.#widthOf(this.#brushSize) * scale >= MIN_RING;
    this.#overlay.classList.toggle('painting', hasRing);
    const shapes = this.#patches
      // The result shows what the patches do, and only needs a mark for the selected spot.
      .filter((patch) =>
        this.#isOriginal
          ? patch === this.#selected || isUsed(patch, this.#frame)
          : patch === this.#selected && patch.shape === 'spot',
      )
      .flatMap((patch) => {
        const index = this.#patches.indexOf(patch);
        const isSelected = patch === this.#selected;
        if (patch.shape === 'spot') {
          const point = patch.points.find(({ frame }) => frame === this.#frame);
          if (point === undefined) return [];
          const ring = newShape('ellipse');
          const { x, y } = this.#toCanvas({ ...point, width: 0, height: 0 });
          const radius = RING_RADIUS / scale;
          place(ring, { x: x - radius, y: y - radius, width: 2 * radius, height: 2 * radius });
          ring.dataset.patch = String(index);
          ring.classList.add('ring');
          ring.classList.toggle('selected', isSelected);
          return [ring];
        }
        if (patch.shape === 'brush') return isUsed(patch, this.#frame) ? this.#drawn(patch) : [];
        const shape = newShape(patch.shape);
        place(shape, this.#toCanvas(patch));
        shape.dataset.patch = String(index);
        shape.classList.toggle('selected', isSelected);
        shape.style.fill = isUsed(patch, this.#frame) ? this.#colorOf(patch) : 'transparent';
        shape.classList.toggle('unused', !isUsed(patch, this.#frame));
        return [shape];
      });
    this.#overlay.replaceChildren(...shapes, ...this.#renderBrush());
    const selected = this.#selected;
    if (!this.#isOriginal || isAiming) return;
    if (selected === null || !isArea(selected)) return;
    const box = this.#toCanvas(selected);
    const size = HANDLE_SIZE / scale;
    const isSmall = Math.min(box.width, box.height) * scale < SMALL_PATCH;
    HANDLES.forEach(([x, y], index) => {
      if (isSmall && (x === 0 || y === 0)) return;
      const outside = isSmall ? size / 2 : 0;
      const handle = newShape('rectangle');
      place(handle, {
        x: box.x + (box.width * (x + 1)) / 2 - size / 2 + x * outside,
        y: box.y + (box.height * (y + 1)) / 2 - size / 2 + y * outside,
        width: size,
        height: size,
      });
      handle.dataset.handle = String(index);
      handle.classList.add('handle');
      handle.style.cursor = `${CURSORS[index]}-resize`;
      this.#overlay.append(handle);
    });
  }

  /** What a patch covers in this frame, as it is after its eraser. */
  #drawn(patch: BrushPatch): SVGElement[] {
    const id = `strokes-${this.#patches.indexOf(patch)}`;
    const { width, height } = this.#canvas;
    const mask = newElement('mask');
    mask.id = id;
    const whole = { x: 0, y: 0, width, height };
    place(mask, whole);
    mask.setAttribute('maskUnits', 'userSpaceOnUse');
    const strokes = patch.strokes.filter(({ frame }) => frame === this.#frame);
    if (this.#stroke !== null && patch === this.#selected) strokes.push(this.#stroke);
    mask.append(
      ...strokes.map((stroke) => {
        const line = this.#lineOf(stroke);
        line.style.stroke = stroke.isEraser ? '#000' : '#fff';
        return line;
      }),
    );
    const area = newShape('rectangle');
    place(area, whole);
    area.classList.add('painted');
    area.style.fill = this.#colorOf(patch);
    area.setAttribute('mask', `url(#${id})`);
    return [mask, area];
  }

  /** The strokes that the picture does not show yet, and the brush under the pointer. */
  #renderBrush(): SVGElement[] {
    const brush = this.#selected?.shape === 'brush' ? this.#selected : null;
    const strokes = this.#isOriginal && brush !== null ? [] : [...this.#fresh];
    // The original shows it as a part of its patch.
    const isDrawn = this.#isOriginal && brush !== null && isUsed(brush, this.#frame);
    if (this.#stroke !== null && !isDrawn) strokes.push(this.#stroke);
    const shapes = strokes
      .filter(({ frame }) => frame === this.#frame)
      .map((stroke) => {
        const line = this.#lineOf(stroke);
        line.classList.add('fresh');
        line.classList.toggle('eraser', stroke.isEraser);
        return line;
      });
    if (this.#mode?.kind === 'brush' && this.#pointer !== null) {
      const { x, y } = this.#toCanvas({ ...this.#pointer, width: 0, height: 0 });
      const size = this.#widthOf(this.#brushSize);
      const cursor = newShape('ellipse');
      place(cursor, { x: x - size / 2, y: y - size / 2, width: size, height: size });
      cursor.classList.add('ring', 'selected');
      shapes.push(cursor);
    }
    return shapes;
  }

  get #brushSize(): number {
    return BRUSH_SIZES[this.#size.valueAsNumber]! / 100;
  }

  /** From a share of the width of the whole picture to pixels of the part that is shown. */
  #widthOf(size: number): number {
    return (size * this.#canvas.width) / this.#picture.crop.width;
  }

  #lineOf({ size, points }: Stroke): SVGElement {
    const line = newElement('polyline');
    const places = points.map(([x, y]) => this.#toCanvas({ x, y, width: 0, height: 0 }));
    // A line needs two places, also for a dot.
    if (places.length === 1) places.push(places[0]!);
    line.setAttribute('points', places.map(({ x, y }) => `${x},${y}`).join(' '));
    line.style.strokeWidth = String(this.#widthOf(size));
    line.classList.add('stroke');
    return line;
  }

  #colorOf({ color }: Patch): string {
    return toHex(color ?? this.#picture.background);
  }

  /** From shares of the whole picture to pixels of the part that is shown. */
  #toCanvas({ x, y, width, height }: Box): Box {
    const { crop } = this.#picture;
    const across = this.#canvas.width / crop.width;
    const down = this.#canvas.height / crop.height;
    return {
      x: (x - crop.x) * across,
      y: (y - crop.y) * down,
      width: width * across,
      height: height * down,
    };
  }

  /** The place under the pointer, in shares of the whole picture. */
  #placeOf({ clientX, clientY }: PointerEvent): { x: number; y: number } {
    const shown = this.#canvas.getBoundingClientRect();
    const { crop } = this.#picture;
    return {
      x: crop.x + clamp((clientX - shown.left) / shown.width, 0, 1) * crop.width,
      y: crop.y + clamp((clientY - shown.top) / shown.height, 0, 1) * crop.height,
    };
  }

  readonly #onPointerDown = (event: PointerEvent): void => {
    if (event.button !== 0) return;
    const { dataset } = event.target as SVGElement;
    const { x, y } = this.#placeOf(event);
    if (this.#mode?.kind === 'pick') {
      event.stopPropagation();
      const color = this.#colorAt(event);
      this.#mode = null;
      this.#edit({ color });
      return;
    }
    if (this.#mode?.kind === 'brush') {
      const { isEraser } = this.#mode;
      const points: Stroke['points'] = [[x, y]];
      this.#stroke = { frame: this.#frame, size: this.#brushSize, isEraser, points };
      this.#pointer = { x, y };
      event.stopPropagation();
      this.#overlay.focus({ preventScroll: true });
      this.#overlay.setPointerCapture(event.pointerId);
      this.#renderOverlay();
      return;
    }
    if (this.#mode?.kind === 'spot') {
      event.stopPropagation();
      void this.#addSpot({ frame: this.#frame, x, y }, this.#mode.patch);
      return;
    }
    if (this.#mode?.kind === 'draw') {
      this.#drag = { startX: x, startY: y, box: { x, y, width: 0, height: 0 }, handle: null };
    } else if (dataset.handle !== undefined && this.#selected !== null && isArea(this.#selected)) {
      const handle = HANDLES[Number(dataset.handle)]!;
      this.#drag = { startX: x, startY: y, box: { ...this.#selected }, handle };
    } else if (dataset.patch !== undefined) {
      const patch = this.#patches[Number(dataset.patch)]!;
      this.#selected = patch;
      this.#note = '';
      // The place of a spot was found by the tool.
      if (isArea(patch)) this.#drag = { startX: x, startY: y, box: { ...patch }, handle: null };
      this.render();
    } else {
      // The view moves instead.
      if (this.#selected !== null) {
        this.#selected = null;
        this.render();
      }
      return;
    }
    event.stopPropagation();
    this.#overlay.focus({ preventScroll: true });
    this.#overlay.setPointerCapture(event.pointerId);
  };

  readonly #onPointerMove = (event: PointerEvent): void => {
    if (this.#mode?.kind === 'brush') {
      this.#pointer = this.#placeOf(event);
      if (this.#stroke !== null) this.#extend(this.#stroke, event);
      this.#renderOverlay();
      return;
    }
    const drag = this.#drag;
    if (drag === null) return;
    const { x, y } = this.#placeOf(event);
    if (this.#mode?.kind === 'draw') {
      const shown = this.#canvas.getBoundingClientRect();
      const { crop } = this.#picture;
      const across = (Math.abs(x - drag.startX) / crop.width) * shown.width;
      const down = (Math.abs(y - drag.startY) / crop.height) * shown.height;
      if (across < MIN_DRAG || down < MIN_DRAG) return;
      const box = between(drag.startX, drag.startY, x, y);
      const patch: Patch = { shape: this.#mode.shape, ...box, color: null, spans: null };
      this.#patches.push(patch);
      this.#selected = patch;
      this.#mode = null;
      // From here on, the corner under the pointer moves.
      drag.box = { x: drag.startX, y: drag.startY, width: 0, height: 0 };
      drag.handle = [1, 1];
      this.render();
      return;
    }
    const patch = this.#selected;
    if (patch === null || !isArea(patch)) return;
    Object.assign(patch, moved(drag, x - drag.startX, y - drag.startY, x, y));
    this.#renderOverlay();
  };

  #extend({ points }: Stroke, event: PointerEvent): void {
    const { crop } = this.#picture;
    const shown = this.#canvas.getBoundingClientRect();
    // Quick movements arrive as several places at once.
    for (const single of [...event.getCoalescedEvents(), event]) {
      const { x, y } = this.#placeOf(single);
      const [lastX, lastY] = points.at(-1)!;
      const across = ((x - lastX) / crop.width) * shown.width;
      const down = ((y - lastY) / crop.height) * shown.height;
      if (Math.hypot(across, down) >= STROKE_STEP) points.push([x, y]);
    }
  }

  readonly #onPointerUp = (): void => {
    if (this.#stroke !== null) return this.#endStroke(this.#stroke);
    const drag = this.#drag;
    this.#drag = null;
    if (drag === null || this.#mode !== null || this.#selected === null) return;
    if (!isArea(this.#selected)) return;
    const { x, y, width, height } = this.#selected;
    const { box } = drag;
    const isSame = x === box.x && y === box.y && width === box.width && height === box.height;
    if (!isSame) this.#changed();
  };

  readonly #onKeyDown = (event: KeyboardEvent): void => {
    const patch = this.#selected;
    const [x, y] = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    }[event.key] ?? [0, 0];
    if (patch !== null && (event.key === 'Delete' || event.key === 'Backspace')) {
      this.#remove(patch);
    } else if (patch !== null && isArea(patch) && (x !== 0 || y !== 0)) {
      const step = event.shiftKey ? 10 : 1;
      const { crop } = this.#picture;
      this.#edit({
        x: clamp(patch.x + (x! * step * crop.width) / this.#canvas.width, 0, 1 - patch.width),
        y: clamp(patch.y + (y! * step * crop.height) / this.#canvas.height, 0, 1 - patch.height),
      });
    } else return;
    event.preventDefault();
  };

  #colorAt({ clientX, clientY }: PointerEvent): Color {
    const { width, height } = this.#canvas;
    const shown = this.#canvas.getBoundingClientRect();
    const x = clamp(Math.floor(((clientX - shown.left) / shown.width) * width), 0, width - 1);
    const y = clamp(Math.floor(((clientY - shown.top) / shown.height) * height), 0, height - 1);
    const [red, green, blue] = this.#canvas.getContext('2d')!.getImageData(x, y, 1, 1).data;
    return [red!, green!, blue!];
  }
}

/** Whether it can be done on the picture without its background, too. */
function worksOnResult(mode: Mode): boolean {
  return mode?.kind === 'spot' || mode?.kind === 'brush';
}

function describeMode(mode: Mode): string {
  switch (mode?.kind) {
    case 'draw':
      return '在畫面上拖出要蓋住的範圍，按 Esc 取消。';
    case 'pick':
      return '在畫面上點一下要用的顏色，按 Esc 取消。';
    case 'brush':
      return mode.isEraser
        ? '在塗過頭的地方拖曳，把畫面擦回來。只影響這一格，按 Esc 結束。'
        : '在畫面上拖曳，塗掉不要的地方。只影響這一格，按 Esc 結束。';
    case 'spot':
      return mode.patch === null
        ? '點一下角色身上沒去掉的白塊，前後的格會一起找。按 Esc 取消。'
        : '換到漏掉的格，再點一下同一塊。按 Esc 取消。';
    default:
      return '蓋住固定位置上多餘的東西，點掉會跟著角色動的小塊，或用筆刷一格一格塗掉。';
  }
}

/** The box after its handle, or all of it, was moved by `dx` and `dy` to `x` and `y`. */
function moved({ box, handle }: Drag, dx: number, dy: number, x: number, y: number): Box {
  if (handle === null) {
    return {
      ...sizeOf(box),
      x: clamp(box.x + dx, 0, 1 - box.width),
      y: clamp(box.y + dy, 0, 1 - box.height),
    };
  }
  const [across, down] = handle;
  const right = box.x + box.width;
  const bottom = box.y + box.height;
  const result = between(
    across === 0 ? box.x : across < 0 ? x : box.x,
    down === 0 ? box.y : down < 0 ? y : box.y,
    across === 1 ? x : right,
    down === 1 ? y : bottom,
  );
  // A patch without any area could not be selected any more.
  return {
    ...result,
    width: Math.max(result.width, 0.002),
    height: Math.max(result.height, 0.002),
  };
}

function sizeOf({ width, height }: Box): Pick<Box, 'width' | 'height'> {
  return { width, height };
}

function between(x0: number, y0: number, x1: number, y1: number): Box {
  return {
    x: Math.min(x0, x1),
    y: Math.min(y0, y1),
    width: Math.abs(x1 - x0),
    height: Math.abs(y1 - y0),
  };
}

function describeSpans(patch: Patch): string {
  const spans = spansOf(patch);
  if (spans === null) return '全部';
  const text = spans.map(({ first, last }) => (first === last ? `${first}` : `${first}–${last}`));
  return `第 ${text.join('、')} 格`;
}

function newShape(shape: AreaPatch['shape']): SVGElement {
  const name = shape === 'rectangle' ? 'rect' : 'ellipse';
  return newElement(name);
}

function newElement(name: string): SVGElement {
  return document.createElementNS('http://www.w3.org/2000/svg', name) as SVGElement;
}

function place(shape: SVGElement, { x, y, width, height }: Box): void {
  const values =
    shape.tagName === 'ellipse'
      ? { cx: x + width / 2, cy: y + height / 2, rx: width / 2, ry: height / 2 }
      : { x, y, width, height };
  for (const [name, value] of Object.entries(values)) shape.setAttribute(name, String(value));
}

function toHex(color: Color): string {
  return `#${color.map((part) => part.toString(16).padStart(2, '0')).join('')}`;
}

function fromHex(text: string): Color {
  const part = (index: number): number => parseInt(text.slice(index, index + 2), 16);
  return [part(1), part(3), part(5)];
}
