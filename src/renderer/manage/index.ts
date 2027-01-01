import type { Direction } from '../../shared/character.ts';
import { ADJUSTMENT_RANGES } from '../../shared/adjustment.ts';
import { ACTION_USES, MODE_USES } from '../../shared/action-use.ts';
import { contactTime, DEFAULT_DIRECTION, DIRECTIONS, isFlightUse, lastContact } from '../../shared/flight.ts';
import type { ActionChanges, ListedAction, ManageBridge, ManagedMode, ModeChanges } from '../../shared/manage-bridge.ts';
import { videoUrl } from '../../shared/video-url.ts';
import { readWeight } from '../../shared/weight.ts';
import { texts } from '../texts.ts';
import { ModeChooser } from './modes.ts';

declare global {
  interface Window {
    manageBridge: ManageBridge;
  }
}

/** The uses that only the config file of a pack can give to an action. */
const PACK_USES = ['random', 'other'] as const;
const ALL_USES = [...ACTION_USES, ...PACK_USES];
const SEARCH_KEY = 'action-search';
/** The values of the choice how the pet arrives or leaves. */
const FLY = 'fly';
const IN_PLACE = 'in-place';
/** The use of an action for which the mode sets none. */
const FOLLOW = '';

const find = <T extends HTMLElement>(id: string): T => document.querySelector<T>(`#${id}`)!;
const section = document.querySelector<HTMLElement>('[data-section="manage"]')!;
const search = find<HTMLInputElement>('search');
const list = find('managed');
const preview = find<HTMLVideoElement>('preview');
const details = find('details');
const form = find<HTMLFormElement>('edit');
const nameInput = find<HTMLInputElement>('action-name');
const useSelect = find<HTMLSelectElement>('action-use');
const movementSelect = find<HTMLSelectElement>('movement');
const directionSelect = find<HTMLSelectElement>('direction');
const contactInput = find<HTMLInputElement>('contact');
const playButton = find<HTMLButtonElement>('play-preview');
const tryButton = find<HTMLButtonElement>('try-action');
const flyButton = find<HTMLButtonElement>('preview-flight');
const folderInput = find<HTMLInputElement>('action-folder');
const addButton = find<HTMLButtonElement>('add-action');
const replaceButton = find<HTMLButtonElement>('replace-video');
const remakeButton = find<HTMLButtonElement>('remake-action');
const deleteButton = find<HTMLButtonElement>('delete-action');
const resetButton = find<HTMLButtonElement>('reset-action');
const undoButton = find<HTMLButtonElement>('undo-edit');
const saveButton = find<HTMLButtonElement>('save-action');
const hint = find('manage-hint');

const bridge = window.manageBridge;
let character = await bridge.getCharacter();
const { id, isEditable, changed } = character;
const chooser = new ModeChooser(
  bridge,
  character.visit,
  isEditable,
  character.modes,
  character.mode,
  showMode,
);
/** The actions as they are in the chosen mode. */
let actions = actionsInMode();
let selected = actions.find(({ name }) => name === changed) ?? actions[0]!;
let { isOnDesktop } = character;
/** The contact time that the person chose but did not save. */
let chosenContact: number | null = null;

function actionsInMode(): ListedAction[] {
  const { chosen } = chooser;
  if (chosen === null) return character.actions;
  const secondsOf = new Map(character.actions.map(({ name, seconds }) => [name, seconds]));
  return chosen.actions.map((action) =>
    Object.assign(action, { seconds: secondsOf.get(action.name) ?? null }),
  );
}

/** Shows the actions as they are in the chosen mode. */
function showMode(): void {
  actions = actionsInMode();
  selected = actions.find(({ name }) => name === selected.name) ?? actions[0]!;
  showList();
  resetForm();
}

/** Takes over a saved weight where else it counts. */
function spreadWeight(saved: ManagedMode | null, action: string, weight: number): void {
  if (saved !== null) {
    saved.actions.find(({ name }) => name === action)!.own.weight = true;
    // Its reset button may become usable.
    update();
    return;
  }
  for (const mode of chooser.modes) {
    const inMode = mode.actions.find(({ name }) => name === action)!;
    if (!inMode.own.weight && inMode.weight !== null) inMode.weight = weight;
  }
}

const describeUse = (value: string) => texts.uses[ALL_USES.find((use) => use === value)!];

function matches({ name, category, use }: ListedAction): boolean {
  const wanted = search.value.trim().toLowerCase();
  return [name, category, describeUse(use).label].some((text) => text.toLowerCase().includes(wanted));
}

