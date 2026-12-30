import path from 'node:path';
import { dialog, shell, type BrowserWindow } from 'electron';
import { ACTION_USES } from '../shared/action-use.ts';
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
  MANAGE_DELETE_CHANNEL,
  MANAGE_EDIT_CHANNEL,
  MANAGE_OPEN_CHANNEL,
  MANAGE_PREVIEW_CHANNEL,
  MANAGE_REMAKE_CHANNEL,
  MANAGE_REPLACE_CHANNEL,
  MANAGE_TRY_CHANNEL,
  MANAGE_UNSAVED_CHANNEL,
  MANAGE_WEIGHT_CHANNEL,
  type ActionChanges,
  type ManagedAction,
  type ManagedCharacter,
} from '../shared/manage-bridge.ts';
import { DEFAULT_WEIGHT, readWeight } from '../shared/weight.ts';
import { nameOfCategory } from './action-categories.ts';
import type { InstalledCharacter } from './character-files.ts';
import type { Pet } from './pet.ts';
import type { Pets } from './pets.ts';
import { texts } from './texts.ts';
import { readVideoLength } from './video-size.ts';

/**
 * Lets the page of `window` list, add, change and delete the actions of a
 * character. `getPet` returns null when nothing may be changed now, and
 * `getShownPet` when the pet has another character than the page.
 */
export function handleManage(
  window: BrowserWindow,
  pets: Pets,
  getCharacter: () => InstalledCharacter,
  takeChanged: () => string | null,
  getPet: () => Pet | null,
  getShownPet: () => Pet | null,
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
      edits: [...(await pets.edits.load(character))],
      changed: takeChanged(),
    };
  });
  ipc.on(MANAGE_ADD_CHANNEL, () => void getPet()?.addAction());
  ipc.on(MANAGE_REPLACE_CHANNEL, (_event, action: unknown) => {
    if (typeof action === 'string') void getPet()?.replaceVideo(action);
  });
  ipc.on(MANAGE_REMAKE_CHANNEL, (_event, action: unknown) => {
    if (typeof action === 'string') void getPet()?.remakeAction(action);
  });
  ipc.handle(MANAGE_EDIT_CHANNEL, async (_event, action: unknown, changes: unknown) => {
    const pet = getPet();
    if (pet === null || typeof action !== 'string') return;
    await edit(pets, pet, action, readChanges(changes));
  });
  ipc.handle(MANAGE_WEIGHT_CHANNEL, (_event, action: unknown, value: unknown) => {
    const weight = readWeight(value);
    if (typeof action !== 'string' || weight === null) return false;
    return setWeight(pets, getCharacter(), action, weight);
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
    if (await confirmDelete(window, pet.character, action)) await remove(pets, pet, action);
  });
}

async function edit(
  pets: Pets,
  pet: Pet,
  action: string,
  changes: ActionChanges,
): Promise<void> {
  const { character } = pet;
  await pets.changeCharacter(
    texts.manage.editFailed,
    async () => {
      const { reference, placements } = await pets.alignments.load(character);
      const edits = await pets.edits.load(character);
      const changed = await pets.library.editAction(character.id, action, changes);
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
        pets.showChange(changed, pet, name);
      }
    },
    true,
  );
}

async function setWeight(
  pets: Pets,
  character: InstalledCharacter,
  action: string,
  weight: number,
): Promise<boolean> {
  if (character === pets.defaultCharacter) return false;
  let isSaved = false;
  await pets.changeCharacter(
    texts.manage.editFailed,
    async () => {
      pets.showWeights(await pets.library.setWeight(character.id, action, weight));
      isSaved = true;
    },
    true,
  );
  return isSaved;
}

async function remove(pets: Pets, pet: Pet, action: string): Promise<void> {
  const { id } = pet.character;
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

/** Lists the actions of a character in the order of the menu. */
export function describeActions({
  id,
  actions,
  videos,
  categories,
}: InstalledCharacter): ManagedAction[] {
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
  const { name, use, folder, contact, inPlace, direction } = (value ?? {}) as Record<string, unknown>;
  const known = ACTION_USES.find((candidate) => candidate === use);
  const seconds = readContact(contact);
  const side = readDirection(direction);
  return {
    ...(typeof name === 'string' && { name }),
    ...(known !== undefined && { use: known }),
    ...((typeof folder === 'string' || folder === null) && { folder }),
    ...(seconds !== null && { contact: seconds }),
    ...(typeof inPlace === 'boolean' && { inPlace }),
    ...(side !== null && { direction: side }),
  };
}
