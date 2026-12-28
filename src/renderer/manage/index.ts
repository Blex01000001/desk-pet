import { ADJUSTMENT_RANGES } from '../../shared/adjustment.ts';
import { ACTION_USES } from '../../shared/action-use.ts';
import { contactTime, isFlightUse, lastContact } from '../../shared/flight.ts';
import type { ActionChanges, ManageBridge, ManagedAction } from '../../shared/manage-bridge.ts';
import { videoUrl } from '../../shared/video-url.ts';
import { texts } from '../texts.ts';

declare global {
  interface Window {
    manageBridge: ManageBridge;
  }
}

/** The uses that only the config file of a pack can give to an action. */
const PACK_USES = ['random', 'other'] as const;
const ALL_USES = [...ACTION_USES, ...PACK_USES];
const SEARCH_KEY = 'action-search';

const find = <T extends HTMLElement>(id: string): T => document.querySelector<T>(`#${id}`)!;
const search = find<HTMLInputElement>('search');
const list = find('managed');
const preview = find<HTMLVideoElement>('preview');
const details = find('details');
const form = find<HTMLFormElement>('edit');
const nameInput = find<HTMLInputElement>('action-name');
const useSelect = find<HTMLSelectElement>('action-use');
const contactInput = find<HTMLInputElement>('contact');
const playButton = find<HTMLButtonElement>('play-preview');
const flyButton = find<HTMLButtonElement>('preview-flight');
const folderInput = find<HTMLInputElement>('action-folder');
const addButton = find<HTMLButtonElement>('add-action');
const replaceButton = find<HTMLButtonElement>('replace-video');
const remakeButton = find<HTMLButtonElement>('remake-action');
const deleteButton = find<HTMLButtonElement>('delete-action');
const undoButton = find<HTMLButtonElement>('undo-edit');
const saveButton = find<HTMLButtonElement>('save-action');
const hint = find('manage-hint');

const bridge = window.manageBridge;
const { id, isEditable, actions, edits, changed } = await bridge.getCharacter();
const editOf = new Map(edits);
const restCount = actions.filter(({ use }) => use === 'idle').length;
let selected = actions.find(({ name }) => name === changed) ?? actions[0]!;
let isBusy = false;
/** The contact time that the person chose but did not save. */
let chosenContact: number | null = null;

const describeUse = (value: string) => texts.uses[ALL_USES.find((use) => use === value)!];

function matches({ name, category, use }: ManagedAction): boolean {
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
      const heading = document.createElement('h3');
      heading.textContent = category;
      rows.push(heading);
    }
    const button = document.createElement('button');
    button.dataset.managed = action.name;
    button.setAttribute('aria-pressed', String(action === selected));
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = action.name;
    name.title = action.name;
    const use = document.createElement('span');
    use.className = 'status';
    use.textContent = describeUse(action.use).label;
    button.append(name, use);
    button.addEventListener('click', () => select(action));
    rows.push(button);
  }
  list.replaceChildren(...rows);
  find('count').textContent =
    shown.length === actions.length
      ? texts.manage.count(actions.length)
      : texts.manage.found(shown.length, actions.length);
}

function select(action: ManagedAction): void {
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
  const edit = editOf.get(action);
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
  const choices = ALL_USES.filter(
    (choice) => choice === use || ACTION_USES.some((common) => common === choice),
  );
  useSelect.replaceChildren(...choices.map((choice) => new Option(texts.uses[choice].label, choice)));
  useSelect.value = use;
  folderInput.value = folder ?? '';
  folderInput.placeholder = 
    folder === null ? texts.manage.automaticAs(category) : texts.common.automatic;
  hint.textContent = isEditable ? '' : texts.manage.readOnly;
  update();
}

