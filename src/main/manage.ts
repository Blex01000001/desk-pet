import path from 'node:path';
import { dialog, shell, type BrowserWindow } from 'electron';
import { ACTION_USES, MODE_USES } from '../shared/action-use.ts';
import type { CharacterActions } from '../shared/character.ts';
import {
  DEFAULT_DIRECTION,
  isFlightUse,
  readContact,
  readDirection,
  readFlight,
} from '../shared/flight.ts';
import {
  MANAGE_ADD_CHANNEL,
  MANAGE_ADD_MODE_CHANNEL,
  MANAGE_DELETE_CHANNEL,
  MANAGE_DELETE_MODE_CHANNEL,
  MANAGE_EDIT_CHANNEL,
  MANAGE_ON_DESKTOP_CHANNEL,
  MANAGE_OPEN_CHANNEL,
  MANAGE_PREVIEW_CHANNEL,
  MANAGE_REMAKE_CHANNEL,
  MANAGE_RENAME_MODE_CHANNEL,
  MANAGE_REPLACE_CHANNEL,
  MANAGE_TRY_CHANNEL,
  MANAGE_UNSAVED_CHANNEL,
  MANAGE_WEIGHT_CHANNEL,
  type ActionChanges,
  type ManagedAction,
  type ManagedCharacter,
  type ManagedMode,
  type ModeChanges,
} from '../shared/manage-bridge.ts';
import { DEFAULT_WEIGHT, readWeight } from '../shared/weight.ts';
import { nameOfCategory } from './action-categories.ts';
import { readableName, type ConfigMode } from './character-config.ts';
import type { InstalledCharacter } from './character-files.ts';
import type { Pet } from './pet.ts';
import type { Pets } from './pets.ts';
import { texts } from './texts.ts';
import { readVideoLength } from './video-size.ts';

/**
 * Lets the page of `window` list, add, change and delete the actions of a
 * character. `getPet` returns the pet that plays a changed action if it has the
 * character, or null when nothing may be changed now. `getShownPet` returns a pet
 * with the character, or null when there is none.
 */
export function handleManage(
  window: BrowserWindow,
  pets: Pets,
  getCharacter: () => InstalledCharacter,
  takeChanged: () => string | null,
  getPet: () => Pet | null,
  getShownPet: () => Pet | null,
  getVisit: () => number,
  onUnsaved: (action: string | null) => void,
): void {
  const { ipc } = window.webContents;
  ipc.handle(MANAGE_OPEN_CHANNEL, async (): Promise<ManagedCharacter> => {
    // Its videos may have been moved to other folders.
    const character = await pets.reread(getCharacter());
    return {
      id: character.id,
      isEditable: character !== pets.defaultCharacter,
      actions: await Promise.all(
        describeActions(character).map(async (action) => ({
          ...action,
          seconds: await readVideoLength(character.videos.get(action.name)!),
        })),
      ),
      modes: describeModes(character),
      isOnDesktop: getShownPet() !== null,
      mode: getShownPet()?.mode?.id ?? null,
      visit: getVisit(),
      edits: [...(await pets.edits.load(character))],
      changed: takeChanged(),
    };
  });
  ipc.handle(MANAGE_ON_DESKTOP_CHANNEL, () => getShownPet() !== null);
  ipc.on(MANAGE_ADD_CHANNEL, () => void getPet()?.addAction(getCharacter()));
  ipc.on(MANAGE_REPLACE_CHANNEL, (_event, action: unknown) => {
    if (typeof action === 'string') void getPet()?.replaceVideo(action, getCharacter());
  });
  ipc.on(MANAGE_REMAKE_CHANNEL, (_event, action: unknown) => {
    if (typeof action === 'string') void getPet()?.remakeAction(action, getCharacter());
  });
  ipc.handle(MANAGE_EDIT_CHANNEL, async (_event, action: unknown, changes: unknown) => {
    if (getPet() === null || typeof action !== 'string') return false;
    return edit(pets, getCharacter(), action, readChanges(changes));
  });
  ipc.handle(MANAGE_WEIGHT_CHANNEL, async (_event, action: unknown, value: unknown, mode: unknown) => {
    const weight = readWeight(value);
    if (typeof action !== 'string' || weight === null || !isModeOrNull(mode)) return false;
    const { id } = getCharacter();
    const change = () => pets.library.setWeight(id, action, weight, mode);
    return (await changeQuietly(pets, getCharacter(), texts.manage.editFailed, change)) !== null;
  });
  const changeModes = async (
    change: (id: string) => Promise<InstalledCharacter>,
  ): Promise<ManagedMode[] | null> => {
    const character = getCharacter();
    const { failed } = texts.modes;
    const changed = await changeQuietly(pets, character, failed, () => change(character.id));
    return changed && describeModes(changed);
  };
  ipc.handle(MANAGE_ADD_MODE_CHANNEL, (_event, name: unknown, copied: unknown) => {
    if (typeof name !== 'string' || !isModeOrNull(copied)) return null;
    return changeModes((id) => pets.library.addMode(id, name, copied));
  });
  ipc.handle(MANAGE_RENAME_MODE_CHANNEL, (_event, mode: unknown, name: unknown) => {
    if (typeof mode !== 'string' || typeof name !== 'string') return null;
    return changeModes((id) => pets.library.renameMode(id, mode, name));
  });
  ipc.handle(MANAGE_DELETE_MODE_CHANNEL, async (_event, mode: unknown) => {
    // The modes may have changed since the page was opened.
    const { modes } = await pets.reread(getCharacter());
    const found = modes.find(({ id }) => id === mode);
    if (found === undefined || !(await confirmDeleteMode(window, found.name))) return null;
    return changeModes((id) => pets.library.deleteMode(id, found.id));
  });
  ipc.on(MANAGE_PREVIEW_CHANNEL, (_event, use: unknown, action: unknown) => {
    const flight = readFlight(action);
    if (isFlightUse(use) && flight !== null) getShownPet()?.previewFlight(use, flight);
  });
  ipc.on(MANAGE_TRY_CHANNEL, (_event, action: unknown, walks: unknown) => {
    if (typeof action === 'string') getShownPet()?.tryAction(action, walks === true);
  });
  ipc.on(MANAGE_UNSAVED_CHANNEL, (_event, action: unknown) =>
    onUnsaved(typeof action === 'string' ? action : null),
  );
  ipc.handle(MANAGE_DELETE_CHANNEL, async (_event, action: unknown) => {
    const pet = getPet();
    if (pet === null || typeof action !== 'string') return;
    const character = await pets.reread(getCharacter());
    if (await confirmDelete(window, character, action)) {
      await remove(pets, pet, character.id, action);
    }
  });
}

