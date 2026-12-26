import path from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, Menu, screen } from 'electron';
import {
  APPEARANCE_CHANNEL,
  MENU_CHANNEL,
  PLAY_CHANNEL,
  type Appearance,
} from '../shared/pet-bridge.ts';
import type { ActionUse } from './character-config.ts';
import { findAction, type InstalledCharacter } from './character-files.ts';
import type { CharacterLibrary } from './character-library.ts';
import { bottomRight, keepOnDisplays, resizeFromFeet, type Rect, type Size } from './geometry.ts';
import { ImportError } from './import-error.ts';
import { menuTemplate, type MenuCommands } from './menu.ts';
import { handleMouse } from './mouse.ts';
import { loadSettings, saveSettings, type Settings, type SizeName } from './settings.ts';
import { handleWalk } from './walk.ts';

const PRELOAD_PATH = path.join(__dirname, '../preload/index.cjs');

const SIZES: Readonly<Record<SizeName, Size>> = {
  small: { width: 240, height: 135 },
  medium: { width: 320, height: 180 },
  large: { width: 480, height: 270 },
};

const ACTION_USES: readonly { use: ActionUse; label: string; detail: string }[] = [
  { use: 'idle', label: '待機', detail: '平常沒做其他事時輪流播放' },
  { use: 'click', label: '點擊', detail: '目前只能從「播放動作」選單播放' },
  { use: 'drag', label: '拖曳', detail: '被拖著走時播放，會取代目前的拖曳動作' },
  { use: 'walk', label: '走路', detail: '左右走動時播放，影片裡的角色要面向右邊' },
];

/** The pet on the desktop: its window, its character and its menu. */
export class Pet {
  readonly #defaultCharacter: InstalledCharacter;
  readonly #library: CharacterLibrary;
  readonly #settingsPath: string;
  #settings: Settings;
  #character: InstalledCharacter;
  #window!: BrowserWindow;
  #changingCharacter = false;
  /** Played when the page starts the next time. */
  #firstAction: string | null = null;

  private constructor(
    defaultCharacter: InstalledCharacter,
    library: CharacterLibrary,
    settingsPath: string,
  ) {
    this.#defaultCharacter = defaultCharacter;
    this.#character = defaultCharacter;
    this.#library = library;
    this.#settingsPath = settingsPath;
    this.#settings = loadSettings(settingsPath);
  }

  static async create(
    defaultCharacter: InstalledCharacter,
    library: CharacterLibrary,
    settingsPath: string,
  ): Promise<Pet> {
    const pet = new Pet(defaultCharacter, library, settingsPath);
    const { characterId } = pet.#settings;
    if (characterId !== null) {
      pet.#character = (await library.load(characterId)) ?? defaultCharacter;
    }
    return pet;
  }

  get character(): InstalledCharacter {
    return this.#character;
  }