function showList(): void {
  const shown = actions.filter(matches);
  const rows: HTMLElement[] = [];
  let category: string | null = null;
  for (const action of shown) {
    if (action.category !== category) {
      category = action.category;
      const heading = document.createElement('th');
      heading.colSpan = 5;
      heading.scope = 'rowgroup';
      heading.textContent = category;
      const row = document.createElement('tr');
      row.append(heading);
      rows.push(row);
    }
    const button = document.createElement('button');
    button.dataset.managed = action.name;
    button.setAttribute('aria-pressed', String(action === selected));
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = action.name;
    name.title = action.name;
    button.append(name);
    const { label } = describeUse(action.use);
    const seconds = action.seconds?.toFixed(1) ?? '—';
    const row = document.createElement('tr');
    row.append(cell(button), cell(label, action.own.use === null ? '' : 'own'), cell(weightField(action), 'number'), cell('', 'number'));
    row.append(cell(seconds, 'number'));
    row.cells[3]!.dataset.chance = action.name;
    // The button is for the keyboard. The mouse can use the whole row.
    row.addEventListener('click', ({ target }) => {
      if (action !== selected || target === button) select(action);
    });
    rows.push(row);
  }
  list.replaceChildren(...rows);
  showChances();
  find('count').textContent =
    shown.length === actions.length
      ? texts.manage.count(actions.length)
      : texts.manage.found(shown.length, actions.length);
}

function cell(content: string | HTMLElement, className = ''): HTMLTableCellElement {
  const element = document.createElement('td');
  element.className = className;
  element.append(content);
  return element;
}

function weightField(action: ListedAction): string | HTMLElement {
  if (action.weight === null) return '—';
  const field = document.createElement('input');
  Object.assign(field, { type: 'number', min: '0', max: '1000', step: 'any' });
  field.dataset.weight = action.name;
  field.disabled = !isEditable;
  field.classList.toggle('own', action.own.weight);
  field.setAttribute('aria-label', texts.manage.weightOf(action.name));
  const show = (): void => {
    // A pack can split a weight into parts with many digits.
    field.value = String(Math.round(action.weight! * 100) / 100);
    showChances();
  };
  let saved = action.weight;
  field.addEventListener('input', () => {
    action.weight = readWeight(field.valueAsNumber) ?? saved;
    showChances();
  });
  field.addEventListener('change', async () => {
    const weight = action.weight!;
    const before = saved;
    show();
    if (weight === before) return;
    saved = weight;
    const mode = chooser.chosen;
    if (await bridge.setWeight(action.name, weight, mode?.id ?? null)) {
      spreadWeight(mode, action.name, weight);
      field.classList.toggle('own', action.own.weight);
      return;
    }
    // It may have been changed again in the meantime.
    if (saved === weight) saved = before;
    if (action.weight === weight) action.weight = before;
    show();
  });
  show();
  return field;
}

/** Shows how likely each action is among those with the same use. */
function showChances(): void {
  const chances = new Map<string, string>();
  for (const use of ALL_USES) {
    const rivals = actions.filter((action) => action.use === use && action.weight !== null);
    const total = rivals.reduce((sum, { weight }) => sum + weight!, 0);
    for (const { name, weight } of rivals) {
      // The pet has to rest with something, so then it picks evenly.
      const isEven = total === 0 && use === 'idle';
      const chance = isEven ? 1 / rivals.length : total === 0 ? 0 : weight! / total;
      chances.set(name, percent(chance));
    }
  }
  for (const element of list.querySelectorAll<HTMLElement>('[data-chance]')) {
    element.textContent = chances.get(element.dataset.chance!) ?? '—';
  }
}

function percent(chance: number): string {
  const value = chance * 100;
  // One of many actions can be rare without being impossible.
  if (value > 0 && value < 0.1) return '<0.1%';
  return `${Math.round(value * 10) / 10}%`;
}

function select(action: ListedAction): void {
  selected = action;
  for (const button of list.querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(button.dataset.managed === action.name));
  }
  resetForm();
  showEdit(action.name);
  void showPreview(action.name);
}