/** Returns false when nothing was changed. */
async function edit(
  pets: Pets,
  shown: InstalledCharacter,
  action: string,
  changes: ActionChanges,
): Promise<boolean> {
  let isSaved = false;
  await pets.changeCharacter(
    texts.manage.editFailed,
    async () => {
      const character = await pets.reread(shown);
      const { reference, placements } = await pets.alignments.load(character);
      const edits = await pets.edits.load(character);
      const changed = await pets.library.editAction(character.id, action, changes);
      isSaved = true;
      const name = changes.name ?? action;
      try {
        if (name !== action) {
          const renamed = (other: string): string => (other === action ? name : other);
          await pets.alignments.save(changed, {
            reference: reference === null ? null : renamed(reference),
            placements: placements.map(([other, placement]) => [renamed(other), placement]),
          });
          await pets.edits.save(
            changed,
            new Map([...edits].map(([other, edit]) => [renamed(other), edit])),
          );
        }
      } finally {
        const renamed = name === action ? null : { from: action, to: name };
        await pets.showEdit(changed, renamed);
      }
    },
    true,
  );
  return isSaved;
}

/**
 * Makes a change that does not interrupt the pets. Returns the changed character,
 * or null when that failed.
 */
async function changeQuietly(
  pets: Pets,
  character: InstalledCharacter,
  failure: string,
  change: () => Promise<InstalledCharacter>,
): Promise<InstalledCharacter | null> {
  if (character === pets.defaultCharacter) return null;
  let changed: InstalledCharacter | null = null;
  await pets.changeCharacter(
    failure,
    async () => {
      changed = await change();
      pets.showWeights(changed);
    },
    true,
  );
  return changed;
}

