import path from 'node:path';
import { app, dialog, screen } from 'electron';
import { languageFor, type Language } from '../shared/language.ts';
import type { RenamedAction } from '../shared/pet-bridge.ts';
import { maxSize, originalSize, windowSize } from '../shared/pet-size.ts';
import { UNCHANGED, type Alignment } from '../shared/placement.ts';
import { AddActionWindow } from './add-action-window.ts';
import { AlignmentStore } from './alignment-store.ts';
import type { InstalledCharacter } from './character-files.ts';
import type { CharacterLibrary } from './character-library.ts';
import { EditStore } from './edit-store.ts';
import { placeBeside, resizeFromFeet } from './geometry.ts';
import { GreenScreen } from './green-screen.ts';
import { ImportError } from './import-error.ts';
import { Pet, type PetPages } from './pet.ts';
import { loadSettings, MAX_PETS, saveSettings } from './settings.ts';
import { SettingsWindow } from './settings-window.ts';
import { language, setLanguage, texts } from './texts.ts';
import { readVideoSize } from './video-size.ts';

/** All pets on the desktop, and what they share. */
export class Pets {
  readonly defaultCharacter: InstalledCharacter;
  readonly library: CharacterLibrary;
  readonly alignments: AlignmentStore;
  readonly edits: EditStore;
  readonly settingsWindow: SettingsWindow;
  readonly addActionWindow: AddActionWindow;
  readonly greenScreen: GreenScreen;
  readonly #settingsPath: string;
  readonly #pages: PetPages;
  readonly #pets = new Set<Pet>();
  /** Not on the desktop any more, but still on their way out. */
  readonly #leaving = new Set<Pet>();
  #isQuitting = false;
  #finishActionFirst = false;
  #keepActionOnGrab = false;
  #finishActionOnLeave = true;
  #changingCharacter: Promise<void> | null = null;

