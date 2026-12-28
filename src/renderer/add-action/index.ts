import { ACTION_USES } from '../../shared/action-use.ts';
import { NEW_VIDEO_URL, type AddActionBridge } from '../../shared/add-action-bridge.ts';
import type { ManagedAction } from '../../shared/manage-bridge.ts';
import { texts } from '../texts.ts';
import { PicturePreview } from './pictures.ts';

declare global {
  interface Window {
    addActionBridge: AddActionBridge;
  }
}

const find = <T extends HTMLElement>(id: string): T => document.querySelector<T>(`#${id}`)!;
const preview = find<HTMLVideoElement>('preview');
const details = find('details');
const form = find<HTMLFormElement>('form');
const nameInput = find<HTMLInputElement>('name');
const uses = find<HTMLFieldSetElement>('uses');
const folderInput = find<HTMLInputElement>('folder');
const addButton = find<HTMLButtonElement>('add');

const bridge = window.addActionBridge;
const {
  characterName,
  file,
  folders: pictureFolders,
  selection,
  isGreenScreen,
  suggestedName,
  editedAction,
  filled,
  actions,
} = await bridge.getState();
let isBusy = false;
let hasChosenUse = false;
let picturePreview: PicturePreview | null = null;

/** The action that the new one would replace. Windows does not tell case apart. */
function findExisting(): ManagedAction | undefined {
  const name = nameInput.value.trim().toLowerCase();
  return actions.find((action) => action.name.toLowerCase() === name);
}

const radioOf = (use: string): HTMLInputElement | null =>
  uses.querySelector(`input[value="${use}"]`);

function update(): void {
  const existing = findExisting();
  find('replaces').hidden = existing === undefined;
  find('replaces').textContent =
    existing === undefined
      ? ''
      : file !== null
        ? texts.addAction.replacesWithVideo(existing.name)
        : texts.addAction.replacesWithPictures(existing.name);
  folderInput.disabled = isBusy || existing !== undefined;
  find('folder-hint').textContent =
    existing === undefined
      ? texts.common.folderHint
      : texts.addAction.keepsCategory(existing.category);
  nameInput.disabled = isBusy;
  uses.disabled = isBusy;
  if (picturePreview !== null) picturePreview.isDisabled = isBusy;
  const hasPictures = file !== null || !!picturePreview?.selection;
  addButton.disabled = isBusy || !hasPictures || nameInput.value.trim() === '';
  if (isGreenScreen) addButton.textContent = texts.common.next;
  else addButton.textContent = existing === undefined ? texts.addAction.add : texts.addAction.replace;
}

/** Suggests the use of an action that is replaced, until the person has chosen one. */
function suggestUse(): void {
  if (hasChosenUse) return;
  const radio = radioOf(findExisting()?.use ?? 'idle') ?? radioOf('idle')!;
  radio.checked = true;
}

async function showPreview(): Promise<void> {
  try {
    const response = await fetch(NEW_VIDEO_URL);
    if (!response.ok) throw new Error('The chosen video cannot be read.');
    preview.src = URL.createObjectURL(await response.blob());
  } catch (error) {
    console.error(error);
    details.textContent = texts.addAction.noPreview;
  }
}

for (const use of ACTION_USES) {
  const { label, detail } = texts.uses[use];
  const row = document.createElement('label');
  const radio = Object.assign(document.createElement('input'), {
    type: 'radio',
    name: 'use',
    value: use,
  });
  const text = document.createElement('p');
  text.textContent = detail;
  row.append(radio, label, text);
  uses.append(row);
}

preview.classList.toggle('green-screen', isGreenScreen);
preview.addEventListener('loadedmetadata', () => {
  const { videoWidth, videoHeight, duration } = preview;
  preview.style.setProperty('--ratio', String(videoWidth / videoHeight));
  // Some recorders do not store the length.
  const length = Number.isFinite(duration) ? texts.common.lengthOf(duration.toFixed(1)) : '';
  const next = isGreenScreen ? texts.addAction.greenScreenNext : '';
  details.textContent = `${videoWidth} × ${videoHeight}${length}${next}`;
});
preview.addEventListener('error', () => {
  details.textContent = texts.addAction.noPreview;
});
uses.addEventListener('change', () => {
  hasChosenUse = true;
});
nameInput.addEventListener('input', () => {
  suggestUse();
  update();
});
form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (addButton.disabled) return;
  const replaces = findExisting() !== undefined;
  const chosen = uses.querySelector<HTMLInputElement>(':checked')!.value;
  isBusy = true;
  update();
  try {
    await bridge.submit({
      name: nameInput.value.trim(),
      use: ACTION_USES.find((use) => use === chosen)!,
      folder: replaces ? null : folderInput.value.trim() || null,
      replaces,
      selection: picturePreview?.selection ?? null,
    });
  } finally {
    isBusy = false;
    update();
  }
});
find('cancel').addEventListener('click', () => window.close());

find('heading').textContent =
  editedAction === null
    ? texts.addAction.headingOf(characterName)
    : texts.actionSource.remakeOf(editedAction);
find('heading').title = editedAction ?? characterName;
if (editedAction !== null) {
  for (const field of document.querySelectorAll<HTMLElement>('[data-new]')) field.hidden = true;
}
find('step').hidden = !isGreenScreen;
find('next-step').hidden = !isGreenScreen;
if (editedAction !== null) find('next-step').textContent += texts.addAction.remakeNote;
find('file').textContent = file;
find('file').title = file ?? '';
const folders = new Set(actions.flatMap(({ folder }) => folder ?? []));
find('folders').replaceChildren(...[...folders].map((folder) => new Option(folder, folder)));
folderInput.placeholder = texts.common.automatic;
nameInput.value = filled?.name ?? editedAction ?? suggestedName;
folderInput.value = filled?.folder ?? '';
suggestUse();
if (filled !== null) {
  radioOf(filled.use)!.checked = true;
  hasChosenUse = true;
}
update();
nameInput.select();
if (file !== null) void showPreview();
else {
  preview.hidden = true;
  find('file').hidden = true;
  for (const id of ['pictures', 'player', 'range']) find(id).hidden = false;
  picturePreview = new PicturePreview(pictureFolders, selection, update);
  update();
  find('add-folders').addEventListener('click', async () => {
    isBusy = true;
    update();
    try {
      picturePreview?.add(await bridge.addFolders());
    } finally {
      isBusy = false;
      update();
    }
  });
}