  async show(url: string): Promise<void> {
    const { position } = this.#settings;
    const size = this.#size;
    const bounds = position
      ? keepReachable({ ...position, ...size })
      : bottomRight(screen.getPrimaryDisplay().workArea, size);
    const window = new BrowserWindow({
      ...bounds,
      show: false,
      frame: false,
      transparent: true,
      hasShadow: false,
      resizable: false,
      maximizable: false,
      minimizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      webPreferences: {
        preload: PRELOAD_PATH,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        // The pet keeps moving while other windows cover it.
        backgroundThrottling: false,
      },
    });
    this.#window = window;
    // At fractional display scales Windows creates the window a few pixels off.
    window.setBounds(bounds);
    // Levels below 'pop-up-menu' would place the pet behind the Windows taskbar.
    window.setAlwaysOnTop(true, 'screen-saver');

    handleMouse(
      window,
      () => this.#size,
      (droppedAt) => this.#update({ position: droppedAt }),
    );
    handleWalk(
      window,
      () => this.#size,
      () => !this.#settings.walkingPaused,
    );
    ipcMain.handle(APPEARANCE_CHANNEL, (): Appearance => {
      const { id, name, actions } = this.#character;
      const firstAction = this.#firstAction;
      this.#firstAction = null;
      return { character: { id, name, actions }, firstAction };
    });
    ipcMain.handle(MENU_CHANNEL, () => this.#openMenu());

    // A display was unplugged, rearranged or rescaled.
    const returnToDisplays = (): void => {
      const { x, y } = window.getBounds();
      window.setBounds(keepReachable({ x, y, ...this.#size }));
    };
    screen.on('display-removed', returnToDisplays);
    screen.on('display-metrics-changed', returnToDisplays);
    window.once('closed', () => {
      screen.off('display-removed', returnToDisplays);
      screen.off('display-metrics-changed', returnToDisplays);
    });

    // Shown without focus, so starting the pet does not interrupt typing.
    window.once('ready-to-show', () => window.showInactive());
    await window.loadURL(url);
  }

  get #size(): Size {
    return SIZES[this.#settings.size];
  }

  #update(changes: Partial<Settings>): void {
    this.#settings = { ...this.#settings, ...changes };
    try {
      saveSettings(this.#settingsPath, this.#settings);
    } catch (error) {
      console.error('Could not save the settings:', error);
    }
  }

  /** Shows the menu and resolves when it has closed. */
  async #openMenu(): Promise<void> {
    const imported = await this.#library.list();
    const characters = [this.#defaultCharacter, ...imported];
    const commands: MenuCommands = {
      selectCharacter: (id) => {
        const character = characters.find((candidate) => candidate.id === id);
        if (character !== undefined && id !== this.#character.id) this.#switchTo(character);
      },
      importCharacter: () => void this.#importCharacter(),
      addAction: () => void this.#addAction(),
      playAction: (action) => this.#window.webContents.send(PLAY_CHANNEL, action),
      setSize: (size) => this.#resize(size),
      setWalkingPaused: (walkingPaused) => this.#update({ walkingPaused }),
      showAbout: () => void this.#showAbout(),
      quit: () => app.quit(),
    };
    const menu = Menu.buildFromTemplate(
      menuTemplate(
        {
          characters,
          characterId: this.#character.id,
          actions: [...this.#character.videos.keys()],
          size: this.#settings.size,
          walkingPaused: this.#settings.walkingPaused,
        },
        commands,
      ),
    );
    await new Promise<void>((resolve) => {
      menu.popup({ window: this.#window, callback: resolve });
    });
  }

  #switchTo(character: InstalledCharacter, firstAction: string | null = null): void {
    this.#character = character;
    this.#firstAction = firstAction;
    this.#update({
      characterId: character === this.#defaultCharacter ? null : character.id,
    });
    // Starting the page again leaves nothing of the previous character behind.
    this.#window.webContents.reload();
  }

  #resize(size: SizeName): void {
    const bounds = keepReachable(resizeFromFeet(this.#window.getBounds(), SIZES[size]));
    this.#window.setBounds(bounds);
    this.#update({ size, position: { x: bounds.x, y: bounds.y } });
  }

  async #importCharacter(): Promise<void> {
    await this.#changeCharacter('無法匯入角色包', async () => {
      const zipPath = await chooseFile('匯入角色包', { name: '角色包', extensions: ['zip'] });
      if (zipPath !== null) this.#switchTo(await this.#library.import(zipPath));
    });
  }

  /** Adds a video to the character that is showing, then plays it. */
  async #addAction(): Promise<void> {
    const character = this.#character;
    if (character === this.#defaultCharacter) {
      await dialog.showMessageBox({
        type: 'info',
        title: 'desk-pet',
        message: '內建角色不能新增動作',
        detail: '請先從「切換角色」換成匯入的角色，再新增動作。',
      });
      return;
    }
    await this.#changeCharacter('無法新增動作', async () => {
      const videoPath = await chooseFile(`新增動作到「${character.name}」`, {
        name: 'WebM 影片',
        extensions: ['webm'],
      });
      if (videoPath === null) return;
      const name = path.parse(videoPath).name;
      const existing = findAction(character, name);
      const action = existing ?? name;
      const use = await chooseUse(action, existing !== undefined);
      if (use === null) return;
      this.#switchTo(await this.#library.addAction(character.id, action, use, videoPath), action);
    });
  }

  /** Runs one change to the characters at a time and explains a failure. */
  async #changeCharacter(failure: string, change: () => Promise<void>): Promise<void> {
    if (this.#changingCharacter) return;
    this.#changingCharacter = true;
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
            : '讀取或寫入檔案時發生問題，請確認磁碟空間後再試一次。',
      });
    } finally {
      this.#changingCharacter = false;
    }
  }

  async #showAbout(): Promise<void> {
    const isDefault = this.#character === this.#defaultCharacter;
    await dialog.showMessageBox({
      type: 'info',
      title: '關於 desk-pet',
      message: `desk-pet ${app.getVersion()}`,
      detail: [
        '程式授權：MIT',
        `目前角色：${this.#character.name}`,
        `角色授權：${isDefault ? 'MIT' : '由角色作者決定'}`,
      ].join('\n'),
    });
  }
}

async function chooseFile(title: string, filter: Electron.FileFilter): Promise<string | null> {
  const { filePaths } = await dialog.showOpenDialog({
    title,
    filters: [filter],
    properties: ['openFile'],
  });
  return filePaths[0] ?? null;
}

/** Asks when to play an action. Returns null when the person cancels. */
async function chooseUse(action: string, replaces: boolean): Promise<ActionUse | null> {
  const { response } = await dialog.showMessageBox({
    type: 'question',
    title: '新增動作',
    message: `「${action}」是什麼動作？`,
    detail: [
      ...(replaces ? ['已經有同名的動作，繼續會取代它。', ''] : []),
      ...ACTION_USES.map(({ label, detail }) => `${label}：${detail}`),
    ].join('\n'),
    buttons: [...ACTION_USES.map(({ label }) => label), '取消'],
    cancelId: ACTION_USES.length,
    noLink: true,
  });
  return ACTION_USES[response]?.use ?? null;
}

function keepReachable(bounds: Rect): Rect {
  return keepOnDisplays(
    bounds,
    screen.getAllDisplays().map((display) => display.bounds),
  );
}
