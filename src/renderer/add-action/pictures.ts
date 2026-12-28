import {
  newPictureUrl,
  type PictureFolderState,
  type PictureSelection,
  type SelectedPart,
} from '../../shared/add-action-bridge.ts';
import { texts } from '../texts.ts';

/** Memory for all pictures of a preview together, in pixels of 4 bytes. */
const MAX_PIXELS = 60_000_000;
const MAX_SIDE = 640;
const LOADERS = 4;
const DEFAULT_RATE = 24;
const MAX_RATE = 60;

const find = <T extends HTMLElement>(id: string): T => document.querySelector<T>(`#${id}`)!;

/** A folder in the list, with the pictures of it that are used. */
interface Part {
  folder: PictureFolderState;
  /** Undefined until loaded, null when a file cannot be read. */
  bitmaps: (ImageBitmap | null | undefined)[];
  /** Such as "1024 × 1024". Null until the first picture is loaded. */
  size: string | null;
  isRemoved: boolean;
  row: HTMLElement;
  first: HTMLInputElement;
  last: HTMLInputElement;
}

/** A picture, counted from 1 in the folder of the part. */
interface Place {
  part: Part;
  number: number;
}

/** Shows pictures as a video and lets the person choose which of them are used. */
export class PicturePreview {
  readonly #canvas = find<HTMLCanvasElement>('pictures');
  readonly #playButton = find<HTMLButtonElement>('play');
  readonly #position = find<HTMLInputElement>('position');
  readonly #list = find('parts');
  readonly #rate = find<HTMLInputElement>('rate');
  readonly #onChange: () => void;
  /** In the order they are played. */
  readonly #parts: Part[] = [];
  #current: Place;
  #isPlaying = true;
  /** When the current picture was due. */
  #shownAt = 0;
  readonly #unreadable: string[] = [];