/** Shows what the action was made from. */
function showEdit(action: string): void {
  const edit = new Map(character.edits).get(action);
  const rows: [string, string][] = [];
  if (edit !== undefined) {
    const { source, adjustment, patches } = edit;
    if (source.kind === 'video') rows.push([texts.manage.source, source.file]);
    else {
      const { parts, rate } = source;
      const count = parts.length;
      parts.forEach(({ folder, first, last }, index) => {
        const label = count === 1 ? texts.manage.source : texts.manage.sourceNumber(index + 1);
        rows.push([label, texts.manage.pictures(folder, first, last)]);
      });
      rows.push([texts.manage.speed, texts.manage.rate(rate)]);
    }
    const frames =
      source.kind === 'video' ? source.frames : source.parts.flatMap((part) => part.frames);
    const values = ADJUSTMENT_RANGES.map(({ key, unit }) => {
      const { label } = texts.adjust.settings[key];
      return `${label} ${adjustment[key]} ${texts.adjust.units[unit]}`;
    });
    values.push(adjustment.watermarks ? texts.manage.watermarks : texts.manage.noWatermarks);
    if (frames.length > 0) values.push(texts.manage.ownFrames(frames.length));
    if (patches.length > 0) values.push(texts.manage.patches(patches.length));
    rows.push([texts.manage.keying, values.join(texts.common.listSeparator)]);
  }
  find('no-edit').hidden = edit !== undefined || !isEditable;
  document.querySelector('#edit-info dl')!.replaceChildren(
    ...rows.flatMap(([label, text]) => {
      const term = document.createElement('dt');
      term.textContent = label;
      const value = document.createElement('dd');
      value.textContent = text;
      return [term, value];
    }),
  );
}

function resetForm(): void {
  const { name, use, category, folder } = selected;
  nameInput.value = name;
  chosenContact = null;
  movementSelect.value = selected.inPlace ? IN_PLACE : FLY;
  directionSelect.value = selected.direction;
  if (chooser.chosen === null) {
    const choices = ALL_USES.filter(
      (choice) => choice === use || ACTION_USES.some((common) => common === choice),
    );
    useSelect.replaceChildren(...choices.map(useOption));
    useSelect.value = use;
    folderInput.value = folder ?? '';
    folderInput.placeholder =
      folder === null ? texts.manage.automaticAs(category) : texts.common.automatic;
  } else {
    const normal = normalOf(name);
    const { own } = selected;
    const follow = new Option(texts.modes.sameAsNormal(describeUse(normal.use).label), FOLLOW);
    useSelect.replaceChildren(follow, ...MODE_USES.map(useOption));
    useSelect.value = own.use ?? FOLLOW;
    folderInput.value = own.category ?? '';
    // Without a folder, the category also depends on the use in this mode.
    const followed = own.category === null ? category : normal.category;
    folderInput.placeholder = texts.modes.sameAsNormal(followed);
  }
  find('folder-hint').textContent =
    chooser.chosen === null ? texts.common.folderHint : texts.modes.categoryHint;
  hint.textContent = isEditable ? '' : texts.manage.readOnly;
  update();
}

function useOption(use: keyof typeof texts.uses): HTMLOptionElement {
  return new Option(texts.uses[use].label, use);
}

function normalOf(action: string): ListedAction {
  return character.actions.find(({ name }) => name === action)!;
}

/** The use that the form shows, also when the mode follows the normal one. */
function chosenUse(): string {
  return useSelect.value === FOLLOW ? normalOf(selected.name).use : useSelect.value;
}

/** What the person changed in the form for the chosen mode alone. */
function changesInMode({ id }: ManagedMode): ModeChanges | null {
  const { own } = selected;
  const category = folderInput.value.trim() || null;
  const use = MODE_USES.find((choice) => choice === useSelect.value) ?? null;
  if (use === own.use && category === own.category) return null;
  return {
    id,
    ...(use !== own.use && { use }),
    ...(category !== own.category && { category }),
  };
}

/** What the person changed in the form. */
function changesInForm(): ActionChanges {
  const name = nameInput.value.trim();
  const { chosen } = chooser;
  if (chosen !== null) {
    const mode = changesInMode(chosen);
    return {
      ...(name !== selected.name && { name }),
      ...(mode !== null && { mode }),
      ...(isFlightUse(chosenUse()) && changesOfFlight()),
    };
  }
  const folder = folderInput.value.trim() || null;
  const use = ACTION_USES.find((choice) => choice === useSelect.value);
  return {
    ...(name !== selected.name && { name }),
    ...(use !== undefined && use !== selected.use && { use }),
    ...(folder !== selected.folder && { folder }),
    ...(isFlightUse(useSelect.value) && changesOfFlight()),
  };
}

function chosenDirection(): Direction {
  return DIRECTIONS.find((choice) => choice === directionSelect.value) ?? DEFAULT_DIRECTION;
}

