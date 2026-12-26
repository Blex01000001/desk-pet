// Uses the pet's menu the way a person would. Menus and dialogs of the system
// cannot be clicked from here, so they are replaced by ones that record what
// they were asked to show and answer at once.
const assert = require('node:assert/strict');
const { readdirSync, readFileSync } = require('node:fs');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { app, BrowserWindow, dialog, Menu } = require('electron');

const directory = process.env.DESK_PET_TEST_DIRECTORY;
const profile = path.join(directory, 'profile');

let openMenu = null;
Menu.prototype.popup = function popup({ callback }) {
  openMenu = { menu: this, close: callback };
};
const messages = [];
let answer = 0;
dialog.showMessageBox = async (options) => {
  messages.push(options);
  return { response: answer };
};
let fileToOpen;
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [fileToOpen] });

async function until(description, check) {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const result = await check();
    if (result) return result;
    await delay(50);
  }
  throw new Error(`Timed out waiting until ${description}.`);
}

const pet = () => BrowserWindow.getAllWindows()[0];
const inPage = (code) => pet().webContents.executeJavaScript(code);
const isReady = () => pet()?.getTitle() === 'desk-pet ready';
const settings = () => JSON.parse(readFileSync(path.join(profile, 'settings.json'), 'utf8'));

function rightClick(fractionX, fractionY) {
  const { width, height } = pet().getContentBounds();
  const point = { x: Math.round(width * fractionX), y: Math.round(height * fractionY) };
  for (const type of ['mouseDown', 'mouseUp']) {
    pet().webContents.sendInputEvent({ type, button: 'right', clickCount: 1, ...point });
  }
}

/** Opens the menu on the pet and reads it. */
async function readMenu() {
  openMenu = null;
  rightClick(0.5, 0.7);
  const { menu } = await until('the menu opens', () => openMenu);
  return menu;
}

/** Opens the menu, chooses the item at the end of `labels` and closes it. */
async function choose(...labels) {
  let items = (await readMenu()).items;
  let item;
  for (const label of labels) {
    item = items.find((candidate) => candidate.label === label);
    assert.ok(item, `The menu has no "${label}".`);
    items = item.submenu?.items ?? [];
  }
  item.click();
  openMenu.close();
}

const labelsOf = (menu, label) =>
  menu.items.find((item) => item.label === label).submenu.items.map((item) => item.label);
const checkedIn = (menu, label) =>
  menu.items
    .find((item) => item.label === label)
    .submenu.items.filter((item) => item.checked)
    .map((item) => item.label);

/** Runs `action` and waits for the page to start again with a character. */
async function switching(action) {
  await inPage('window.isOldPage = true');
  await action();
  await until('the new character shows', () =>
    inPage(`!window.isOldPage && document.title === 'desk-pet ready'`),
  );
}

