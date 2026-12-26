import type { MenuItemConstructorOptions } from 'electron';
import type { ActionCategory } from './action-categories.ts';
import { SIZE_NAMES, type SizeName } from './settings.ts';

const SIZE_LABELS: Readonly<Record<SizeName, string>> = {
  small: '小',
  medium: '中',
  large: '大',
};

export interface MenuState {
  characters: readonly { id: string; name: string }[];
  characterId: string;
  /** The default character cannot be changed. */
  isDefaultCharacter: boolean;
  petCount: number;
  maxPets: number;
  categories: readonly ActionCategory[];
  size: SizeName;
  walkingPaused: boolean;
}

export interface MenuCommands {
  selectCharacter(id: string): void;
  callAnother(characterId: string): void;
  /** Removes only this pet. */
  dismiss(): void;
  importCharacter(): void;
  addAction(): void;
  openActionFolder(): void;
  alignActions(): void;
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
  const characters = state.characters.map(({ id, name }) => ({
    id,
    label: plain(isRepeated(name, names) ? `${name} (${id})` : name),
  }));
  const isFull = state.petCount >= state.maxPets;
  return [
    {
      label: isFull ? `再叫一隻（最多 ${state.maxPets} 隻）` : '再叫一隻',
      enabled: !isFull,
      submenu: characters.map(({ id, label }) => ({
        label,
        click: () => commands.callAnother(id),
      })),
    },
    { label: '收起這隻', enabled: state.petCount > 1, click: () => commands.dismiss() },
    { type: 'separator' },
    {
      label: '切換角色',
      submenu: characters.map(({ id, label }) => ({
        label,
        type: 'radio',
        checked: id === state.characterId,
        click: () => commands.selectCharacter(id),
      })),
    },
    { label: '匯入角色包…', click: () => commands.importCharacter() },
    { label: '新增動作…', click: () => commands.addAction() },
    {
      label: '開啟動作資料夾',
      enabled: !state.isDefaultCharacter,
      click: () => commands.openActionFolder(),
    },
    { label: '對齊動作…', click: () => commands.alignActions() },
    { type: 'separator' },
    {
      label: '播放動作',
      submenu: state.categories.map(({ label, actions }) => ({
        label: plain(label),
        submenu: actions.map((action) => ({
          label: plain(action),
          click: () => commands.playAction(action),
        })),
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