function isModeOrNull(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

async function remove(pets: Pets, pet: Pet, id: string, action: string): Promise<void> {
  await pets.changeCharacter(
    texts.manage.deleteFailed,
    async () => {
      const changed = await pets.library.deleteAction(id, action, (video) =>
        shell.trashItem(video),
      );
      pets.showChange(changed, pet, null);
    },
    true,
  );
}

async function confirmDelete(
  window: BrowserWindow,
  { name, actions }: InstalledCharacter,
  action: string,
): Promise<boolean> {
  const isOnlyRest = actions.rest.length === 1 && actions.rest[0] === action;
  const { response } = await dialog.showMessageBox(window, {
    type: 'warning',
    title: texts.manage.deleteTitle,
    message: texts.manage.confirmDelete(name, action),
    detail: [
      texts.manage.deleteDetail,
      ...(isOnlyRest ? [texts.manage.deleteLastRest] : []),
    ].join('\n'),
    buttons: [texts.common.delete, texts.common.cancel],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  });
  return response === 0;
}

async function confirmDeleteMode(window: BrowserWindow, mode: string): Promise<boolean> {
  const { response } = await dialog.showMessageBox(window, {
    type: 'warning',
    title: texts.modes.deleteTitle,
    message: texts.modes.confirmDelete(mode),
    detail: texts.modes.deleteDetail,
    buttons: [texts.common.delete, texts.common.cancel],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  });
  return response === 0;
}

export function describeModes(character: InstalledCharacter): ManagedMode[] {
  return character.modes.map(({ id, name, actions, categories, own }) => ({
    id,
    name,
    actions: describeActions({ ...character, actions, categories }, own),
  }));
}

/** Lists the actions of a character in the order of the menu. `own` is what its mode sets. */
export function describeActions(
  { id, actions, videos, categories }: InstalledCharacter,
  own?: ConfigMode,
): ManagedAction[] {
  const ownWeights = new Map(own?.weights);
  const ownUses = new Map(own?.uses);
  const ownCategories = new Map(own?.categories);
  return categories.flatMap(({ actions: names, ...category }) =>
    names.map((name) => {
      const folder = path.basename(path.dirname(videos.get(name)!));
      const flight = [...actions.start, ...actions.end].find((entry) => entry.name === name);
      const use = useOf(actions, name);
      return {
        name,
        use,
        category: nameOfCategory(category),
        folder: folder === `${id}-animation` ? null : folder,
        contact: flight?.contact ?? null,
        inPlace: flight?.inPlace ?? false,
        direction: flight?.direction ?? DEFAULT_DIRECTION,
        weight: weightOf(actions, name, use),
        own: {
          weight: ownWeights.has(name),
          use: ownUses.get(name) ?? null,
          category: ownCategories.get(name) ?? null,
        },
      };
    }),
  );
}

function useOf(actions: CharacterActions, name: string): ManagedAction['use'] {
  if (name === actions.drag) return 'drag';
  if (actions.click.includes(name)) return 'click';
  if (actions.walk.includes(name)) return 'walk';
  if (actions.start.some((start) => start.name === name)) return 'start';
  if (actions.end.some((end) => end.name === name)) return 'end';
  if (actions.rest.includes(name)) return 'idle';
  return actions.random.some((action) => action.name === name) ? 'random' : 'other';
}

function weightOf(
  { random, weights }: CharacterActions,
  name: string,
  use: ManagedAction['use'],
): number | null {
  // Only one action is played for dragging, and none for no use.
  if (use === 'drag' || use === 'other') return null;
  if (use === 'random') return random.find((action) => action.name === name)!.weight;
  return new Map(weights).get(name) ?? DEFAULT_WEIGHT;
}

function readChanges(value: unknown): ActionChanges {
  const { name, use, folder, contact, inPlace, direction, mode } = (value ?? {}) as Record<string, unknown>;
  const known = ACTION_USES.find((candidate) => candidate === use);
  const seconds = readContact(contact);
  const side = readDirection(direction);
  const inMode = readModeChanges(mode);
  return {
    ...(typeof name === 'string' && { name }),
    ...(known !== undefined && { use: known }),
    ...((typeof folder === 'string' || folder === null) && { folder }),
    ...(seconds !== null && { contact: seconds }),
    ...(typeof inPlace === 'boolean' && { inPlace }),
    ...(side !== null && { direction: side }),
    ...(inMode !== null && { mode: inMode }),
  };
}

function readModeChanges(value: unknown): ModeChanges | null {
  const { id, weight, use, category } = (value ?? {}) as Record<string, unknown>;
  if (typeof id !== 'string') return null;
  const known = MODE_USES.find((candidate) => candidate === use);
  const label = readableName(category);
  return {
    id,
    ...(weight === null && { weight }),
    ...((known !== undefined || use === null) && { use: known ?? null }),
    ...((label !== null || category === null) && { category: label }),
  };
}
