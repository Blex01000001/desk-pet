import type { BrowserWindow } from 'electron';
import {
  ALIGN_OPEN_CHANNEL,
  ALIGN_SAVE_CHANNEL,
  ALIGN_UNSAVED_CHANNEL,
  type AlignSubject,
} from '../shared/align-bridge.ts';
import { readPlacement, type Alignment } from '../shared/placement.ts';
import type { AlignmentStore } from './alignment-store.ts';
import type { InstalledCharacter } from './character-files.ts';
import type { Pets } from './pets.ts';

/** Lets the page of `window` line up the actions of a character. */
export function handleAlign(
  window: BrowserWindow,
  pets: Pets,
  getCharacter: () => InstalledCharacter,
  onUnsaved: (unsaved: boolean) => void,
  onSaved: () => void,
): void {
  const { ipc } = window.webContents;
  ipc.handle(ALIGN_OPEN_CHANNEL, () => describe(pets.alignments, getCharacter()));
  ipc.handle(ALIGN_SAVE_CHANNEL, async (_event, alignment: unknown): Promise<boolean> => {
    const character = getCharacter();
    try {
      // A video that cannot be found would lose its placement.
      await pets.alignments.save(await pets.reread(character), readAlignment(alignment));
    } catch (error) {
      console.error('Could not save the alignment:', error);
      return false;
    }
    pets.showAlignment(character.id);
    onSaved();
    return true;
  });
  ipc.on(ALIGN_UNSAVED_CHANNEL, (_event, unsaved: unknown) => onUnsaved(unsaved === true));
}

async function describe(
  store: AlignmentStore,
  character: InstalledCharacter,
): Promise<AlignSubject> {
  const { reference, placements } = await store.load(character);
  const actions = [...character.videos.keys()];
  return {
    id: character.id,
    actions,
    walk: character.actions.walk,
    reference: reference ?? character.actions.rest[0] ?? actions[0]!,
    placements,
    usual: [...(await store.findUsual(character))],
  };
}

function readAlignment(value: unknown): Alignment {
  const { reference, placements } = value as Alignment;
  return {
    reference: typeof reference === 'string' ? reference : null,
    placements: placements.flatMap(([action, placement]): Alignment['placements'] => {
      const usable = readPlacement(placement);
      return typeof action === 'string' && usable !== null ? [[action, usable]] : [];
    }),
  };
}
