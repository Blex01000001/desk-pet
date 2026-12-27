import { ACTION_USES } from '../../shared/action-use.ts';
import { NEW_VIDEO_URL, type AddActionBridge } from '../../shared/add-action-bridge.ts';
import type { ManagedAction } from '../../shared/manage-bridge.ts';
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
const { characterName, file, pictures, isGreenScreen, suggestedName, edited, filled, actions } =
  await bridge.getState();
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
    existing === undefined ? '' : `已經有「${existing.name}」，繼續會用這${pictures === null ? '支影片' : '組圖片'}取代它。`;
  folderInput.disabled = isBusy || existing !== undefined;
  find('folder-hint').textContent =
    existing === undefined
      ? '右鍵選單「播放動作」裡的分類。留空就由程式自動分類。'
      : `沿用原本的分類（${existing.category}）。`;
  nameInput.disabled = isBusy;
  uses.disabled = isBusy;
  if (picturePreview !== null) picturePreview.isDisabled = isBusy;
  const hasRange = pictures === null || !!picturePreview?.range;
  addButton.disabled = isBusy || !hasRange || nameInput.value.trim() === '';
  if (isGreenScreen) addButton.textContent = '下一步';
  else addButton.textContent = existing === undefined ? '新增' : '取代';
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
    details.textContent = '這支影片無法預覽。';
  }
}

for (const { use, label, detail } of ACTION_USES) {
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
  const length = Number.isFinite(duration) ? `，${duration.toFixed(1)} 秒` : '';
  const next = isGreenScreen ? '。下一步會去背' : '';
  details.textContent = `${videoWidth} × ${videoHeight}${length}${next}`;
});
preview.addEventListener('error', () => {
  details.textContent = '這支影片無法預覽。';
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
      use: ACTION_USES.find(({ use }) => use === chosen)!.use,
      folder: replaces ? null : folderInput.value.trim() || null,
      replaces,
      range: picturePreview?.range ?? null,
    });
  } finally {
    isBusy = false;
    update();
  }
});
find('cancel').addEventListener('click', () => window.close());

find('heading').textContent =
  edited === null ? `新增動作到「${characterName}」` : `重新編輯「${edited.action}」`;
find('heading').title = edited?.action ?? characterName;
if (edited !== null) {
  for (const field of document.querySelectorAll<HTMLElement>('[data-new]')) field.hidden = true;
}
find('step').hidden = !isGreenScreen;
find('next-step').hidden = !isGreenScreen;
if (edited !== null) find('next-step').textContent += '從上次的設定開始，完成後才會取代原本的動作。';
find('file').textContent = file;
find('file').title = file;
const folders = new Set(actions.flatMap(({ folder }) => folder ?? []));
find('folders').replaceChildren(...[...folders].map((folder) => new Option(folder, folder)));
folderInput.placeholder = '自動';
nameInput.value = filled?.name ?? edited?.action ?? suggestedName;
folderInput.value = filled?.folder ?? '';
suggestUse();
if (filled !== null) {
  radioOf(filled.use)!.checked = true;
  hasChosenUse = true;
}
update();
nameInput.select();
if (pictures === null) void showPreview();
else {
  preview.hidden = true;
  for (const id of ['pictures', 'player', 'range']) find(id).hidden = false;
  picturePreview = new PicturePreview(pictures, filled?.range ?? edited?.range ?? null, update);
  update();
}