  /**
   * Starts with `selection`, or with all pictures of `folders`, which has at least one.
   * `onChange` is called after each change of the selection.
   */
  constructor(
    folders: readonly PictureFolderState[],
    selection: PictureSelection | null,
    onChange: () => void,
  ) {
    this.#onChange = onChange;
    this.#rate.value = String(selection?.rate ?? DEFAULT_RATE);
    this.#rate.max = String(MAX_RATE);
    const all = folders.map(({ id, pictures }) => ({
      folder: id,
      first: 1,
      last: pictures.length,
    }));
    for (const range of selection?.parts ?? all) {
      const folder = folders.find(({ id }) => id === range.folder)!;
      this.#parts.push(this.#createPart(folder, range));
    }
    this.#current = { part: this.#parts[0]!, number: 1 };
    this.#playButton.addEventListener('click', () => this.#play(!this.#isPlaying));
    this.#position.addEventListener('input', () => {
      this.#hold(this.#placeAt(this.#position.valueAsNumber));
    });
    this.#rate.addEventListener('input', () => this.#update());
    this.#arrange();
    this.#play(true);
    void this.#load(this.#parts);
    requestAnimationFrame(this.#tick);
  }

  /** Puts more folders at the end. */
  add(folders: readonly PictureFolderState[]): void {
    const added = folders.map((folder) =>
      this.#createPart(folder, { folder: folder.id, first: 1, last: folder.pictures.length }),
    );
    if (added.length === 0) return;
    this.#parts.push(...added);
    this.#arrange();
    added[0]!.row.scrollIntoView({ block: 'nearest' });
    void this.#load(added);
  }

  /** Null while the numbers make no sense or the pictures do not go together. */
  get selection(): PictureSelection | null {
    const parts = this.#parts.map(rangeOf).filter((range) => range !== null);
    const isComplete = parts.length === this.#parts.length && countOf(parts) >= 2;
    if (!isComplete || !isFilled(this.#rate)) return null;
    if (this.#parts.some((part) => this.#hasOtherSize(part))) return null;
    return { parts, rate: this.#rate.valueAsNumber };
  }

  set isDisabled(value: boolean) {
    find<HTMLFieldSetElement>('range').disabled = value;
  }

  #createPart(folder: PictureFolderState, range: SelectedPart): Part {
    const { content } = find<HTMLTemplateElement>('part');
    const row = (content.cloneNode(true) as DocumentFragment).firstElementChild as HTMLElement;
    const inRow = <T extends HTMLElement>(name: string): T => row.querySelector<T>(`.${name}`)!;
    const part: Part = {
      folder,
      bitmaps: folder.pictures.map(() => undefined),
      size: null,
      isRemoved: false,
      row,
      first: inRow('first'),
      last: inRow('last'),
    };
    inRow('part-name').textContent = folder.name;
    inRow('part-name').title = folder.name;
    part.first.valueAsNumber = range.first;
    part.last.valueAsNumber = range.last;
    // Shows the picture that is being chosen.
    for (const input of [part.first, part.last]) {
      input.max = String(folder.pictures.length);
      input.addEventListener('input', () => {
        if (isFilled(input)) this.#hold({ part, number: input.valueAsNumber });
        this.#update();
      });
    }
    for (const [name, by] of [['earlier', -1], ['later', 1]] as const) {
      const button = inRow<HTMLButtonElement>(name);
      button.addEventListener('click', () => {
        const index = this.#parts.indexOf(part);
        this.#parts.splice(index, 1);
        this.#parts.splice(index + by, 0, part);
        this.#arrange();
        // Moving the row takes the focus away.
        if (!button.disabled) button.focus();
      });
    }
    inRow('remove').addEventListener('click', () => this.#remove(part));
    return part;
  }

  #remove(part: Part): void {
    const index = this.#parts.indexOf(part);
    this.#parts.splice(index, 1);
    part.isRemoved = true;
    for (const bitmap of part.bitmaps) bitmap?.close();
    if (this.#current.part === part) {
      const next = this.#parts[Math.min(index, this.#parts.length - 1)]!;
      this.#current = { part: next, number: rangeOf(next)?.first ?? 1 };
    }
    this.#arrange();
  }

  /** Shows the parts in their order. */
  #arrange(): void {
    this.#list.replaceChildren(...this.#parts.map(({ row }) => row));
    this.#parts.forEach(({ row }, index) => {
      const button = (name: string) => row.querySelector<HTMLButtonElement>(`.${name}`)!;
      button('earlier').disabled = index === 0;
      button('later').disabled = index === this.#parts.length - 1;
      button('remove').disabled = this.#parts.length === 1;
      row.querySelector('.part-number')!.textContent = `${index + 1}.`;
    });
    this.#position.max = String(this.#before(this.#parts.length));
    this.#show(this.#current);
    this.#update();
  }

  #update(): void {
    for (const part of this.#parts) this.#describe(part);
    const { selection } = this;
    const hint = find('range-hint');
    hint.classList.toggle('problem', selection === null);
    if (selection !== null) {
      const count = countOf(selection.parts);
      const seconds = (count / selection.rate).toFixed(1);
      const folders = this.#parts.length;
      hint.textContent =
        folders === 1
          ? texts.addAction.summary(count, seconds)
          : texts.addAction.summaryOfFolders(folders, count, seconds);
    } else if (!isFilled(this.#rate)) {
      hint.textContent = texts.addAction.badRate(MAX_RATE);
    } else {
      const ranges = this.#parts.map(rangeOf).filter((range) => range !== null);
      const isShort = ranges.length === this.#parts.length && countOf(ranges) < 2;
      hint.textContent = isShort ? texts.addAction.tooFew : texts.addAction.badFolders;
    }
    this.#onChange();
  }

  #describe(part: Part): void {
    const range = rangeOf(part);
    const total = part.folder.pictures.length;
    const hint = part.row.querySelector('.part-hint')!;
    const hasOtherSize = this.#hasOtherSize(part);
    hint.classList.toggle('problem', range === null || hasOtherSize);
    if (range === null) {
      hint.textContent = texts.addAction.badRange(total);
    } else if (hasOtherSize) {
      hint.textContent = texts.addAction.otherSize(part.size!, this.#parts[0]!.size!);
    } else {
      hint.textContent = texts.addAction.range(total, countOf([range]));
    }
  }

  #hasOtherSize({ size }: Part): boolean {
    const wanted = this.#parts[0]!.size;
    return size !== null && wanted !== null && size !== wanted;
  }

  /** How many pictures the parts before the one at `index` have, used or not. */
  #before(index: number): number {
    return this.#parts
      .slice(0, index)
      .reduce((sum, { folder }) => sum + folder.pictures.length, 0);
  }

  #placeAt(position: number): Place {
    let number = position;
    for (const part of this.#parts) {
      if (number <= part.folder.pictures.length) return { part, number };
      number -= part.folder.pictures.length;
    }
    return this.#current;
  }

  #play(isPlaying: boolean): void {
    this.#isPlaying = isPlaying;
    this.#shownAt = performance.now();
    this.#playButton.textContent = isPlaying ? texts.common.pause : texts.common.play;
  }

  #hold(place: Place): void {
    this.#play(false);
    this.#show(place);
  }

  #show(place: Place): void {
    this.#current = place;
    const { part, number } = place;
    const index = this.#parts.indexOf(part);
    this.#position.value = String(this.#before(index) + number);
    for (const { row } of this.#parts) row.classList.toggle('shown', row === part.row);
    const range = rangeOf(part);
    const isUsed = range !== null && number >= range.first && number <= range.last;
    find('position-text').textContent = texts.addAction.pictureNumber(number);
    find('picture-name').textContent =
      texts.addAction.pictureName(part.folder.name, part.folder.pictures[number - 1]!) +
      (isUsed ? '' : texts.addAction.notUsed);
    const bitmap = part.bitmaps[number - 1];
    if (!bitmap) return;
    const { width, height } = bitmap;
    this.#canvas.width = width;
    this.#canvas.height = height;
    this.#canvas.style.setProperty('--ratio', String(width / height));
    this.#canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
  }

  /** The picture to play after the current one, from the start again after the last. */
  #next(): Place | null {
    const { part, number } = this.#current;
    const range = rangeOf(part);
    if (range === null) return null;
    if (number >= range.first && number < range.last) return { part, number: number + 1 };
    // From a picture that is not used, it goes on with the start of its folder.
    const step = number === range.last ? 1 : 0;
    const next = this.#parts[(this.#parts.indexOf(part) + step) % this.#parts.length]!;
    const nextRange = rangeOf(next);
    return nextRange && { part: next, number: nextRange.first };
  }

  readonly #tick = (now: number): void => {
    requestAnimationFrame(this.#tick);
    if (!this.#isPlaying || !isFilled(this.#rate)) return;
    const step = 1000 / this.#rate.valueAsNumber;
    if (now - this.#shownAt < step) return;
    const next = this.#next();
    // Waits for pictures that are still loading.
    if (next === null || next.part.bitmaps[next.number - 1] === undefined) return;
    // Keeps the pace, but does not catch up after a long wait.
    this.#shownAt = Math.max(this.#shownAt + step, now - step);
    this.#show(next);
  };

  async #load(parts: readonly Part[]): Promise<void> {
    const total = this.#before(this.#parts.length);
    const side = Math.min(MAX_SIDE, Math.floor(Math.sqrt(MAX_PIXELS / total)));
    const waiting = parts.flatMap((part) =>
      part.folder.pictures.map((_name, index) => ({ part, number: index + 1 })),
    );
    let next = 0;
    const loadRest = async (): Promise<void> => {
      while (next < waiting.length) {
        const place = waiting[next++]!;
        const { part, number } = place;
        if (part.isRemoved) continue;
        const bitmap = await this.#read(place, side).catch((error: unknown) => {
          console.error(error);
          this.#unreadable.push(part.folder.pictures[number - 1]!);
          return null;
        });
        if (part.isRemoved) {
          bitmap?.close();
          continue;
        }
        part.bitmaps[number - 1] = bitmap;
        if (part === this.#current.part && number === this.#current.number) this.#show(place);
      }
    };
    await Promise.all(Array.from({ length: LOADERS }, loadRest));
    if (this.#unreadable.length > 0) {
      find('details').textContent =
        texts.addAction.unreadablePictures(this.#unreadable.length, this.#unreadable[0]!);
    }
  }

  /** Reads a picture and makes it small enough to keep. */
  async #read({ part, number }: Place, side: number): Promise<ImageBitmap> {
    const response = await fetch(newPictureUrl(part.folder.id, number));
    if (!response.ok) throw new Error(`Picture ${number} cannot be read.`);
    const full = await createImageBitmap(await response.blob());
    const { width, height } = full;
    if (number === 1) {
      part.size = `${width} × ${height}`;
      if (part === this.#parts[0]) {
        find('details').textContent = part.size + texts.addAction.greenScreenNext;
      }
      this.#update();
    }
    const scale = Math.min(1, side / Math.max(width, height));
    const small = await createImageBitmap(full, {
      resizeWidth: Math.max(1, Math.round(width * scale)),
      resizeHeight: Math.max(1, Math.round(height * scale)),
      resizeQuality: 'medium',
    });
    full.close();
    return small;
  }
}

function isFilled(input: HTMLInputElement): boolean {
  return input.validity.valid && input.value !== '';
}

/** Null while the numbers make no sense. */
function rangeOf({ folder, first, last }: Part): SelectedPart | null {
  if (!isFilled(first) || !isFilled(last) || first.valueAsNumber > last.valueAsNumber) return null;
  return { folder: folder.id, first: first.valueAsNumber, last: last.valueAsNumber };
}

function countOf(ranges: readonly SelectedPart[]): number {
  return ranges.reduce((sum, { first, last }) => sum + last - first + 1, 0);
}
