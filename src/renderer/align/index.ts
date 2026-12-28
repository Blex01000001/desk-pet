import type { AlignBridge } from '../../shared/align-bridge.ts';
import {
  isSamePlacement,
  limitPlacement,
  UNCHANGED,
  type Placement,
} from '../../shared/placement.ts';
import { drawPlaced } from '../draw.ts';
import { texts } from '../texts.ts';
import { loadFirstFrame, STAGE, type FirstFrame } from './first-frame.ts';
import { combine, isCutOff, matchOutline, mirrorOutline, type Outline } from './outline.ts';

declare global {
  interface Window {
    alignBridge: AlignBridge;
  }
}

const REFERENCE_COLOR = '#3b82f6';
const ALTERNATE_MS = 600;
// Shares of the window height.
const NUDGE = 0.0025;
const LARGE_NUDGE = 0.025;

const find = <T extends HTMLElement>(id: string): T => document.querySelector<T>(`#${id}`)!;
const canvas = find<HTMLCanvasElement>('stage');
const context = canvas.getContext('2d')!;
const hint = find('hint');
const list = find('actions');
const controls = find<HTMLFieldSetElement>('controls');
const referenceSelect = find<HTMLSelectElement>('reference');
const mirroredBox = find<HTMLInputElement>('mirrored');
const alternateBox = find<HTMLInputElement>('alternate');
const alignAllButton = find<HTMLButtonElement>('align-all');
const alignOneButton = find<HTMLButtonElement>('align-one');
const resetButton = find<HTMLButtonElement>('reset');
const saveButton = find<HTMLButtonElement>('save');

const bridge = window.alignBridge;
const subject = await bridge.getSubject();
const walks = new Set(subject.walk);
const placements = new Map(subject.placements);
const usual = new Map(subject.usual);
const frames = new Map<string, FirstFrame>();
/** The actions whose automatic alignment a person should look at. */
const unsure = new Set<string>();
let { reference } = subject;
let selected = subject.actions.find((action) => action !== reference) ?? reference;
let isReady = false;
let showsReference = false;
let message = '';

const placementOf = (action: string): Placement => placements.get(action) ?? UNCHANGED;
const usualOf = (action: string): Placement => usual.get(action) ?? UNCHANGED;

/** The outline of an action as it faces on the desktop, before it is moved. */
function outlineOf(action: string): Outline | null {
  const outline = frames.get(action)?.outline ?? null;
  return outline !== null && placementOf(action).mirrored ? mirrorOutline(outline) : outline;
}

function change(action: string, placement: Placement): void {
  placements.set(action, limitPlacement(placement));
  message = '';
  bridge.setUnsaved(true);
}

/** Lines `action` up with the reference. Does nothing when either shows nothing. */
function alignToReference(action: string): void {
  const target = outlineOf(reference);
  const outline = outlineOf(action);
  if (action === reference || target === null || outline === null) return;
  const { placement, isSure } = matchOutline(
    target,
    outline,
    walks.has(action),
    usualOf(action).scale / usualOf(reference).scale,
  );
  const { mirrored } = placementOf(action);
  change(action, combine(placementOf(reference), { ...placement, mirrored }));
  if (isSure) unsure.delete(action);
  else unsure.add(action);
}

function statusOf(action: string): { text: string; isWarning: boolean } {
  if (action === reference) return { text: texts.align.isReference, isWarning: false };
  const frame = frames.get(action);
  if (frame === undefined) return { text: isReady ? texts.align.unreadable : '', isWarning: isReady };
  if (frame.outline === null) return { text: texts.align.emptyFrame, isWarning: true };
  if (unsure.has(action)) return { text: texts.align.unsure, isWarning: true };
  const isUsual = isSamePlacement(placementOf(action), usualOf(action));
  return { text: isUsual ? '' : texts.align.adjusted, isWarning: false };
}

