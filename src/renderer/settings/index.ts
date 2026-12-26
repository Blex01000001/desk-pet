import { MAX_SIZE, MIN_SIZE, SIZE_STEP } from '../../shared/pet-size.ts';
import type { SettingsBridge } from '../../shared/settings-bridge.ts';

declare global {
  interface Window {
    settingsBridge: SettingsBridge;
  }
}

const find = <T extends HTMLElement>(id: string): T => document.querySelector<T>(`#${id}`)!;
const sizeRange = find<HTMLInputElement>('size');
const sizeText = find<HTMLOutputElement>('size-text');

const bridge = window.settingsBridge;
const { characterName, size, finishActionFirst } = await bridge.getState();
document.title = `設定：${characterName}`;
find('pet-name').textContent = `這隻桌寵：${characterName}`;

function showSize(): void {
  sizeText.value = `${sizeRange.value}%`;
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

find('align').addEventListener('click', () => bridge.alignActions());

for (const radio of document.querySelectorAll<HTMLInputElement>('[name="timing"]')) {
  radio.checked = (radio.value === 'finish') === finishActionFirst;
  radio.addEventListener('change', () => bridge.setFinishActionFirst(radio.value === 'finish'));
}
