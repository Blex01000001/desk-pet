import { Adjuster } from './adjuster.ts';
import type { GreenScreenBridge, GreenScreenView } from '../../shared/green-screen-bridge.ts';

declare global {
  interface Window {
    greenScreenBridge: GreenScreenBridge;
  }
}

const find = <T extends HTMLElement>(id: string): T => document.querySelector<T>(`#${id}`)!;
const form = find<HTMLFormElement>('form');
const nameInput = find<HTMLInputElement>('name');
const known = find<HTMLSelectElement>('known');
const startButton = find<HTMLButtonElement>('start');
const progress = find<HTMLProgressElement>('progress');

const STAGES = {
  start: '準備中…',
  measure: '量角色的大小和位置…',
  convert: '去背中…',
  save: '儲存中…',
};

const bridge = window.greenScreenBridge;
const adjuster = new Adjuster(bridge);
let asksForName = false;
let hasVideo = false;

const isSame = (): boolean =>
  !asksForName && form.querySelector<HTMLInputElement>('[name="way"]:checked')!.value === 'same';

function updateForm(): void {
  const same = isSame();
  known.disabled = !same;
  find('video-field').hidden = same;
  startButton.disabled = same
    ? known.value === ''
    : !hasVideo || (asksForName && nameInput.value.trim() === '');
}

function show(view: GreenScreenView): void {
  const isWorking = view.kind === 'working';
  const isAdjusting = view.kind === 'adjust';
  form.hidden = isWorking || isAdjusting;
  find('adjust').hidden = !isAdjusting;
  find('working').hidden = !isWorking;
  if (isWorking) {
    find('stage').textContent = STAGES[view.stage];
    find('working-file').textContent = view.file;
    // Without a value the bar only shows that something is going on.
    if (view.fraction === null) progress.removeAttribute('value');
    else progress.value = view.fraction;
    return;
  }
  if (isAdjusting) {
    adjuster.show(view);
    return;
  }
  asksForName = view.kind === 'create';
  find('name-field').hidden = !asksForName;
  find('ways').hidden = view.kind === 'create' || view.known.length === 0;
  find('heading').textContent =
    view.kind === 'create' ? '新增角色' : `去背工具還不認識「${view.characterName}」`;
  if (view.kind === 'measure') {
    const chosen = known.value;
    known.replaceChildren(...view.known.map((name) => new Option(name)));
    if (view.known.includes(chosen)) known.value = chosen;
  }
  updateForm();
  if (asksForName) nameInput.focus();
}

form.addEventListener('input', updateForm);
form.addEventListener('submit', (event) => {
  event.preventDefault();
  if (startButton.disabled) return;
  bridge.submit({ name: nameInput.value, sameAs: isSame() ? known.value : null });
});
find('choose').addEventListener('click', async () => {
  const file = await bridge.chooseVideo();
  if (file === null) return;
  hasVideo = true;
  find('file').textContent = file;
  find('file').title = file;
  updateForm();
});
for (const button of document.querySelectorAll('.cancel')) {
  button.addEventListener('click', () => window.close());
}

bridge.onView(show);
show(await bridge.getView());