  constructor(
    defaultCharacter: InstalledCharacter,
    library: CharacterLibrary,
    userData: string,
    appUrl: string,
  ) {
    this.defaultCharacter = {
      ...defaultCharacter,
      get name() {
        return texts.defaultCharacter;
      },
    };
    this.library = library;
    this.alignments = new AlignmentStore(path.join(userData, 'alignments'), (character) =>
      this.greenScreen.findCrop(character),
    );
    this.edits = new EditStore(path.join(userData, 'edits'));
    this.settingsWindow = new SettingsWindow(this, `${appUrl}/settings.html`);
    this.addActionWindow = new AddActionWindow(this, `${appUrl}/add-action.html`);
    this.greenScreen = new GreenScreen(
      this,
      `${appUrl}/green-screen.html`,
      path.join(userData, 'green-screen'),
    );
    this.#settingsPath = path.join(userData, 'settings.json');
    this.#pages = {
      url: `${appUrl}/index.html`,
      flightUrl: `${appUrl}/flight.html`,
      coverUrl: `${appUrl}/cover.html`,
    };
  }

  get count(): number {
    return this.#pets.size;
  }

  /** Changes what the menu and the dialogs say. Pages follow when they are loaded. */
  setLanguage(chosen: Language): void {
    setLanguage(chosen);
    this.save();
  }

  /** Whether an action from the menu waits until the current one has ended. */
  get finishActionFirst(): boolean {
    return this.#finishActionFirst;
  }

  setFinishActionFirst(finishFirst: boolean): void {
    this.#finishActionFirst = finishFirst;
    this.save();
  }

  /** Whether the current action goes on while a pet is held or dragged. */
  get keepActionOnGrab(): boolean {
    return this.#keepActionOnGrab;
  }

  setKeepActionOnGrab(keep: boolean): void {
    this.#keepActionOnGrab = keep;
    for (const pet of this.#pets) pet.setKeepActionOnGrab(keep);
    this.save();
  }

  /** Whether a pet that leaves waits until the current action has ended. */
  get finishActionOnLeave(): boolean {
    return this.#finishActionOnLeave;
  }

  setFinishActionOnLeave(finishFirst: boolean): void {
    this.#finishActionOnLeave = finishFirst;
    this.save();
  }

  /** Shows the pets that were on the desktop the last time. */
  async start(): Promise<void> {
    const stored = loadSettings(
      this.#settingsPath,
      languageFor(app.getPreferredSystemLanguages()[0]),
    );
    setLanguage(stored.language);
    this.#finishActionFirst = stored.finishActionFirst;
    this.#keepActionOnGrab = stored.keepActionOnGrab;
    this.#finishActionOnLeave = stored.finishActionOnLeave;
    this.greenScreen.restore(stored.greenScreen);
    const pets = await Promise.all(
      stored.pets.map(async (settings) => {
        const { characterId } = settings;
        const stored = characterId === null ? null : await this.library.load(characterId);
        const character = stored ?? this.defaultCharacter;
        const { original } = await this.measure(character);
        return new Pet(this, character, settings, original);
      }),
    );
    // All of them are known before the first one can save the settings.
    for (const pet of pets) this.#pets.add(pet);
    await Promise.all(pets.map((pet) => this.#show(pet)));
    this.greenScreen.startToolUpdate();
  }

  /** All characters that a pet can have. */
  async listCharacters(): Promise<InstalledCharacter[]> {
    return [this.defaultCharacter, ...(await this.library.list())];
  }

  /** Returns null when the character is missing or damaged. */
  async findCharacter(id: string): Promise<InstalledCharacter | null> {
    return hasId(this.defaultCharacter, id) ? this.defaultCharacter : this.library.load(id);
  }

  /** Finds a pet on the desktop with this character, which is `preferred` if possible. */
  findPet(characterId: string, preferred: Pet): Pet | null {
    const candidates = [preferred, ...this.#pets];
    return candidates.find(({ character }) => hasId(character, characterId)) ?? null;
  }

  /**
   * Returns the character as its folder is now. People may move its videos to
   * other folders while the app is running.
   */
  async reread(character: InstalledCharacter): Promise<InstalledCharacter> {
    if (character === this.defaultCharacter) return character;
    return (await this.library.load(character.id)) ?? character;
  }

  /**
   * Reads the alignment of a character, and the size at which it shows at its
   * original resolution. Its first resting action decides, because the pet
   * plays it the most and actions added later do not change it.
   */
  async measure(
    character: InstalledCharacter,
  ): Promise<{ placements: Alignment['placements']; original: number | null }> {
    const { placements } = await this.alignments.load(character);
    const action = character.actions.rest[0]!;
    const video = await readVideoSize(character.videos.get(action)!);
    const { scale } = new Map(placements).get(action) ?? UNCHANGED;
    return { placements, original: video === null ? null : originalSize(video, scale) };
  }

  /** Finds the video of an action of a character that is on the desktop or in the settings. */
  findVideo(characterId: string, action: string): string | undefined {
    const onDesktop = [...this.#pets, ...this.#leaving].map((pet) => pet.character);
    for (const character of [...onDesktop, this.settingsWindow.character]) {
      const video = character?.id === characterId ? character.videos.get(action) : undefined;
      if (video !== undefined) return video;
    }
    return undefined;
  }

  /** Adds a pet next to `neighbor`, with the same size and walking setting. */
  async call(character: InstalledCharacter, neighbor: Pet): Promise<void> {
    const { original } = await this.measure(character);
    if (this.count >= MAX_PETS) return;
    const { size } = neighbor.settings;
    const display = screen.getDisplayMatching(neighbor.bounds);
    // The new character may not get as large as its neighbor.
    const shown = Math.min(size, maxSize(original, display.scaleFactor));
    const spot = placeBeside(
      resizeFromFeet(neighbor.bounds, windowSize(shown)),
      [...this.#pets].map((pet) => pet.bounds),
      display.bounds,
    );
    const { x, y } = resizeFromFeet(spot, windowSize(size));
    // Pets may have walked since they were last dropped. Remembering where all
    // of them are now keeps the new one from covering another after a restart.
    for (const pet of this.#pets) pet.rememberPosition();
    const settings = {
      ...neighbor.settings,
      position: { x, y },
      characterId: this.idToSave(character),
      mode: character.id === neighbor.character.id ? neighbor.settings.mode : null,
    };
    const pet = new Pet(this, character, settings, original);
    this.#pets.add(pet);
    this.save();
    await this.#show(pet);
  }

  /** Removes a pet for good, unless it is the last one or its alignment is still wanted. */
  dismiss(pet: Pet): void {
    if (!this.#pets.has(pet)) return;
    if (this.count <= 1 || !this.settingsWindow.closeFor(pet)) return;
    this.#pets.delete(pet);
    this.save();
    this.#leaving.add(pet);
    void pet.leave().then(() => {
      this.#leaving.delete(pet);
      pet.close();
    });
  }

  /** Closes the app when all pets have left. Asked a second time, it does not wait. */
  async quit(): Promise<void> {
    if (!this.#isQuitting) {
      // Asks about an alignment that is not saved while the pets are still there.
      if (!this.settingsWindow.close()) return;
      this.#isQuitting = true;
      await Promise.all([...this.#pets].map((pet) => pet.leave()));
    }
    app.quit();
  }

  /**
   * Shows the new version of a character on every other pet that uses it, and in
   * the settings. `changed` is the action that is new or different.
   */
  updateOthers(
    character: InstalledCharacter,
    except: Pet,
    changed: string | null = null,
  ): void {
    for (const pet of this.#pets) {
      if (pet !== except && hasId(pet.character, character.id)) pet.switchTo(character);
    }
    this.settingsWindow.showChange(character, changed);
  }

  /** Shows a changed character on `pet`, which plays `action`, and on all others that use it. */
  showChange(character: InstalledCharacter, pet: Pet, action: string | null): void {
    // The pet may have been given another character in the meantime.
    if (hasId(pet.character, character.id)) pet.switchTo(character, action);
    this.updateOthers(character, pet, action);
  }

  /** Makes every pet with this character use its changed actions from the next one on. */
  async showEdit(character: InstalledCharacter, renamed: RenamedAction | null): Promise<void> {
    const same = [...this.#pets].filter((other) => hasId(other.character, character.id));
    await Promise.all(same.map((other) => other.showEdit(character, renamed)));
    this.settingsWindow.takeOver(character);
  }

  /** Makes every pet with this character use its new weights and modes. */
  showWeights(character: InstalledCharacter): void {
    for (const pet of this.#pets) {
      if (hasId(pet.character, character.id)) pet.showWeights(character);
    }
  }

  /** Makes every pet with this character show its new alignment. */
  showAlignment(characterId: string): void {
    for (const pet of this.#pets) if (hasId(pet.character, characterId)) pet.refresh();
  }

  /** The default character is saved as null. */
  idToSave(character: InstalledCharacter): string | null {
    return character === this.defaultCharacter ? null : character.id;
  }

  save(): void {
    try {
      saveSettings(this.#settingsPath, {
        language,
        finishActionFirst: this.#finishActionFirst,
        keepActionOnGrab: this.#keepActionOnGrab,
        finishActionOnLeave: this.#finishActionOnLeave,
        greenScreen: this.greenScreen.settings,
        pets: [...this.#pets].map((pet) => pet.settings),
      });
    } catch (error) {
      console.error('Could not save the settings:', error);
    }
  }

  /**
   * Runs one change to the characters at a time and explains a failure. While
   * another change is under way, this one is skipped, or waits if `waits`.
   */
  async changeCharacter(
    failure: string,
    change: () => Promise<void>,
    waits = false,
  ): Promise<void> {
    if (this.#changingCharacter !== null && !waits) return;
    while (this.#changingCharacter !== null) await this.#changingCharacter;
    this.#changingCharacter = this.#runChange(failure, change);
    try {
      await this.#changingCharacter;
    } finally {
      this.#changingCharacter = null;
    }
  }

  async #runChange(failure: string, change: () => Promise<void>): Promise<void> {
    try {
      await change();
    } catch (error) {
      console.error('Could not change the characters:', error);
      await dialog.showMessageBox({
        type: 'error',
        title: 'desk-pet',
        message: failure,
        detail:
          error instanceof ImportError
            ? error.message
            : texts.errors.disk,
      });
    }
  }

  async #show(pet: Pet): Promise<void> {
    // Nothing is saved here: windows also close when the app or Windows shuts
    // down, and those pets have to come back at the next start.
    await pet.show(this.#pages, () => this.#pets.delete(pet));
  }
}

export function hasId(character: InstalledCharacter, id: string): boolean {
  return character.id.toLowerCase() === id.toLowerCase();
}
