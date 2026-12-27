import type {
  FollowRequest,
  FollowResult,
  GreenScreenView,
  PictureInfo,
} from '../../shared/green-screen-bridge.ts';
import {
  isUsed,
  spansOf,
  TOLERANCE,
  type AreaPatch,
  type Box,
  type Color,
  type Patch,
  type SpotPatch,
  type SpotPoint,
} from '../../shared/patch.ts';

const NAMES = { rectangle: '方形', ellipse: '橢圓形', spot: '小塊' } as const;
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
const NO_PICTURE: PictureInfo = {
  crop: { x: 0, y: 0, width: 1, height: 1 },
  background: [0, 255, 0],
  canFollow: false,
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
    this.#shown += 1;
    const isTooOld = total !== null && !picture?.canFollow;
    find<HTMLFieldSetElement>('patches').disabled = picture === null;
    find<HTMLButtonElement>('add-spot').disabled = !picture?.canFollow;
    find('patch-too-old').textContent = `去背工具要更新到新版才能使用${picture === null ? '修補' : '點選清除'}。`;
    find('patch-too-old').hidden = !isTooOld;
    for (const input of [this.#from, this.#to]) input.max = String(total ?? 1);
    this.render();
  }

  /** Has to be called when the frame is shown with or without its background. */
  setOriginal(isOriginal: boolean): void {
    this.#isOriginal = isOriginal;
    if (!isOriginal && this.#mode?.kind !== 'spot') this.#mode = null;
    this.render();
  }

  showFrame(frame: number): void {
    this.#frame = frame;
    this.render();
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
    // Spots are easier to see without the background.
    if (mode !== null && mode.kind !== 'spot') this.#options.showOriginal(true);
    this.render();
  }

  /** Changes the selected patch. */
  #edit(changes: Partial<AreaPatch> | Partial<SpotPatch>): void {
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
    if (patch.shape !== 'spot') this.#options.showOriginal(true);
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

    find('patch-tools').hidden = selected === null;
    if (selected === null) return;
    this.#isGreen.checked = selected.color === null;
    this.#isColored.checked = selected.color !== null;
    if (selected.color !== null) this.#color.value = toHex(selected.color);
    const isSpot = selected.shape === 'spot';
    find('area-tools').hidden = isSpot;
    find('spot-tools').hidden = !isSpot;
    if (isSpot) {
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
        const shape = newShape(patch.shape);
        place(shape, this.#toCanvas(patch));
        shape.dataset.patch = String(index);
        shape.classList.toggle('selected', isSelected);
        shape.style.fill = isUsed(patch, this.#frame) ? this.#colorOf(patch) : 'transparent';
        shape.classList.toggle('unused', !isUsed(patch, this.#frame));
        return [shape];
      });
    this.#overlay.replaceChildren(...shapes);
    const selected = this.#selected;
    if (!this.#isOriginal || isAiming) return;
    if (selected === null || selected.shape === 'spot') return;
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
    if (this.#mode?.kind === 'spot') {
      event.stopPropagation();
      void this.#addSpot({ frame: this.#frame, x, y }, this.#mode.patch);
      return;
    }
    if (this.#mode?.kind === 'draw') {
      this.#drag = { startX: x, startY: y, box: { x, y, width: 0, height: 0 }, handle: null };
    } else if (dataset.handle !== undefined && isArea(this.#selected)) {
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
    if (!isArea(patch)) return;
    Object.assign(patch, moved(drag, x - drag.startX, y - drag.startY, x, y));
    this.#renderOverlay();
  };

  readonly #onPointerUp = (): void => {
    const drag = this.#drag;
    this.#drag = null;
    if (drag === null || this.#mode !== null || !isArea(this.#selected)) return;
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
    } else if (isArea(patch) && (x !== 0 || y !== 0)) {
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

function isArea(patch: Patch | null): patch is AreaPatch {
  return patch !== null && patch.shape !== 'spot';
}

function describeMode(mode: Mode): string {
  switch (mode?.kind) {
    case 'draw':
      return '在畫面上拖出要蓋住的範圍，按 Esc 取消。';
    case 'pick':
      return '在畫面上點一下要用的顏色，按 Esc 取消。';
    case 'spot':
      return mode.patch === null
        ? '點一下角色身上沒去掉的白塊，前後的格會一起找。按 Esc 取消。'
        : '換到漏掉的格，再點一下同一塊。按 Esc 取消。';
    default:
      return '蓋住固定位置上多餘的東西，或點掉角色身上會移動的小塊。';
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
  return document.createElementNS('http://www.w3.org/2000/svg', name);
}

function place(shape: SVGElement, { x, y, width, height }: Box): void {
  const values =
    shape.tagName === 'rect'
      ? { x, y, width, height }
      : { cx: x + width / 2, cy: y + height / 2, rx: width / 2, ry: height / 2 };
  for (const [name, value] of Object.entries(values)) shape.setAttribute(name, String(value));
}

function toHex(color: Color): string {
  return `#${color.map((part) => part.toString(16).padStart(2, '0')).join('')}`;
}

function fromHex(text: string): Color {
  const part = (index: number): number => parseInt(text.slice(index, index + 2), 16);
  return [part(1), part(3), part(5)];
}