function changesOfFlight(): ActionChanges {
  const inPlace = movementSelect.value === IN_PLACE;
  const direction = chosenDirection();
  // An action that gets another use starts without what was set for the last one.
  const hasNewUse = chosenUse() !== selected.use;
  return {
    ...(chosenContact !== null && { contact: chosenContact }),
    ...((hasNewUse || inPlace !== selected.inPlace) && { inPlace }),
    ...((hasNewUse || direction !== selected.direction) && { direction }),
  };
}

function showFlight(): void {
  const use = chosenUse();
  find('flight-rows').hidden = !isFlightUse(use);
  // Arriving and leaving have a button with their other choices.
  tryButton.hidden = isFlightUse(use);
  tryButton.disabled = !isOnDesktop;
  find('off-desktop').hidden = isOnDesktop;
  if (!isFlightUse(use)) return;
  const isStart = use === 'start';
  const isInPlace = movementSelect.value === IN_PLACE;
  movementSelect.disabled = !isEditable;
  directionSelect.disabled = !isEditable;
  directionSelect.hidden = isInPlace;
  const directions = isStart ? texts.manage.flyFrom : texts.manage.flyTo;
  for (const option of directionSelect.options) {
    option.textContent = directions[DIRECTIONS.find((direction) => direction === option.value)!];
  }
  flyButton.textContent = isInPlace ? texts.manage.tryInPlace : texts.manage.tryFlight;
  find('contact-row').hidden = isInPlace;
  find('contact-label').textContent = isStart ? texts.manage.landing : texts.manage.takeoff;
  const { landingHint, takeoffHint, arriveInPlaceHint, leaveInPlaceHint } = texts.manage;
  if (isInPlace) find('flight-hint').textContent = isStart ? arriveInPlaceHint : leaveInPlaceHint;
  else find('flight-hint').textContent = isStart ? landingHint : takeoffHint;
  const { duration } = preview;
  // The range cannot be set before the length of the video is known.
  const isKnown = Number.isFinite(duration);
  contactInput.disabled = !isEditable || !isKnown;
  playButton.disabled = !isKnown;
  flyButton.disabled = !isKnown || !isOnDesktop;
  playButton.textContent = preview.paused ? texts.common.play : texts.common.pause;
  if (!isKnown) {
    find('contact-text').textContent = '';
    return;
  }
  const seconds = contactTime(use, chosenContact ?? selected.contact, duration);
  contactInput.max = String(lastContact(use, duration));
  contactInput.value = String(seconds);
  find('contact-text').textContent = texts.common.seconds(seconds.toFixed(2));
}

function update(): void {
  const changes = changesInForm();
  const isChanged = Object.keys(changes).length > 0;
  const isLocked = !isEditable;
  bridge.setUnsaved(isChanged ? selected.name : null);
  for (const field of [nameInput, useSelect, folderInput]) field.disabled = isLocked;
  const isInMode = chooser.chosen !== null;
  const isFlight = isFlightUse(chosenUse());
  useSelect.disabled ||= isInMode && isFlight;
  const { own } = selected;
  resetButton.hidden = !isInMode;
  resetButton.disabled = isLocked || !(own.weight || own.use !== null || own.category !== null);
  addButton.disabled = isLocked;
  remakeButton.disabled = isLocked;
  replaceButton.disabled = isLocked;
  deleteButton.disabled = isLocked || actions.length === 1;
  deleteButton.title = actions.length === 1 ? texts.manage.lastAction : '';
  undoButton.disabled = isLocked || !isChanged;
  saveButton.disabled = isLocked || !isChanged || changes.name === '';
  const restCount = actions.filter(({ use }) => use === 'idle').length;
  const losesRest = selected.use === 'idle' && restCount === 1 && chosenUse() !== 'idle';
  if (losesRest) {
    find('use-detail').textContent = isInMode ? texts.modes.lastRest : texts.manage.lastRest;
  } else {
    find('use-detail').textContent =
      isInMode && isFlight ? texts.modes.flightUse : describeUse(chosenUse()).detail;
  }
  showFlight();
}

async function showPreview(action: string): Promise<void> {
  URL.revokeObjectURL(preview.src);
  preview.removeAttribute('src');
  // Without this, the previous video stays until the next one has been read.
  preview.load();
  showFlight();
  details.textContent = '';
  try {
    const response = await fetch(videoUrl(id, action));
    if (!response.ok) throw new Error(`"${action}" is missing.`);
    const video = await response.blob();
    // Another action may have been selected while this one was read.
    if (action === selected.name) preview.src = URL.createObjectURL(video);
  } catch (error) {
    console.error(error);
    if (action === selected.name) details.textContent = texts.common.unreadableVideo;
  }
}

