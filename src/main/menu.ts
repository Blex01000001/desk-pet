import type { MenuItemConstructorOptions } from 'electron';
import { SIZE_NAMES, type SizeName } from './settings.ts';

const SIZE_LABELS: Readonly<Record<SizeName, string>> = {
  small: '小',
  medium: '中',
  large: '大',
};

export interface MenuState {
  characters: readonly { id: string; name: string }[];
  characterId: string;
  actions: readonly string[];
  size: SizeName;
  walkingPaused: boolean;
}

export interface MenuCommands {
  selectCharacter(id: string): void;
  importCharacter(): void;
  addAction(): void;
  playAction(action: string): void;
  setSize(size: SizeName): void;
  setWalkingPaused(paused: boolean): void;
  showAbout(): void;
  quit(): void;
}

export function menuTemplate(
  state: MenuState,
  commands: MenuCommands,
): MenuItemConstructorOptions[] {
  const names = state.characters.map(({ name }) => name);
  return [
    {
      label: '切換角色',
      submenu: state.characters.map(({ id, name }) => ({
        label: plain(isRepeated(name, names) ? `${name} (${id})` : name),
        type: 'radio',
        checked: id === state.characterId,
        click: () => commands.selectCharacter(id),
      })),
    },
    { label: '匯入角色包…', click: () => commands.importCharacter() },
    { label: '新增動作…', click: () => commands.addAction() },
    { type: 'separator' },
    {
      label: '播放動作',
      submenu: state.actions.map((action) => ({
        label: plain(action),
        click: () => commands.playAction(action),
      })),
    },
    {
      label: '大小',
      submenu: SIZE_NAMES.map((size) => ({
        label: SIZE_LABELS[size],
        type: 'radio',
        checked: size === state.size,
        click: () => commands.setSize(size),
      })),
    },
    {
      label: '暫停走動',
      type: 'checkbox',
      checked: state.walkingPaused,
      click: () => commands.setWalkingPaused(!state.walkingPaused),
    },
    { type: 'separator' },
    { label: '關於', click: () => commands.showAbout() },
    { label: '結束', click: () => commands.quit() },
  ];
}

function isRepeated(name: string, names: readonly string[]): boolean {
  return names.indexOf(name) !== names.lastIndexOf(name);
}

/** Menus treat a single "&" as the mark of a shortcut key. */
function plain(label: string): string {
  return label.replaceAll('&', '&&');
}
