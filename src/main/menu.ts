import type { MenuItemConstructorOptions } from 'electron';
import { nameOfCategory, type ActionCategory } from './action-categories.ts';
import { texts } from './texts.ts';

export interface MenuState {
  characters: readonly { id: string; name: string }[];
  characterId: string;
  /** The default character cannot be changed. */
  isDefaultCharacter: boolean;
  petCount: number;
  maxPets: number;
  categories: readonly ActionCategory[];
  modes: readonly { id: string; name: string }[];
  /** Null for the normal mode. */
  modeId: string | null;
  walkingPaused: boolean;
}

export interface MenuCommands {
  selectCharacter(id: string): void;
  callAnother(characterId: string): void;
  /** Removes only this pet. */
  dismiss(): void;
  createCharacter(): void;
  importCharacter(): void;
  exportCharacter(): void;
  addAction(): void;
  openActionFolder(): void;
  selectMode(id: string | null): void;
  manageModes(): void;
  playAction(action: string): void;
  setWalkingPaused(paused: boolean): void;
  showSettings(): void;
  showAbout(): void;
  quit(): void;
}

export function menuTemplate(
  state: MenuState,
  commands: MenuCommands,
): MenuItemConstructorOptions[] {
  const names = state.characters.map(({ name }) => name);
  const characters = state.characters.map(({ id, name }) => ({
    id,
    label: plain(isRepeated(name, names) ? `${name} (${id})` : name),
  }));
  const isFull = state.petCount >= state.maxPets;
  return [
    {
      label: isFull ? texts.menu.callAnotherFull(state.maxPets) : texts.menu.callAnother,
      enabled: !isFull,
      submenu: characters.map(({ id, label }) => ({
        label,
        click: () => commands.callAnother(id),
      })),
    },
    { label: texts.menu.dismiss, enabled: state.petCount > 1, click: () => commands.dismiss() },
    { type: 'separator' },
    {
      label: texts.menu.switchCharacter,
      submenu: characters.map(({ id, label }) => ({
        label,
        type: 'radio',
        checked: id === state.characterId,
        click: () => commands.selectCharacter(id),
      })),
    },
    { label: texts.menu.createCharacter, click: () => commands.createCharacter() },
    { label: texts.menu.importCharacter, click: () => commands.importCharacter() },
    {
      label: texts.menu.exportCharacter,
      enabled: !state.isDefaultCharacter,
      click: () => commands.exportCharacter(),
    },
    { label: texts.menu.addAction, click: () => commands.addAction() },
    {
      label: texts.menu.openActionFolder,
      enabled: !state.isDefaultCharacter,
      click: () => commands.openActionFolder(),
    },
    { type: 'separator' },
    {
      label: texts.menu.mode,
      enabled: !state.isDefaultCharacter,
      submenu: [
        ...[{ id: null, name: texts.modes.normal }, ...state.modes].map(
          ({ id, name }): MenuItemConstructorOptions => ({
            label: plain(name),
            type: 'radio',
            checked: id === state.modeId,
            click: () => commands.selectMode(id),
          }),
        ),
        { type: 'separator' },
        { label: texts.menu.manageModes, click: () => commands.manageModes() },
      ],
    },
    {
      label: texts.menu.playAction,
      submenu: state.categories.map(({ actions, ...category }) => ({
        label: plain(nameOfCategory(category)),
        submenu: actions.map((action) => ({
          label: plain(action),
          click: () => commands.playAction(action),
        })),
      })),
    },
    {
      label: texts.menu.pauseWalking,
      type: 'checkbox',
      checked: state.walkingPaused,
      click: () => commands.setWalkingPaused(!state.walkingPaused),
    },
    { label: texts.menu.settings, click: () => commands.showSettings() },
    { type: 'separator' },
    { label: texts.menu.about, click: () => commands.showAbout() },
    { label: texts.menu.quit, click: () => commands.quit() },
  ];
}

function isRepeated(name: string, names: readonly string[]): boolean {
  return names.indexOf(name) !== names.lastIndexOf(name);
}

/** Menus treat a single "&" as the mark of a shortcut key. */
function plain(label: string): string {
  return label.replaceAll('&', '&&');
}
