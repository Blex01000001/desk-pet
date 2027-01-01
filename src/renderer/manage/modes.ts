import type { ManageBridge, ManagedMode } from '../../shared/manage-bridge.ts';
import { MAX_MODES } from '../../shared/mode.ts';
import { texts } from '../texts.ts';

const find = <T extends HTMLElement>(id: string): T => document.querySelector<T>(`#${id}`)!;
const select = find<HTMLSelectElement>('mode');
const addButton = find<HTMLButtonElement>('add-mode');
const renameButton = find<HTMLButtonElement>('rename-mode');
const deleteButton = find<HTMLButtonElement>('delete-mode');
const dialog = find<HTMLDialogElement>('mode-dialog');
const form = find<HTMLFormElement>('mode-form');
const nameInput = find<HTMLInputElement>('mode-name');
const copySelect = find<HTMLSelectElement>('mode-copy');
const submitButton = find<HTMLButtonElement>('save-mode');

/** The value that stands for the normal mode. */
const NORMAL = '';

/** Lets the person choose, add, rename and delete modes. */
export class ModeChooser {
  readonly #bridge: ManageBridge;
  readonly #isEditable: boolean;
  /**
   * The page starts again after some changes to actions, and the choice should outlast
   * that. It is not kept for another pet or character, which can be in another mode.
   */
  readonly #storageKey: string;
  readonly #onChange: () => void;
  #modes: ManagedMode[];
  #isBusy = false;
  /** The mode that the dialog renames. Null while it adds one. */
  #renamed: ManagedMode | null = null;

  /** `onChange` is called when another mode is chosen, or the modes have changed. */
  constructor(
    bridge: ManageBridge,
    visit: number,
    isEditable: boolean,
    modes: ManagedMode[],
    current: string | null,
    onChange: () => void,
  ) {
    this.#bridge = bridge;
    this.#isEditable = isEditable;
    this.#modes = modes;
    this.#storageKey = `mode-${visit}`;
    this.#onChange = onChange;
    this.#show(sessionStorage.getItem(this.#storageKey) ?? current ?? NORMAL);

    select.addEventListener('input', () => this.choose(select.value));
    addButton.addEventListener('click', () => this.#openDialog(null));
    renameButton.addEventListener('click', () => this.#openDialog(this.chosen));
    deleteButton.addEventListener('click', () => {
      const { chosen } = this;
      if (chosen !== null) void this.#change(() => bridge.deleteMode(chosen.id));
    });
    find('cancel-mode').addEventListener('click', () => dialog.close());
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      void this.#submit();
    });
  }

  /** Null for the normal mode. */
  get chosen(): ManagedMode | null {
    return this.#modes.find(({ id }) => id === select.value) ?? null;
  }

  get modes(): readonly ManagedMode[] {
    return this.#modes;
  }

  /** Chooses a mode, or the normal one if `id` is null. */
  choose(id: string | null): void {
    this.#show(id ?? NORMAL);
    this.#onChange();
  }

  /** Takes over the modes after a change to an action. The chosen one stays. */
  setModes(modes: ManagedMode[]): void {
    this.#modes = modes;
    this.#show(select.value);
  }

  #show(id: string): void {
    const choices = [{ id: NORMAL, name: texts.modes.normal }, ...this.#modes];
    for (const list of [select, copySelect]) {
      list.replaceChildren(...choices.map(({ id, name }) => new Option(name, id)));
    }
    select.value = choices.some((choice) => choice.id === id) ? id : NORMAL;
    sessionStorage.setItem(this.#storageKey, select.value);
    this.#update();
  }

  #update(): void {
    const isLocked = !this.#isEditable || this.#isBusy;
    select.disabled = isLocked;
    addButton.disabled = isLocked || this.#modes.length >= MAX_MODES;
    renameButton.disabled = isLocked || this.chosen === null;
    deleteButton.disabled = isLocked || this.chosen === null;
    submitButton.disabled = this.#isBusy;
  }

  #openDialog(renamed: ManagedMode | null): void {
    this.#renamed = renamed;
    find('mode-title').textContent = renamed === null ? texts.modes.addTitle : texts.modes.renameTitle;
    submitButton.textContent = renamed === null ? texts.modes.create : texts.common.save;
    nameInput.value = renamed?.name ?? '';
    copySelect.value = select.value;
    find('mode-copy-row').hidden = renamed !== null;
    dialog.showModal();
    nameInput.select();
  }

  async #submit(): Promise<void> {
    const name = nameInput.value.trim();
    const renamed = this.#renamed;
    const isDone = await this.#change(
      () =>
        renamed === null
          ? this.#bridge.addMode(name, copySelect.value === NORMAL ? null : copySelect.value)
          : this.#bridge.renameMode(renamed.id, name),
      renamed === null,
    );
    // Otherwise the name stays, to be corrected.
    if (isDone) dialog.close();
  }

  /** Returns false when nothing was changed. */
  async #change(
    change: () => Promise<ManagedMode[] | null>,
    choosesLast = false,
  ): Promise<boolean> {
    this.#isBusy = true;
    this.#update();
    try {
      const modes = await change();
      if (modes === null) return false;
      this.#modes = modes;
      this.#show(choosesLast ? modes.at(-1)!.id : select.value);
      this.#onChange();
      return true;
    } finally {
      this.#isBusy = false;
      this.#update();
    }
  }
}
