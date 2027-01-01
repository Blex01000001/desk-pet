import { LANGUAGE_NAMES, readLanguage } from '../../shared/language.ts';
import { MIN_SIZE, SIZE_STEP } from '../../shared/pet-size.ts';
import type { ListedCharacter, SettingsBridge, ShownSize, ToolState } from '../../shared/settings-bridge.ts';
import { language, texts } from '../texts.ts';

declare global {
  interface Window {
    settingsBridge: SettingsBridge;
  }
}

const find = <T extends HTMLElement>(id: string): T => document.querySelector<T>(`#${id}`)!;
const sizeRange = find<HTMLInputElement>('size-range');
const sizeText = find<HTMLOutputElement>('size-text');
/** One for each section that shows the actions of a character. */
const characterSelects = document.querySelectorAll<HTMLSelectElement>('.character select');
const links = [...document.querySelectorAll<HTMLAnchorElement>('nav a')];
const sections = [...document.querySelectorAll<HTMLElement>('[data-section]')];

const bridge = window.settingsBridge;
let isAlignOpen = false;
/** Whether the actions have changed since the alignment read them. */
let isAlignOutdated = false;
let maxSize = MIN_SIZE;
Object.assign(sizeRange, { min: MIN_SIZE, step: SIZE_STEP });
bridge.onSizeChanged(showSize);
const {
  petName,
  characters,
  characterId,
  finishActionFirst,
  keepActionOnGrab,
  finishActionOnLeave,
  tool,
  ...shown
} = await bridge.getState();
showSize(shown);
document.title = texts.settings.titleOf(petName);
find('pet-name').textContent = petName;
find('pet-name').title = petName;
showCharacters(characters);

/** The address names the section, so it stays open when the page starts again. */
function showSection(): void {
  const link = links.find(({ hash }) => hash === location.hash) ?? links[0]!;
  for (const other of links) other.toggleAttribute('aria-current', other === link);
  for (const section of sections) section.hidden = `#${section.dataset.section}` !== link.hash;
  if (link.hash === '#manage') {
    import('../manage/index.ts').catch((error: unknown) => {
      console.error('Could not show the actions:', error);
    });
  }
  if (link.hash === '#align') {
    if (isAlignOutdated) {
      location.reload();
      return;
    }
    isAlignOpen = true;
    // Runs once. It reads every video, so not before someone wants to see it.
    import('../align/index.ts').catch((error: unknown) => {
      console.error('Could not start the alignment:', error);
    });
  }
}

function showCharacters(characters: ListedCharacter[]): void {
  for (const select of characterSelects) {
    const shown = [...select.options].map(({ value, text }) => ({ id: value, name: text }));
    // The list may be open right now.
    if (JSON.stringify(shown) === JSON.stringify(characters)) continue;
    select.replaceChildren(...characters.map(({ id, name }) => new Option(name, id)));
    select.value = characterId;
  }
}

function showSize(shown: ShownSize): void {
  maxSize = shown.maxSize;
  // The largest size lies between two steps, so the last step stands for it.
  const lastStep = Math.ceil(maxSize / SIZE_STEP) * SIZE_STEP;
  sizeRange.max = String(lastStep);
  sizeRange.valueAsNumber = shown.size >= maxSize ? lastStep : shown.size;
  showPercent(shown.size);
}

function showPercent(size: number): void {
  sizeText.value = `${Math.round(size)}%${size >= maxSize ? texts.settings.size.largest : ''}`;
}

/** The size that the slider stands at. */
function chosenSize(): number {
  return Math.min(sizeRange.valueAsNumber, maxSize);
}

/** Selects one of the two choices in a group, and tells when the other is chosen. */
function setUpChoice(name: string, keeps: boolean, onChange: (keeps: boolean) => void): void {
  for (const radio of document.querySelectorAll<HTMLInputElement>(`[name="${name}"]`)) {
    radio.checked = (radio.value === 'keep') === keeps;
    radio.addEventListener('change', () => onChange(radio.value === 'keep'));
  }
}

function addLanguages(): void {
  for (const [value, name] of Object.entries(LANGUAGE_NAMES)) {
    const row = document.createElement('label');
    const radio = Object.assign(document.createElement('input'), {
      type: 'radio',
      name: 'language',
      value,
      checked: value === language,
    });
    row.lang = value;
    row.append(radio, ` ${name}`);
    radio.addEventListener('change', async () => {
      if (await bridge.setLanguage(readLanguage(value)!)) return;
      find('languages').querySelector<HTMLInputElement>(`[value="${language}"]`)!.checked = true;
    });
    find('languages').append(row);
  }
}

function showTool({ folder, problem }: ToolState): void {
  find('tool-folder').textContent = folder ?? texts.common.nothingChosen;
  find('tool-folder').title = folder ?? '';
  find('tool-problem').textContent = problem;
  find('tool-problem').hidden = problem === null;
}

sizeRange.addEventListener('input', () => {
  showPercent(chosenSize());
  bridge.setSize(chosenSize(), false);
});
// Follows the last input, when the slider is released.
sizeRange.addEventListener('change', () => bridge.setSize(chosenSize(), true));

setUpChoice('menu', finishActionFirst, (keeps) => bridge.setFinishActionFirst(keeps));
setUpChoice('grab', keepActionOnGrab, (keeps) => bridge.setKeepActionOnGrab(keeps));
setUpChoice('leave', finishActionOnLeave, (keeps) => bridge.setFinishActionOnLeave(keeps));

for (const select of characterSelects) {
  select.addEventListener('input', async () => {
    if (!(await bridge.chooseCharacter(select.value))) select.value = characterId;
  });
}
// The menu of a pet can add characters in the meantime.
window.addEventListener('focus', async () => showCharacters(await bridge.getCharacters()));

showTool(tool);
addLanguages();
find('choose-tool').addEventListener('click', async () => showTool(await bridge.chooseTool()));

showSection();
window.addEventListener('actions-changed', () => {
  isAlignOutdated = isAlignOpen;
});
window.addEventListener('hashchange', showSection);
