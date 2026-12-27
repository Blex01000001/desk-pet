import { ADJUSTMENT_RANGES } from '../../shared/adjustment.ts';
import { ACTION_USES } from '../../shared/action-use.ts';
import { contactTime, isFlightUse, lastContact } from '../../shared/flight.ts';
import type { ActionChanges, ManageBridge, ManagedAction } from '../../shared/manage-bridge.ts';
import { videoUrl } from '../../shared/video-url.ts';

declare global {
  interface Window {
    manageBridge: ManageBridge;
  }
}

/** The uses that only the config file of a pack can give to an action. */
const PACK_USES = [
  { use: 'random', label: '隨機', detail: '待機時偶爾隨機播放，由角色包設定' },
  { use: 'other', label: '未使用', detail: '不會自動播放，只能從「播放動作」選單播放' },
] as const;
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

const useOf = (value: string) => ALL_USES.find(({ use }) => use === value)!;

function matches({ name, category, use }: ManagedAction): boolean {
  const wanted = search.value.trim().toLowerCase();
  return [name, category, useOf(use).label].some((text) => text.toLowerCase().includes(wanted));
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
    use.textContent = useOf(action.use).label;
    button.append(name, use);
    button.addEventListener('click', () => select(action));
    rows.push(button);
  }
  list.replaceChildren(...rows);
  find('count').textContent =
    shown.length === actions.length
      ? `共 ${actions.length} 個動作`
      : `找到 ${shown.length} 個，共 ${actions.length} 個動作`;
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
    if (source.kind === 'video') rows.push(['來源', source.file]);
    else {
      const { parts, rate } = source;
      const count = parts.length;
      parts.forEach(({ folder, first, last }, index) => {
        const label = count === 1 ? '來源' : `來源 ${index + 1}`;
        rows.push([label, `${folder}\n第 ${first} 張到第 ${last} 張`]);
      });
      rows.push(['速度', `每秒 ${rate} 張`]);
    }
    const frames =
      source.kind === 'video' ? source.frames : source.parts.flatMap((part) => part.frames);
    const values = ADJUSTMENT_RANGES.map(
      ({ key, label, unit }) => `${label} ${adjustment[key]} ${unit}`,
    );
    values.push(adjustment.watermarks ? '移除角落浮水印' : '不移除角落浮水印');
    if (frames.length > 0) values.push(`另有 ${frames.length} 格用自己的設定`);
    if (patches.length > 0) values.push(`修補 ${patches.length} 處`);
    rows.push(['去背', values.join('、')]);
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
    (choice) => choice.use === use || ACTION_USES.some((common) => common.use === choice.use),
  );
  useSelect.replaceChildren(...choices.map((choice) => new Option(choice.label, choice.use)));
  useSelect.value = use;
  folderInput.value = folder ?? '';
  folderInput.placeholder = folder === null ? `自動（${category}）` : '自動';
  hint.textContent = isEditable ? '' : '內建角色的動作只能查看。';
  update();
}

/** What the person changed in the form. */
function changesInForm(): ActionChanges {
  const name = nameInput.value.trim();
  const folder = folderInput.value.trim() || null;
  const use = ACTION_USES.find((choice) => choice.use === useSelect.value)?.use;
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
  find('contact-label').textContent = isStart ? '著地' : '起飛';
  find('contact-hint').textContent = isStart
    ? '拖到腳剛碰到地面的畫面，桌寵會在那一刻降到定位。按「試飛」讓桌寵用現在的時間示範一次，不用先儲存。'
    : '拖到腳剛離開地面的畫面，桌寵會從那一刻開始往上飛。按「試飛」讓桌寵用現在的時間示範一次再回來，不用先儲存。';
  const { duration } = preview;
  // The range cannot be set before the length of the video is known.
  const isKnown = Number.isFinite(duration);
  contactInput.disabled = !isEditable || isBusy || !isKnown;
  playButton.disabled = !isKnown;
  flyButton.disabled = !isKnown || isBusy;
  playButton.textContent = preview.paused ? '播放' : '暫停';
  if (!isKnown) {
    find('contact-text').textContent = '';
    return;
  }
  const seconds = contactTime(use, chosenContact ?? selected.contact, duration);
  contactInput.max = String(lastContact(use, duration));
  contactInput.value = String(seconds);
  find('contact-text').textContent = `${seconds.toFixed(2)} 秒`;
}

function update(): void {
  const changes = changesInForm();
  const isChanged = Object.keys(changes).length > 0;
  const isLocked = !isEditable || isBusy;
  for (const field of [nameInput, useSelect, folderInput]) field.disabled = isLocked;
  addButton.disabled = isLocked;
  remakeButton.disabled = isLocked;
  replaceButton.disabled = isLocked;
  deleteButton.disabled = isLocked || actions.length === 1;
  deleteButton.title = actions.length === 1 ? '角色至少要有一個動作' : '';
  undoButton.disabled = isLocked || !isChanged;
  saveButton.disabled = isLocked || !isChanged || changes.name === '';
  const losesRest = selected.use === 'idle' && restCount === 1 && changes.use !== undefined;
  find('use-detail').textContent = losesRest
    ? '這是唯一的待機動作，改掉後會改用其他動作待機。'
    : useOf(useSelect.value).detail;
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
    if (action === selected.name) details.textContent = '這支影片無法讀取。';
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
  const length = Number.isFinite(duration) ? `，${duration.toFixed(1)} 秒` : '';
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
  if (preview.hasAttribute('src')) details.textContent = '這支影片無法讀取。';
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
if (changed !== null) hint.textContent = '已更新，桌寵也換好了。';
list.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest' });