function hintText(): { text: string; isWarning: boolean } {
  const plain = (text: string): { text: string; isWarning: boolean } => ({
    text,
    isWarning: false,
  });
  const warning = (text: string): { text: string; isWarning: boolean } => ({
    text,
    isWarning: true,
  });
  if (!isReady) return plain(texts.align.readingCount(frames.size, subject.actions.length));
  if (message !== '') return plain(message);
  const frame = frames.get(selected);
  if (frame === undefined) return warning(texts.common.unreadableVideo);
  if (frame.outline === null) return warning(texts.align.noCharacter);
  if (isCutOff(outlineOf(selected)!, placementOf(selected))) {
    return warning(texts.align.cutOff);
  }
  if (selected === reference) return plain(texts.align.referenceHint);
  if (unsure.has(selected)) {
    return warning(texts.align.unsureHint);
  }
  if (walks.has(selected)) return plain(texts.align.walkHint);
  return plain(texts.align.hint);
}

function render(): void {
  const isAdjustable = isReady && selected !== reference && frames.has(selected);
  controls.disabled = !isAdjustable;
  alternateBox.disabled = !isAdjustable;
  alignOneButton.disabled = !isAdjustable;
  // The reference can be turned around too, since it may be a walk itself.
  mirroredBox.disabled = !isReady || !frames.has(selected);
  resetButton.disabled = mirroredBox.disabled;
  for (const control of [referenceSelect, alignAllButton, saveButton]) {
    control.disabled = !isReady;
  }

  referenceSelect.value = reference;
  const { x, y, scale, mirrored } = placementOf(selected);
  showNumber('x', x * 100);
  // Up is positive for people.
  showNumber('y', -y * 100);
  showNumber('scale', scale * 100);
  mirroredBox.checked = mirrored;

  for (const button of list.querySelectorAll('button')) {
    const action = button.dataset.action!;
    button.setAttribute('aria-pressed', String(action === selected));
    const status = button.querySelector('.status')!;
    const { text, isWarning } = statusOf(action);
    status.textContent = text;
    status.classList.toggle('warning', isWarning);
  }
  const { text, isWarning } = hintText();
  hint.textContent = text;
  hint.classList.toggle('warning', isWarning);
  draw();
}

function showNumber(id: string, value: number): void {
  const text = String(Math.round(value * 10) / 10 + 0);
  find<HTMLInputElement>(`${id}-range`).value = text;
  const input = find<HTMLInputElement>(id);
  // Rewriting a number while it is typed would move the cursor.
  if (document.activeElement !== input) input.value = text;
}

function draw(): void {
  context.clearRect(0, 0, canvas.width, canvas.height);
  const referenceFrame = frames.get(reference);
  const frame = frames.get(selected);
  const drawFrame = ({ picture }: FirstFrame, action: string): void =>
    drawPlaced(context, picture, STAGE, placementOf(action));

  if (alternateBox.checked && !alternateBox.disabled) {
    const shown = showsReference ? reference : selected;
    const shownFrame = frames.get(shown);
    if (shownFrame !== undefined) drawFrame(shownFrame, shown);
    return;
  }
  if (selected !== reference && referenceFrame !== undefined) {
    drawFrame(referenceFrame, reference);
    // Colors only what has been drawn so far.
    context.globalCompositeOperation = 'source-atop';
    context.fillStyle = REFERENCE_COLOR;
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.globalCompositeOperation = 'source-over';
    context.globalAlpha = 0.65;
  }
  if (frame !== undefined) drawFrame(frame, selected);
  context.globalAlpha = 1;
}

function select(action: string): void {
  selected = action;
  message = '';
  render();
}

function adjust(changes: Partial<Placement>): void {
  change(selected, { ...placementOf(selected), ...changes });
  // A person has looked at it now.
  unsure.delete(selected);
  render();
}

for (const action of subject.actions) {
  referenceSelect.add(new Option(action, action));
  const button = document.createElement('button');
  button.dataset.action = action;
  const name = document.createElement('span');
  name.className = 'name';
  name.textContent = action;
  name.title = action;
  const status = document.createElement('span');
  status.className = 'status';
  button.append(name, status);
  button.addEventListener('click', () => select(action));
  const item = document.createElement('li');
  item.append(button);
  list.append(item);
}