/**
 * Keeps the section from being used until a change was made, refused or cancelled.
 * It looks the same meanwhile, because fields that turn grey for a moment flicker.
 */
async function run(change: Promise<void>): Promise<void> {
  const focused = document.activeElement;
  section.inert = true;
  try {
    await change;
  } finally {
    section.inert = false;
    if (focused instanceof HTMLElement) focused.focus({ preventScroll: true });
  }
}

/** Saves changes to the selected action and shows them, while its video plays on. */
async function save(changes: ActionChanges): Promise<void> {
  const name = changes.name ?? selected.name;
  // What was typed stays when it is refused.
  if (!(await bridge.edit(selected.name, changes))) return;
  character = await bridge.getCharacter();
  window.dispatchEvent(new Event('actions-changed'));
  chooser.setModes(character.modes);
  actions = actionsInMode();
  selected = actions.find((action) => action.name === name) ?? actions[0]!;
  showFolders();
  resetForm();
  showEdit(name);
  showChanged();
}

/** Shows the action that has just changed in the list. */
function showChanged(): void {
  if (!matches(selected)) search.value = '';
  showList();
  hint.textContent = texts.manage.updated;
}

/** Suggests the categories that are there already. */
function showFolders(): void {
  const folders = new Set(
    [character, ...character.modes].flatMap((mode) =>
      mode.actions.flatMap(({ folder, own }) => [folder ?? [], own.category ?? []].flat()),
    ),
  );
  find('folders').replaceChildren(...[...folders].map((folder) => new Option(folder, folder)));
}

preview.addEventListener('loadedmetadata', () => {
  const { videoWidth, videoHeight, duration } = preview;
  preview.style.setProperty('--ratio', String(videoWidth / videoHeight));
  // Some recorders do not store the length.
  const length = Number.isFinite(duration) ? texts.common.lengthOf(duration.toFixed(1)) : '';
  details.textContent = `${videoWidth} × ${videoHeight}${length}`;
  showFlight();
});
for (const event of ['play', 'pause']) preview.addEventListener(event, showFlight);
playButton.addEventListener('click', () => {
  if (preview.paused) void preview.play();
  else preview.pause();
});
tryButton.addEventListener('click', () =>
  bridge.tryAction(selected.name, chosenUse() === 'walk'),
);
flyButton.addEventListener('click', () => {
  const use = chosenUse();
  if (!isFlightUse(use)) return;
  bridge.previewFlight(use, {
    name: selected.name,
    contact: Number(contactInput.value),
    inPlace: movementSelect.value === IN_PLACE,
    direction: chosenDirection(),
  });
});
movementSelect.addEventListener('input', () => {
  // The slider, which stops the video, is gone with its button.
  if (movementSelect.value === IN_PLACE) void preview.play();
});
// Comes before the listener of the form, which reads the choice.
contactInput.addEventListener('input', () => {
  chosenContact = Number(contactInput.value);
  preview.pause();
  preview.currentTime = chosenContact;
});
preview.addEventListener('error', () => {
  if (preview.hasAttribute('src')) details.textContent = texts.common.unreadableVideo;
});
// The pets can be given other characters in the meantime.
window.addEventListener('focus', async () => {
  isOnDesktop = await bridge.isOnDesktop();
  showFlight();
});
bridge.onPetMode((mode) => {
  // What was typed would be lost.
  if (saveButton.disabled) chooser.choose(mode);
});
search.addEventListener('input', () => {
  sessionStorage.setItem(SEARCH_KEY, search.value);
  showList();
});
form.addEventListener('input', () => {
  hint.textContent = '';
  update();
});
form.addEventListener('submit', (event) => {
  event.preventDefault();
  // Pressing Enter in a field gets here too.
  if (!saveButton.disabled) void run(save(changesInForm()));
});
resetButton.addEventListener('click', () => {
  const { id } = chooser.chosen!;
  const mode = { id, weight: null, use: null, category: null };
  void run(save({ mode }));
});
undoButton.addEventListener('click', resetForm);
addButton.addEventListener('click', () => bridge.add());
replaceButton.addEventListener('click', () => bridge.replaceVideo(selected.name));
remakeButton.addEventListener('click', () => bridge.remake(selected.name));
deleteButton.addEventListener('click', () => void run(bridge.delete(selected.name)));

// Their texts depend on the use.
directionSelect.replaceChildren(...DIRECTIONS.map((direction) => new Option('', direction)));
showFolders();
// The page starts again after some changes, and the search should outlast that.
search.value = sessionStorage.getItem(SEARCH_KEY) ?? '';
showList();
select(selected);
if (changed !== null) showChanged();
list.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest' });