/** What the person changed in the form. */
function changesInForm(): ActionChanges {
  const name = nameInput.value.trim();
  const folder = folderInput.value.trim() || null;
  const use = ACTION_USES.find((choice) => choice === useSelect.value);
  return {
    ...(name !== selected.name && { name }),
    ...(use !== undefined && use !== selected.use && { use }),
    ...(folder !== selected.folder && { folder }),
    ...(isFlightUse(useSelect.value) && chosenContact !== null && { contact: chosenContact }),
  };
}

function showContact(): void {
  const use = useSelect.value;
  find('contact-row').hidden = !isFlightUse(use);
  if (!isFlightUse(use)) return;
  const isStart = use === 'start';
  find('contact-label').textContent = isStart ? texts.manage.landing : texts.manage.takeoff;
  find('contact-hint').textContent = isStart
    ? texts.manage.landingHint
    : texts.manage.takeoffHint;
  const { duration } = preview;
  // The range cannot be set before the length of the video is known.
  const isKnown = Number.isFinite(duration);
  contactInput.disabled = !isEditable || isBusy || !isKnown;
  playButton.disabled = !isKnown;
  flyButton.disabled = !isKnown || isBusy;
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
  const isLocked = !isEditable || isBusy;
  bridge.setUnsaved(isChanged ? selected.name : null);
  for (const field of [nameInput, useSelect, folderInput]) field.disabled = isLocked;
  addButton.disabled = isLocked;
  remakeButton.disabled = isLocked;
  replaceButton.disabled = isLocked;
  deleteButton.disabled = isLocked || actions.length === 1;
  deleteButton.title = actions.length === 1 ? texts.manage.lastAction : '';
  undoButton.disabled = isLocked || !isChanged;
  saveButton.disabled = isLocked || !isChanged || changes.name === '';
  const losesRest = selected.use === 'idle' && restCount === 1 && changes.use !== undefined;
  find('use-detail').textContent = losesRest
    ? texts.manage.lastRest
    : describeUse(useSelect.value).detail;
  showContact();
}

async function showPreview(action: string): Promise<void> {
  URL.revokeObjectURL(preview.src);
  preview.removeAttribute('src');
  // Without this, the previous video stays until the next one has been read.
  preview.load();
  showContact();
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

/** Keeps the form from being used until a change was made, refused or cancelled. */
async function run(change: Promise<void>): Promise<void> {
  isBusy = true;
  update();
  try {
    await change;
  } finally {
    isBusy = false;
    update();
  }
}

preview.addEventListener('loadedmetadata', () => {
  const { videoWidth, videoHeight, duration } = preview;
  preview.style.setProperty('--ratio', String(videoWidth / videoHeight));
  // Some recorders do not store the length.
  const length = Number.isFinite(duration) ? texts.common.lengthOf(duration.toFixed(1)) : '';
  details.textContent = `${videoWidth} × ${videoHeight}${length}`;
  showContact();
});
for (const event of ['play', 'pause']) preview.addEventListener(event, showContact);
playButton.addEventListener('click', () => {
  if (preview.paused) void preview.play();
  else preview.pause();
});
flyButton.addEventListener('click', () => {
  const use = useSelect.value;
  if (isFlightUse(use)) bridge.previewFlight(selected.name, use, Number(contactInput.value));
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
  if (!saveButton.disabled) void run(bridge.edit(selected.name, changesInForm()));
});
undoButton.addEventListener('click', resetForm);
addButton.addEventListener('click', () => bridge.add());
replaceButton.addEventListener('click', () => bridge.replaceVideo(selected.name));
remakeButton.addEventListener('click', () => bridge.remake(selected.name));
deleteButton.addEventListener('click', () => void run(bridge.delete(selected.name)));

const folders = new Set(actions.flatMap(({ folder }) => folder ?? []));
find('folders').replaceChildren(...[...folders].map((folder) => new Option(folder, folder)));
// The page starts again after every change, and the search should outlast that.
search.value = sessionStorage.getItem(SEARCH_KEY) ?? '';
if (changed !== null && !matches(selected)) search.value = '';
showList();
select(selected);
if (changed !== null) hint.textContent = texts.manage.updated;
list.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest' });