const setters: Record<string, (percent: number) => Partial<Placement>> = {
  x: (percent) => ({ x: percent / 100 }),
  y: (percent) => ({ y: -percent / 100 }),
  scale: (percent) => ({ scale: percent / 100 }),
};
for (const [id, toChanges] of Object.entries(setters)) {
  for (const input of [find<HTMLInputElement>(id), find<HTMLInputElement>(`${id}-range`)]) {
    input.addEventListener('input', () => {
      if (Number.isFinite(input.valueAsNumber)) adjust(toChanges(input.valueAsNumber));
    });
    // Shows the number that was really used, such as after a too large one.
    input.addEventListener('blur', render);
  }
}

mirroredBox.addEventListener('change', () => {
  const placement = placementOf(selected);
  // Turns around on the spot, even when the character is not in the middle.
  const middle = STAGE.width / 2;
  const offCenter = ((outlineOf(selected)?.centerX ?? middle) - middle) / STAGE.height;
  change(selected, {
    ...placement,
    x: placement.x + 2 * offCenter * placement.scale,
    mirrored: mirroredBox.checked,
  });
  render();
});
alternateBox.addEventListener('change', render);
setInterval(() => {
  if (!alternateBox.checked) return;
  showsReference = !showsReference;
  draw();
}, ALTERNATE_MS);

referenceSelect.addEventListener('change', () => {
  reference = referenceSelect.value;
  // These were compared with the previous reference.
  unsure.clear();
  message = '';
  bridge.setUnsaved(true);
  render();
});
alignOneButton.addEventListener('click', () => {
  alignToReference(selected);
  render();
});
alignAllButton.addEventListener('click', () => {
  for (const action of subject.actions) alignToReference(action);
  message =
    unsure.size === 0
      ? texts.align.allAligned
      : texts.align.someUnsure(unsure.size);
  render();
});
resetButton.addEventListener('click', () => {
  change(selected, usualOf(selected));
  unsure.delete(selected);
  render();
});
saveButton.addEventListener('click', () => void save());

async function save(): Promise<void> {
  saveButton.disabled = true;
  // Changes made while saving count as unsaved again.
  bridge.setUnsaved(false);
  const isSaved = await bridge.save({ reference, placements: [...placements] });
  if (!isSaved) bridge.setUnsaved(true);
  message = isSaved ? texts.align.saved : texts.align.saveFailed;
  render();
}

let grab: { x: number; y: number; placement: Placement } | null = null;
canvas.addEventListener('pointerdown', (event) => {
  if (event.button !== 0 || controls.disabled) return;
  canvas.setPointerCapture(event.pointerId);
  grab = { x: event.clientX, y: event.clientY, placement: placementOf(selected) };
});
canvas.addEventListener('pointermove', (event) => {
  if (grab === null) return;
  const { clientHeight } = canvas;
  adjust({
    x: grab.placement.x + (event.clientX - grab.x) / clientHeight,
    y: grab.placement.y + (event.clientY - grab.y) / clientHeight,
  });
});
canvas.addEventListener('lostpointercapture', () => {
  grab = null;
});
canvas.addEventListener('keydown', (event) => {
  const directions: Record<string, [number, number]> = {
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
    ArrowUp: [0, -1],
    ArrowDown: [0, 1],
  };
  const direction = directions[event.key];
  if (direction === undefined || controls.disabled) return;
  event.preventDefault();
  const step = event.shiftKey ? LARGE_NUDGE : NUDGE;
  const { x, y } = placementOf(selected);
  adjust({ x: x + direction[0] * step, y: y + direction[1] * step });
});

new ResizeObserver(() => {
  canvas.width = Math.round(canvas.clientWidth * devicePixelRatio);
  canvas.height = Math.round(canvas.clientHeight * devicePixelRatio);
  draw();
}).observe(canvas);

render();
// One at a time, because a character can have hundreds of videos.
for (const action of subject.actions) {
  try {
    frames.set(action, await loadFirstFrame(subject.id, action));
  } catch (error) {
    console.error(error);
  }
  render();
}
isReady = true;
render();