const steps = {
  'the menu only opens on the pet itself': async () => {
    rightClick(0.05, 0.1);
    await delay(500);
    assert.equal(openMenu, null);
    const menu = await readMenu();
    assert.deepEqual(
      menu.items.filter((item) => item.type !== 'separator').map((item) => item.label),
      ['切換角色', '匯入角色包…', '新增動作…', '播放動作', '大小', '暫停走動', '關於', '結束'],
    );
    assert.deepEqual(labelsOf(menu, '切換角色'), ['史萊姆']);
    openMenu.close();
  },
  'the size changes around the feet': async () => {
    const before = pet().getBounds();
    await choose('大小', '大');
    const after = pet().getBounds();
    assert.deepEqual([after.width, after.height], [480, 270]);
    assert.equal(after.y + after.height, before.y + before.height);
    await until('the picture has the new size', () =>
      inPage(`document.querySelector('#pet').height === Math.round(270 * devicePixelRatio)`),
    );
    assert.deepEqual(checkedIn(await readMenu(), '大小'), ['大']);
    openMenu.close();
    assert.equal(settings().size, 'large');
  },
  'walking can be paused': async () => {
    await choose('暫停走動');
    assert.equal(settings().walkingPaused, true);
    assert.deepEqual(await inPage('petBridge.startWalk()'), { left: 0, right: 0 });
    await choose('暫停走動');
    assert.equal(settings().walkingPaused, false);
    const room = await inPage('petBridge.startWalk()');
    assert.ok(room.left + room.right > 0);
  },
  'an action plays on request': async () => {
    // Nothing else in this test loads the drag animation.
    await inPage(`{
      const { fetch } = window;
      window.fetched = [];
      window.fetch = (url) => (window.fetched.push(url), fetch(url));
    } undefined`);
    await choose('播放動作', 'drag');
    await until('the video is loaded', () =>
      inPage(`window.fetched.includes('characters/slime/drag.webm')`),
    );
  },
  'about shows the license of the character': async () => {
    await choose('關於');
    assert.match(messages.pop().detail, /史萊姆\n角色授權：MIT/);
  },
  'a refused pack changes nothing': async () => {
    fileToOpen = path.join(directory, 'bad.zip');
    await choose('匯入角色包…');
    const message = await until('the reason is shown', () => messages.pop());
    assert.match(message.detail, /找不到設定檔/);
    assert.equal(settings().characterId, null);
  },
  'an imported character shows at once': async () => {
    fileToOpen = path.join(directory, 'good.zip');
    await switching(() => choose('匯入角色包…'));
    assert.equal(settings().characterId, 'tester');
    const menu = await readMenu();
    assert.deepEqual(checkedIn(menu, '切換角色'), ['Salt && Pepper']);
    assert.deepEqual(labelsOf(menu, '播放動作').sort(), ['jump', 'stand']);
    openMenu.close();
    await choose('關於');
    assert.match(messages.pop().detail, /Salt & Pepper\n角色授權：由角色作者決定/);
  },
  'the character that is showing can be updated': async () => {
    await switching(() => choose('匯入角色包…'));
    assert.deepEqual(messages, []);
    assert.deepEqual(readdirSync(path.join(profile, 'characters')), ['tester']);
  },
  'an added action plays at once and is kept': async () => {
    fileToOpen = path.join(directory, 'tea time.webm');
    // The video is requested by the page that starts after the change.
    const requested = [];
    pet().webContents.session.webRequest.onBeforeRequest((details, allow) => {
      requested.push(decodeURIComponent(new URL(details.url).pathname));
      allow({});
    });
    await switching(() => choose('新增動作…'));
    const question = messages.pop();
    assert.match(question.message, /tea time/);
    assert.deepEqual(question.buttons, ['待機', '點擊', '拖曳', '走路', '取消']);
    assert.equal(
      requested.find((name) => name.endsWith('.webm')),
      '/characters/tester/tea time.webm',
    );
    pet().webContents.session.webRequest.onBeforeRequest(null);
    assert.deepEqual(labelsOf(await readMenu(), '播放動作').sort(), ['jump', 'stand', 'tea time']);
    openMenu.close();
    const { actions } = (await inPage('petBridge.getAppearance()')).character;
    assert.deepEqual(actions.rest, ['stand', 'tea time']);
  },
  'cancelling adds nothing': async () => {
    fileToOpen = path.join(directory, 'TEA TIME.webm');
    answer = 4;
    await choose('新增動作…');
    const question = await until('the use is asked', () => messages.pop());
    answer = 0;
    assert.match(question.message, /tea time/);
    assert.match(question.detail, /取代/);
    const { actions } = (await inPage('petBridge.getAppearance()')).character;
    assert.deepEqual(actions.rest, ['stand', 'tea time']);
  },
  'the default character can be chosen again': async () => {
    await switching(() => choose('切換角色', '史萊姆'));
    assert.equal(settings().characterId, null);
  },
  'the default character takes no actions': async () => {
    await choose('新增動作…');
    assert.match((await until('the reason is shown', () => messages.pop())).message, /內建角色/);
  },
};

app.whenReady().then(async () => {
  try {
    await until('the pet shows', isReady);
    for (const [name, step] of Object.entries(steps)) {
      await step();
      console.log(`ok: ${name}`);
    }
    // Quitting from the menu ends the test. Without it, the runner times out.
    await choose('結束');
  } catch (error) {
    console.error('FAILED:', error);
    app.exit(1);
  }
});
