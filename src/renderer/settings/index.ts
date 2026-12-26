import { MAX_SIZE, MIN_SIZE, SIZE_STEP } from '../../shared/pet-size.ts';
import type { SettingsBridge, ToolState } from '../../shared/settings-bridge.ts';

declare global {
  interface Window {
    settingsBridge: SettingsBridge;
  }
}

const find = <T extends HTMLElement>(id: string): T => document.querySelector<T>(`#${id}`)!;
const sizeRange = find<HTMLInputElement>('size-range');
const sizeText = find<HTMLOutputElement>('size-text');
const links = [...document.querySelectorAll<HTMLAnchorElement>('nav a')];
const sections = [...document.querySelectorAll<HTMLElement>('[data-section]')];

const bridge = window.settingsBridge;
const { characterName, size, finishActionFirst, keepActionOnGrab, tool } = await bridge.getState();
document.title = `設定：${characterName}`;
find('pet-name').textContent = characterName;
find('pet-name').title = characterName;

/** The address names the section, so it stays open when the page starts again. */
function showSection(): void {
  const link = links.find(({ hash }) => hash === location.hash) ?? links[0]!;
  for (const other of links) other.toggleAttribute('aria-current', other === link);
  for (const section of sections) section.hidden = `#${section.dataset.section}` !== link.hash;
  if (link.hash === '#align') {
    // Runs once. It reads every video, so not before someone wants to see it.
    import('../align/index.ts').catch((error: unknown) => {
      console.error('Could not start the alignment:', error);
    });
  }
}

function showSize(): void {
  sizeText.value = `${sizeRange.value}%`;
}

/** Selects one of the two choices in a group, and tells when the other is chosen. */
function setUpChoice(name: string, keeps: boolean, onChange: (keeps: boolean) => void): void {
  for (const radio of document.querySelectorAll<HTMLInputElement>(`[name="${name}"]`)) {
    radio.checked = (radio.value === 'keep') === keeps;
    radio.addEventListener('change', () => onChange(radio.value === 'keep'));
  }
}

function showTool({ folder, problem }: ToolState): void {
  find('tool-folder').textContent = folder ?? '還沒選擇';
  find('tool-folder').title = folder ?? '';
  find('tool-problem').textContent = problem;
  find('tool-problem').hidden = problem === null;
}

Object.assign(sizeRange, { min: MIN_SIZE, max: MAX_SIZE, step: SIZE_STEP });
sizeRange.valueAsNumber = size;
showSize();
sizeRange.addEventListener('input', () => {
  showSize();
  bridge.setSize(sizeRange.valueAsNumber, false);
});
// Follows the last input, when the slider is released.
sizeRange.addEventListener('change', () => bridge.setSize(sizeRange.valueAsNumber, true));

setUpChoice('menu', finishActionFirst, (keeps) => bridge.setFinishActionFirst(keeps));
setUpChoice('grab', keepActionOnGrab, (keeps) => bridge.setKeepActionOnGrab(keeps));

showTool(tool);
find('choose-tool').addEventListener('click', async () => showTool(await bridge.chooseTool()));

showSection();
window.addEventListener('hashchange', showSection);
