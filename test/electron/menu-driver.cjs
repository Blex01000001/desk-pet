// Uses the pet's menu the way a person would. Menus and dialogs of the system
// cannot be clicked from here, so they are replaced by ones that record what
// they were asked to show and answer at once.
const assert = require('node:assert/strict');
const { readdirSync, readFileSync } = require('node:fs');
const { mkdir, rename, rm, writeFile } = require('node:fs/promises');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { app, BrowserWindow, dialog, Menu, screen, shell } = require('electron');

const directory = process.env.DESK_PET_TEST_DIRECTORY;
const profile = path.join(directory, 'profile');

let openMenu = null;
Menu.prototype.popup = function popup({ callback }) {
  openMenu = { menu: this, close: callback };
};
const messages = [];
let answer = 0;
dialog.showMessageBoxSync = (_window, options) => {
  messages.push(options);
  return answer;
};
// The window that a message belongs to may come first.
dialog.showMessageBox = async (...args) => {
  messages.push(args.at(-1));
  return { response: answer };
};
let openedFolder;
const trashed = [];
shell.trashItem = async (file) => {
  trashed.push(path.basename(file));
  await rm(file);
};
shell.openPath = async (folder) => {
  openedFolder = folder;
  return '';
};
let fileToOpen;
let folderToOpen;
dialog.showOpenDialog = async (...args) => {
  const isFolder = args.at(-1).properties.includes('openDirectory');
  return { canceled: false, filePaths: [isFolder ? folderToOpen : fileToOpen].flat() };
};
let suggestedFile;
let fileToSave;
dialog.showSaveDialog = async ({ defaultPath }) => {
  suggestedFile = defaultPath;
  return { canceled: fileToSave === '', filePath: fileToSave };
};
let shownFile;
shell.showItemInFolder = (file) => {
  shownFile = file;
};

async function until(description, check) {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const result = await check();
    if (result) return result;
    await delay(50);
  }
  throw new Error(`Timed out waiting until ${description}.`);
}

// The pet that the steps use, by the order in which the pets appeared.
let current = 0;
const shows = (page) => (window) => URL.parse(window.webContents.getURL())?.pathname === `/${page}`;
const isSettingsWindow = shows('settings.html');
const windows = () =>
  BrowserWindow.getAllWindows()
    .filter(shows('index.html'))
    .sort((a, b) => a.id - b.id);
const settingsWindow = () => BrowserWindow.getAllWindows().find(isSettingsWindow);
const inSettings = (code) => settingsWindow().webContents.executeJavaScript(code);
const greenScreenWindow = () => BrowserWindow.getAllWindows().find(shows('green-screen.html'));
const inGreenScreen = (code) => greenScreenWindow().webContents.executeJavaScript(code);
const addActionWindow = () => BrowserWindow.getAllWindows().find(shows('add-action.html'));
const inAddAction = (code) => addActionWindow().webContents.executeJavaScript(code);
const pet = () => windows()[current];
const inPage = (code) => pet().webContents.executeJavaScript(code);
const isReady = () => pet()?.getTitle() === 'desk-pet ready';
const savedSettings = () =>
  JSON.parse(readFileSync(path.join(profile, 'settings.json'), 'utf8'));
const savedPets = () => savedSettings().pets;
const petSettings = () => savedPets()[0];

function rightClick(fractionX, fractionY) {
  const { width, height } = pet().getContentBounds();
  const point = { x: Math.round(width * fractionX), y: Math.round(height * fractionY) };
  for (const type of ['mouseDown', 'mouseUp']) {
    pet().webContents.sendInputEvent({ type, button: 'right', clickCount: 1, ...point });
  }
}

/** Clicks `count` pets with the imported character and waits until each one reacts. */
async function clickEachPet(count) {
  const before = current;
  for (current = 0; current < count; current++) {
    const { click } = (await characterOf(pet())).actions;
    assert.ok(click.length > 0);
    await inPage(`{
      const { fetch } = window;
      window.fetched = [];
      window.fetch = (url) => (window.fetched.push(url), fetch(url));
    } undefined`);
    const { width, height } = pet().getContentBounds();
    const press = { button: 'left', clickCount: 1, x: Math.round(width / 2), y: Math.round(height * 0.7) };
    pet().webContents.sendInputEvent({ type: 'mouseDown', ...press });
    await delay(50);
    pet().webContents.sendInputEvent({ type: 'mouseUp', ...press });
    // Nothing plays these actions by chance, so a video of them is loaded for the click.
    await until('an action for clicks plays', async () => {
      const fetched = (await inPage('window.fetched')).map(decodeURIComponent);
      return click.some((action) => fetched.some((url) => url.endsWith(`/${action}.webm`)));
    });
  }
  current = before;
}

/** Every flight so far: its window, and how far away the pet was at which time, across and up. */
const flights = [];
app.on('browser-window-created', (_event, window) => {
  const { webContents } = window;
  let shownAt = Infinity;
  window.once('show', () => (shownAt = performance.now()));
  webContents.on('dom-ready', () => {
    // A window can be gone before its page is ready, such as one closed at once.
    if (window.isDestroyed() || !shows('flight.html')(window)) return;
    const flight = { window, bounds: window.getBounds(), samples: [] };
    flights.push(flight);
    webContents.ipc.once('flight:ready', () => (flight.readyAfter = performance.now() - shownAt));
    webContents.on('console-message', ({ message }) => {
      if (message.startsWith('height ')) flight.samples.push(message.split(' ').slice(1).map(Number));
    });
    void webContents.executeJavaScript(`{
      const canvas = document.querySelector('#flight');
      const record = () => {
        const { m41, m42 } = new DOMMatrix(getComputedStyle(canvas).transform);
        console.log('height', performance.now(), -m42 / innerHeight, m41 / innerWidth);
        requestAnimationFrame(record);
      };
      record();
    } undefined`);
  });
});

/** Waits until the flights after the first `count` ones are over and returns them. */
async function flightsAfter(count) {
  await until('a flight is over', () => {
    const recent = flights.slice(count);
    return recent.length > 0 && recent.every(({ window }) => window.isDestroyed());
  });
  return flights.slice(count);
}

/** Checks that a flight went all the way without a jump. */
function assertFlew({ bounds, samples, readyAfter }, use, ground) {
  // The pet leaves its own window then, so this one has to show for a while already.
  assert.ok(readyAfter >= 250, `It took over ${readyAfter} ms after its window showed.`);
  const top = screen.getDisplayMatching(ground).bounds.y;
  const { x, y, width, height } = bounds;
  // Windows rounds places at fractional display scales.
  const isNear = (a, b) => Math.abs(a - b) <= 2;
  assert.ok(
    isNear(x, ground.x) && isNear(y, top) && isNear(width, ground.width),
    `The flight was at ${JSON.stringify(bounds)}.`,
  );
  assert.ok(isNear(y + height, ground.y + ground.height));
  const heights = samples.map(([, height]) => height).filter((height) => !Number.isNaN(height));
  const isStart = use === 'start';
  // The window is empty before a start, and the first moment can fall between two records.
  const first = heights.find((share) => share > 0 || !isStart);
  assert.ok(isStart ? first > 0.9 : first === 0, `It began at ${first}.`);
  assert.equal(heights.at(-1), isStart ? 0 : 1);
  assert.ok(new Set(heights).size > 5, `It was at ${heights.join(', ')}.`);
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

/** Opens the settings of the pet and waits until they show `name`. */
async function openSettings(name) {
  await choose('設定…');
  // The title stays while the page starts again for another pet with the same name.
  await until('the settings show', () =>
    settingsWindow()?.getTitle() === `設定：${name}` &&
    !settingsWindow().webContents.isLoading() &&
    inSettings(`document.querySelector('#pet-name').textContent !== ''`),
  );
}

async function closeSettings() {
  settingsWindow().close();
  await until('the settings close', () => settingsWindow() === undefined);
}

/** Chooses a character in the settings, which starts their page again unless it is refused. */
const chooseInSettings = (id) =>
  inSettings(`{
    const select = document.querySelector('.manage .character select');
    select.value = ${JSON.stringify(id)};
    select.dispatchEvent(new Event('input', { bubbles: true }));
  }`);

/** Waits until the settings list exactly the actions `names`. */
const settingsList = (...names) =>
  until(`the settings list ${names.join(', ')}`, async () => {
    const listed = await inSettings(
      `[...document.querySelectorAll('[data-managed]')].map((button) => button.dataset.managed)`,
    );
    return listed.sort().join() === names.sort().join();
  });

/** Moves the slider the way a drag does: through all `sizes`, then a release. */
const slideTo = (...sizes) =>
  inSettings(`{
    const slider = document.querySelector('#size-range');
    for (const size of ${JSON.stringify(sizes)}) {
      slider.value = size;
      slider.dispatchEvent(new Event('input'));
    }
    slider.dispatchEvent(new Event('change'));
  }`);

/** Waits until the window of the pet is only as large as the pet again. */
const resizingEnds = (size, window = pet()) =>
  until('the window has the new size', async () => {
    const isAlone = `document.querySelector('#pet').style.width === ''`;
    return (
      window.getBounds().width === Math.round(size * 3.2) &&
      (await window.webContents.executeJavaScript(isAlone))
    );
  });

const pictureHas = (height) => () =>
  inPage(`document.querySelector('#pet').height === Math.round(${height} * devicePixelRatio)`);

const labelsOf = (menu, label) =>
  menu.items.find((item) => item.label === label).submenu.items.map((item) => item.label);
/** The actions in the menu, as `{ category: [action, …] }`. */
const actionsIn = (menu) =>
  Object.fromEntries(
    itemIn(menu, '播放動作').submenu.items.map((category) => [
      category.label,
      category.submenu.items.map((item) => item.label).sort(),
    ]),
  );
const checkedIn = (menu, label) =>
  menu.items
    .find((item) => item.label === label)
    .submenu.items.filter((item) => item.checked)
    .map((item) => item.label);

const itemIn = (menu, label) => menu.items.find((item) => item.label === label);

const allReady = (count) => () =>
  windows().length === count &&
  windows().every((window) => window.getTitle() === 'desk-pet ready' && window.isVisible());
const characterOf = async (window) =>
  (await window.webContents.executeJavaScript('petBridge.getAppearance()')).character;

/** Saves changes in the settings. Neither the page of the pet nor the settings start again. */
async function savingQuietly(action) {
  await inPage('window.isOldPage = true');
  await inSettings('window.isOldPage = true');
  await action();
  const isInert = `document.querySelector('[data-section="manage"]').inert`;
  await until('the change is saved', async () => !(await inSettings(isInert)));
  assert.match(await inSettings(`document.querySelector('#manage-hint').textContent`), /已更新/);
  assert.equal(await inSettings('window.isOldPage'), true);
  assert.equal(await inPage('window.isOldPage'), true);
}

/** Runs `action` and waits for the page to start again with a character. */
async function switching(action) {
  await inPage('window.isOldPage = true');
  await action();
  await until('the new character shows', () =>
    inPage(`!window.isOldPage && document.title === 'desk-pet ready'`),
  );
}

/** Records the first animation at 70%, off center and facing the other way. */
async function recordSmallAndMirrored() {
  const base64 = await inPage(`(async () => {
    const video = document.createElement('video');
    video.muted = true;
    const { id } = (await petBridge.getAppearance()).character;
    const source = await (await fetch('characters/' + id + '/stand.webm')).blob();
    video.src = URL.createObjectURL(source);
    await new Promise((resolve) => (video.onloadeddata = resolve));
    // A video that never played or sought draws as an empty picture.
    video.currentTime = 0;
    await new Promise((resolve) => (video.onseeked = resolve));
    const canvas = document.createElement('canvas');
    Object.assign(canvas, { width: 640, height: 360 });
    const context = canvas.getContext('2d');
    const draw = () => {
      context.clearRect(0, 0, 640, 360);
      context.setTransform(-0.7, 0, 0, 0.7, 350 + 224, 80);
      context.drawImage(video, 0, 0, 640, 360);
      context.resetTransform();
    };
    draw();
    const recorder = new MediaRecorder(canvas.captureStream(24), {
      mimeType: 'video/webm;codecs=vp9',
    });
    const chunks = [];
    recorder.ondataavailable = ({ data }) => chunks.push(data);
    const stopped = new Promise((resolve) => (recorder.onstop = resolve));
    recorder.start();
    const timer = setInterval(draw, 40);
    await new Promise((resolve) => setTimeout(resolve, 600));
    clearInterval(timer);
    recorder.stop();
    await stopped;
    const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer());
    return bytes.toBase64();
  })()`);
  return Buffer.from(base64, 'base64');
}

/** Waits for the window that adds an action, fills it in and returns what it showed before. */
async function fillAddAction({ name, use, folder } = {}) {
  await until('the window that adds an action is ready', () =>
    addActionWindow()?.isVisible() &&
    inAddAction(`!!document.querySelector('#name')?.value`),
  );
  const shown = await inAddAction(`({
    name: document.querySelector('#name').value,
    use: document.querySelector('#uses :checked').value,
    text: document.body.innerText,
  })`);
  await inAddAction(`{
    const type = (id, text) => {
      if (text === undefined) return;
      const field = document.querySelector(id);
      field.value = text;
      field.dispatchEvent(new Event('input', { bubbles: true }));
    };
    type('#name', ${JSON.stringify(name)});
    type('#folder', ${JSON.stringify(folder)});
    document.querySelector('#uses [value="${use}"]')?.click();
  }`);
  return shown;
}

const submitAddAction = () => inAddAction(`document.querySelector('#add').click()`);

const addActionCloses = () =>
  until('the window that adds an action closes', () => addActionWindow() === undefined);

/** Adds the video `fileToOpen` from the menu. */
async function addAction(form) {
  await choose('新增動作…');
  await fillAddAction(form);
  await submitAddAction();
  await addActionCloses();
}

const showsForm = (heading) =>
  until(`"${heading}" is asked`, () =>
    greenScreenWindow() &&
    inGreenScreen(`!document.querySelector('#form').hidden &&
      document.querySelector('#heading').textContent === ${JSON.stringify(heading)}`),
  );

/** Fills in the form of the green-screen window with the video `fileToOpen`. */
async function submitForm(name = '') {
  await inGreenScreen(`{
    document.querySelector('#name').value = ${JSON.stringify(name)};
    document.querySelector('#choose').click();
  }`);
  await until('the video is chosen', () =>
    inGreenScreen(`document.querySelector('#file').textContent === ${JSON.stringify(path.basename(fileToOpen))}
      && !document.querySelector('#start').disabled`),
  );
  await inGreenScreen(`document.querySelector('#start').click()`);
}

/** Waits until the green-screen window shows a frame without its background. */
const showsPreview = () =>
  until('a frame shows', () =>
    greenScreenWindow() &&
    inGreenScreen(`!document.querySelector('#adjust').hidden &&
      document.querySelector('#picture').width > 1 &&
      document.querySelector('#preview-state').textContent.includes('滾輪')`),
  );

/** Accepts how the background is removed. */
async function startConversion() {
  await showsPreview();
  await inGreenScreen(`document.querySelector('#convert').click()`);
}

const lastRun = () => JSON.parse(readFileSync(path.join(folderToOpen, 'last.json'), 'utf8'));

const steps = {
  'the menu only opens on the pet itself': async () => {
    rightClick(0.05, 0.1);
    await delay(500);
    assert.equal(openMenu, null);
    const menu = await readMenu();
    assert.deepEqual(
      menu.items.filter((item) => item.type !== 'separator').map((item) => item.label),
      ['再叫一隻', '收起這隻', '切換角色', '新增角色…', '匯入角色包…', '匯出角色包…', '新增動作…', '開啟動作資料夾', '動作模式', '播放動作', '暫停走動', '設定…', '關於', '結束'],
    );
    assert.deepEqual(labelsOf(menu, '切換角色'), ['史萊姆']);
    assert.equal(itemIn(menu, '收起這隻').enabled, false);
    assert.equal(itemIn(menu, '匯出角色包…').enabled, false);
    assert.equal(itemIn(menu, '開啟動作資料夾').enabled, false);
    assert.equal(itemIn(menu, '動作模式').enabled, false);
    openMenu.close();
  },
  'the slider changes the size around the feet': async () => {
    // A walk of its own would move the pet during these steps.
    await choose('暫停走動');
    const before = pet().getBounds();
    await openSettings('史萊姆');
    assert.equal(await inSettings(`document.querySelector('#size-range').value`), '100');
    await slideTo(105, 200, 50, 150);
    await until('the size is saved', () => petSettings().size === 150);
    await resizingEnds(150);
    const after = pet().getBounds();
    assert.deepEqual([after.width, after.height], [480, 270]);
    assert.equal(after.y + after.height, before.y + before.height);
    assert.equal(after.x + 240, before.x + 160);
    await until('the picture has the new size', pictureHas(270));
    assert.equal(await inSettings(`document.querySelector('#size-text').value`), '150%');
    await closeSettings();
  },
  'the slider ends at the original resolution of the video': async () => {
    const { scaleFactor } = screen.getDisplayMatching(pet().getBounds());
    const text = () => inSettings(`document.querySelector('#size-text').value`);
    const largest = 200 / scaleFactor;
    await openSettings('史萊姆');
    await slideTo(9999);
    await until('the size is saved', () => petSettings().size === largest);
    assert.equal(await text(), `${Math.round(largest)}%（最大）`);
    await until('the picture is as large as the video', () =>
      inPage(`Math.abs(document.querySelector('#pet').height - 360) <= 3`),
    );

    await resizingEnds(largest);

    // As if the pet came to a display with a larger scale, and then back.
    const { getDisplayMatching } = screen;
    const { x, y, width, height } = pet().getBounds();
    screen.getDisplayMatching = (bounds) => {
      const display = getDisplayMatching.call(screen, bounds);
      return { ...display, scaleFactor: display.scaleFactor * 1.6 };
    };
    screen.emit('display-metrics-changed');
    const smaller = pet().getBounds();
    assert.equal(smaller.width, Math.round((largest / 1.6) * 3.2));
    assert.equal(smaller.y + smaller.height, y + height);
    await until('the slider follows', async () =>
      (await text()) === `${Math.round(largest / 1.6)}%（最大）`,
    );
    assert.equal(petSettings().size, largest);
    screen.getDisplayMatching = getDisplayMatching;
    screen.emit('display-metrics-changed');
    assert.deepEqual(pet().getBounds(), { x, y, width, height });

    await slideTo(150);
    await until('the size is saved', () => petSettings().size === 150);
    // The change goes on without the settings.
    await closeSettings();
    await resizingEnds(150);
  },
  'the window keeps its size while the pet changes its own': async () => {
    await openSettings('史萊姆');
    const small = pet().getBounds();
    const seen = [];
    const canvasWidth = () => inPage(`document.querySelector('#pet').clientWidth`);
    const resized = () => seen.push(pet().getBounds().width);
    pet().on('resize', resized);
    const widths = new Set();
    await until('the change is prepared', () =>
      BrowserWindow.getAllWindows().some(
        (window) => window.getTitle() === 'desk-pet cover ready' && window.isVisible(),
      ),
    );
    await delay(300);
    for (let size = 145; size >= 60; size -= 5) {
      await slideTo(size);
      await delay(30);
      widths.add(await canvasWidth());
    }
    await until('the size is saved', () => petSettings().size === 60);
    await resizingEnds(60);
    pet().off('resize', resized);
    // Windows can report a size twice.
    const largest = Math.max(...seen);
    assert.ok(largest > small.width, `The window had the widths ${seen.join(', ')}.`);
    assert.deepEqual([...new Set(seen)], [largest, 192]);
    assert.ok(widths.size > 5, `The pet had the widths ${[...widths].join(', ')}.`);
    await slideTo(150);
    await resizingEnds(150);
    assert.deepEqual(pet().getBounds(), small);
    await closeSettings();
  },
  'the pet and its picture look the same while both can be seen': async () => {
    await openSettings('史萊姆');
    const isCover = shows('cover.html');
    const cover = await until('the cover shows', () =>
      BrowserWindow.getAllWindows().find((window) => isCover(window) && window.isVisible()),
    );
    // Adds up the pixels of a canvas. Null when it is hidden or empty.
    const lookOf = (window, selector) =>
      window.webContents.executeJavaScript(`{
        const canvas = document.querySelector('${selector}');
        const { width, height } = canvas;
        if (width <= 1 || canvas.style.opacity === '0') null;
        else {
          const { data } = canvas.getContext('2d').getImageData(0, 0, width, height);
          let sum = width;
          for (const value of data) sum = (sum * 31 + value) % 1000000007;
          sum;
        }
      }`);
    let seen = 0;
    /** How the pet looked in front of each picture. */
    const looks = new Map();
    const compare = async () => {
      const before = await lookOf(cover, '#cover');
      const look = await lookOf(pet(), '#pet');
      const after = await lookOf(cover, '#cover');
      if (before === null || before !== after || look === null) return;
      // Semi-transparent pixels differ a little between the two, but not over time.
      if (!looks.has(before)) looks.set(before, look);
      assert.equal(look, looks.get(before), 'The pet goes on in front of its picture.');
      seen++;
    };
    for (const size of [60, 150]) {
      await slideTo(size);
      const start = Date.now();
      while (Date.now() - start < 2000) await compare();
      await resizingEnds(size);
    }
    assert.ok(seen >= 4, `Both were seen ${seen} times.`);
    const look = await lookOf(pet(), '#pet');
    await until('the pet goes on', async () => (await lookOf(pet(), '#pet')) !== look);
    await closeSettings();
  },
  'a new size holds while the pet walks': async () => {
    // Only the walk of this step may happen while walking is allowed.
    await inPage('window.random = Math.random; Math.random = () => 0.9; undefined');
    await choose('暫停走動');
    const { x } = pet().getBounds();
    await inPage('petBridge.startWalk().then(() => petBridge.moveWalk(-10))');
    // This one goes on.
    await choose('暫停走動');
    await until('the pet has moved', () => pet().getBounds().x === x - 10);
    await openSettings('史萊姆');
    await slideTo(100);
    // It walks on during the change and after it.
    await inPage('petBridge.moveWalk(-15)');
    await resizingEnds(100);
    assert.equal(pet().getBounds().x, x - 15 + 80);
    await inPage('petBridge.moveWalk(-20)');
    await until('the pet walks on', () => pet().getBounds().x === x - 20 + 80);
    assert.equal(pet().getBounds().width, 320);
    await slideTo(150);
    await until('the size is saved', () => petSettings().size === 150);
    await closeSettings();
    await resizingEnds(150);
    await inPage('Math.random = window.random; undefined');
    await choose('暫停走動');
  },
  'walking can be paused': async () => {
    await choose('暫停走動');
    assert.equal(petSettings().walkingPaused, true);
    assert.deepEqual(await inPage('petBridge.startWalk()'), { left: 0, right: 0 });
    await choose('暫停走動');
    assert.equal(petSettings().walkingPaused, false);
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
    await choose('播放動作', '互動反應', 'drag');
    await until('the video is loaded', () =>
      inPage(`window.fetched.includes('characters/slime/drag.webm')`),
    );
  },
  'opening the menu does not interrupt the animation': async () => {
    // Playing, pausing, seeking and loading are all that can interrupt a video.
    await inPage(`{
      window.calls = [];
      const video = HTMLMediaElement.prototype;
      for (const name of ['play', 'pause']) {
        const original = video[name];
        video[name] = function () {
          window.calls.push(name);
          window.playing = this;
          return original.call(this);
        };
      }
    } undefined`);
    await choose('播放動作', '日常', 'idle');
    // The end of an animation starts the next one, so this needs one that has just begun.
    await until('an animation has just begun', () =>
      inPage(`{
        const video = window.playing;
        const begun = !!video && !video.paused && video.currentTime > 0.1 && video.currentTime < 0.5;
        if (begun) window.calls.length = 0;
        begun;
      }`),
    );
    const before = await inPage('window.playing.currentTime');
    await readMenu();
    await delay(300);
    openMenu.close();
    await delay(100);
    assert.deepEqual(await inPage('window.calls'), []);
    assert.ok((await inPage('window.playing.currentTime')) > before);
  },
  'an action can wait until the current one has ended': async () => {
    await openSettings('史萊姆');
    const checked = `document.querySelector('[name="menu"]:checked').value`;
    assert.equal(await inSettings(checked), 'interrupt');
    await inSettings(`document.querySelector('[name="menu"][value="keep"]').click()`);
    await until('the choice is saved', () => savedSettings().finishActionFirst === true);
    await closeSettings();

    // A page that has just started rests first and has not loaded this action.
    await switching(() => pet().webContents.reload());
    await inPage(`{
      window.interruptions = 0;
      const { play, pause } = HTMLMediaElement.prototype;
      HTMLMediaElement.prototype.play = function () {
        window.playing = this;
        return play.call(this);
      };
      HTMLMediaElement.prototype.pause = function () {
        window.interruptions++;
        return pause.call(this);
      };
      const { fetch } = window;
      window.fetch = (url) => {
        if (url.endsWith('/hop.webm')) window.previousEnded = window.playing.ended;
        return fetch(url);
      };
    } undefined`);
    await until('an animation is under way', () =>
      inPage('!!window.playing && !window.playing.ended && window.playing.currentTime > 0'),
    );
    await choose('播放動作', '日常', 'hop');
    await until('the action plays', () => inPage('window.previousEnded !== undefined'));
    assert.equal(await inPage('window.previousEnded'), true);
    assert.equal(await inPage('window.interruptions'), 0);

    await openSettings('史萊姆');
    assert.equal(await inSettings(checked), 'keep');
    await inSettings(`document.querySelector('[name="menu"][value="interrupt"]').click()`);
    await until('the choice is saved', () => savedSettings().finishActionFirst === false);
    await closeSettings();
  },
  'the left button can leave the animation alone': async () => {
    await switching(() => pet().webContents.reload());
    await inPage(`{
      window.interruptions = 0;
      const { play, pause } = HTMLMediaElement.prototype;
      HTMLMediaElement.prototype.play = function () {
        window.playing = this;
        return play.call(this);
      };
      HTMLMediaElement.prototype.pause = function () {
        window.interruptions++;
        return pause.call(this);
      };
    } undefined`);
    const hold = async () => {
      const { width, height } = pet().getContentBounds();
      const point = { x: Math.round(width / 2), y: Math.round(height * 0.7) };
      const press = { button: 'left', clickCount: 1, ...point };
      pet().webContents.sendInputEvent({ type: 'mouseDown', ...press });
      // Longer than a click.
      await delay(400);
      pet().webContents.sendInputEvent({ type: 'mouseUp', ...press });
      await delay(200);
      return inPage('window.interruptions');
    };
    const setGrab = async (value, isKept) => {
      await openSettings('史萊姆');
      await inSettings(`document.querySelector('[name="grab"][value="${value}"]').click()`);
      await until('the choice is saved', () => savedSettings().keepActionOnGrab === isKept);
      await closeSettings();
    };
    await setGrab('keep', true);
    await until('an animation is under way', () => inPage('window.playing?.currentTime > 0'));
    assert.equal(await hold(), 0);
    await setGrab('interrupt', false);
    assert.ok((await hold()) > 0, 'The drag action did not start.');
  },
  'the space bar pauses the pet in the middle of a walk': async () => {
    await switching(() => pet().webContents.reload());
    await inPage(`{
      const { play } = HTMLMediaElement.prototype;
      HTMLMediaElement.prototype.play = function () {
        window.playing = this;
        return play.call(this);
      };
      window.random = Math.random;
      // The pet walks as soon as it has rested.
      Math.random = () => 0.2;
    } undefined`);
    const pressSpace = async () => {
      pet().webContents.focus();
      for (const type of ['keyDown', 'keyUp']) {
        pet().webContents.sendInputEvent({ type, keyCode: 'Space' });
      }
      await delay(200);
    };
    const state = async () => ({
      x: pet().getBounds().x,
      time: await inPage('window.playing.currentTime'),
      paused: await inPage('window.playing.paused'),
    });
    const { x: standing } = pet().getBounds();
    await until('the pet walks', () => pet().getBounds().x !== standing);
    await pressSpace();
    const paused = await state();
    assert.equal(paused.paused, true);
    // A click does not end the pause, and a long one is not taken for a video that is stuck.
    const { width, height } = pet().getContentBounds();
    const press = { button: 'left', clickCount: 1, x: Math.round(width / 2), y: Math.round(height * 0.7) };
    pet().webContents.sendInputEvent({ type: 'mouseDown', ...press });
    await delay(50);
    pet().webContents.sendInputEvent({ type: 'mouseUp', ...press });
    await delay(10_500);
    assert.deepEqual(await state(), paused);

    await pressSpace();
    await until('the video goes on', async () => {
      const { time, paused: isPaused } = await state();
      return !isPaused && time !== paused.time;
    });
    await inPage('Math.random = window.random; undefined');

    await pressSpace();
    assert.equal((await state()).paused, true);
    await choose('播放動作', '日常', 'hop');
    await until('the action ends the pause', async () => !(await state()).paused);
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
    assert.equal(petSettings().characterId, null);
  },
  'an imported character shows at once': async () => {
    fileToOpen = path.join(directory, 'good.zip');
    await switching(() => choose('匯入角色包…'));
    assert.equal(petSettings().characterId, 'tester');
    const menu = await readMenu();
    assert.deepEqual(checkedIn(menu, '切換角色'), ['Salt && Pepper']);
    assert.deepEqual(actionsIn(menu), { 日常: ['stand'], 互動反應: ['jump'] });
    openMenu.close();
    await choose('關於');
    assert.match(messages.pop().detail, /Salt & Pepper\n角色授權：由角色作者決定/);
  },
  'a click plays an action for clicks': async () => {
    await clickEachPet(1);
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
    await choose('新增動作…');
    const shown = await fillAddAction();
    assert.equal(shown.name, 'tea time');
    assert.equal(shown.use, 'idle');
    assert.match(shown.text, /Salt & Pepper/);
    await until('the video plays', () =>
      inAddAction(`document.querySelector('#preview').currentTime > 0`),
    );
    // Asking again leads to the same window.
    await choose('新增動作…');
    assert.equal(BrowserWindow.getAllWindows().length, 2);

    // A name that Windows cannot store leaves the form as it is.
    await fillAddAction({ name: 'tea?' });
    await submitAddAction();
    assert.match((await until('the reason is shown', () => messages.pop())).detail, /「tea\?」不能用/);
    await until('the form is free again', () =>
      inAddAction(`!document.querySelector('#add').disabled`),
    );
    await fillAddAction({ name: 'tea time' });
    await switching(submitAddAction);
    await addActionCloses();
    assert.equal(
      requested.find((name) => name.endsWith('.webm')),
      '/characters/tester/tea time.webm',
    );
    pet().webContents.session.webRequest.onBeforeRequest(null);
    assert.deepEqual(actionsIn(await readMenu()), {
      日常: ['stand'],
      吃東西: ['tea time'],
      互動反應: ['jump'],
    });
    openMenu.close();
    const { actions } = (await inPage('petBridge.getAppearance()')).character;
    assert.deepEqual(actions.rest, ['stand', 'tea time']);
  },
  'cancelling adds nothing': async () => {
    fileToOpen = path.join(directory, 'TEA TIME.webm');
    await choose('新增動作…');
    const shown = await fillAddAction();
    assert.equal(shown.name, 'tea time');
    assert.match(shown.text, /取代/);
    await inAddAction(`document.querySelector('#cancel').click()`);
    await addActionCloses();
    const { actions } = (await inPage('petBridge.getAppearance()')).character;
    assert.deepEqual(actions.rest, ['stand', 'tea time']);
  },
  'videos can be sorted into folders while the pet is showing': async () => {
    await choose('開啟動作資料夾');
    assert.equal(openedFolder, path.join(profile, 'characters', 'tester', 'tester-animation'));
    const sweets = path.join(openedFolder, '甜點');
    await mkdir(sweets);
    await rename(path.join(openedFolder, 'tea time.webm'), path.join(sweets, 'tea time.webm'));
    // Asked before the menu opens, which reads the folders again.
    assert.equal(await inPage(`fetch('characters/tester/tea%20time.webm').then((r) => r.ok)`), true);
    assert.deepEqual(actionsIn(await readMenu()), {
      日常: ['stand'],
      甜點: ['tea time'],
      互動反應: ['jump'],
    });
    openMenu.close();
  },
  'actions are lined up and turned around': async () => {
    fileToOpen = path.join(directory, 'small.webm');
    await writeFile(fileToOpen, await recordSmallAndMirrored());
    await switching(() => addAction({ use: 'walk' }));

    await openSettings('Salt & Pepper');
    assert.equal(await inSettings(`document.querySelector('.align').hidden`), true);
    await inSettings(`document.querySelector('[href="#align"]').click()`);
    await until('the actions are read', () =>
      inSettings(`document.querySelector('#save').disabled === false`),
    );
    // The alignment has no window of its own. The cover belongs to the size of the pet.
    const isCover = shows('cover.html');
    assert.equal(BrowserWindow.getAllWindows().filter((window) => !isCover(window)).length, 2);
    assert.equal(await inSettings(`document.querySelector('[data-section="size"]').hidden`), true);
    await inSettings(`document.querySelector('[data-action="small"]').click()`);
    await inSettings(`document.querySelector('#mirrored').click()`);
    await inSettings(`document.querySelector('#align-one').click()`);
    const scale = await inSettings(`Number(document.querySelector('#scale').value)`);
    assert.ok(Math.abs(scale - 100 / 0.7) < 3, `The size is ${scale}%.`);

    // Closing asks first, because nothing has been saved.
    answer = 1;
    settingsWindow().close();
    assert.match(messages.pop().message, /還沒儲存/);
    // So does showing another character, which happens after the choice.
    await switching(() => choose('切換角色', '史萊姆'));
    assert.match(messages.pop().message, /Salt & Pepper.*還沒儲存/);
    assert.equal(settingsWindow().getTitle(), '設定：Salt & Pepper');
    await switching(() => choose('切換角色', 'Salt && Pepper'));
    messages.pop();
    answer = 0;
    await switching(() => inSettings(`document.querySelector('#save').click()`));
    await until('the save is confirmed', () =>
      inSettings(`document.querySelector('#hint').textContent.includes('已儲存')`),
    );
    const { placements } = await inPage('petBridge.getAppearance()');
    const [[action, placement]] = placements;
    assert.equal(action, 'small');
    assert.equal(placement.mirrored, true);
    // It was drawn 30 of 360 pixels to the right, which mirroring turns around.
    assert.ok(Math.abs(placement.x - 30 / 360 / 0.7) < 0.03, `It moves by ${placement.x}.`);
    await closeSettings();
    assert.deepEqual(messages, []);
  },
  'an exported character comes back with its actions, folders and alignment': async () => {
    const before = await inPage('petBridge.getAppearance()');
    const categories = actionsIn(await readMenu());
    openMenu.close();
    assert.equal(before.placements.length, 1);

    fileToSave = '';
    await choose('匯出角色包…');
    await until('a file is suggested', () => suggestedFile);
    assert.match(suggestedFile, /^tester-\d{4}-\d\d-\d\d\.zip$/);
    fileToSave = path.join(directory, 'backup.zip');
    answer = 1;
    await choose('匯出角色包…');
    await until('the zip is shown', () => shownFile);
    answer = 0;
    assert.equal(shownFile, fileToSave);
    const message = messages.pop();
    assert.match(message.message, /已匯出「Salt & Pepper」/);
    assert.equal(message.detail, fileToSave);

    // The pack without the added actions, and nothing left of the alignment.
    fileToOpen = path.join(directory, 'good.zip');
    await switching(() => choose('匯入角色包…'));
    await rm(path.join(profile, 'alignments'), { recursive: true });
    assert.deepEqual(actionsIn(await readMenu()), { 日常: ['stand'], 互動反應: ['jump'] });
    openMenu.close();

    fileToOpen = fileToSave;
    await switching(() => choose('匯入角色包…'));
    assert.deepEqual(messages, []);
    assert.deepEqual(await inPage('petBridge.getAppearance()'), before);
    assert.deepEqual(actionsIn(await readMenu()), categories);
    openMenu.close();
  },
  'actions are found, changed and deleted in the settings': async () => {
    const value = (selector) => inSettings(`document.querySelector('${selector}').value`);
    const click = (selector) => inSettings(`document.querySelector('${selector}').click()`);
    const listed = () =>
      inSettings(`[...document.querySelectorAll('[data-managed]')].map((b) => b.dataset.managed)`);
    const type = (selector, text) =>
      inSettings(`{
        const field = document.querySelector('${selector}');
        field.value = ${JSON.stringify(text)};
        field.dispatchEvent(new Event('input', { bubbles: true }));
      }`);
    const showsAction = (name) =>
      until(`"${name}" is selected`, () =>
        inSettings(`document.querySelector('[data-managed][aria-pressed="true"]')?.dataset.managed
          === ${JSON.stringify(name)}`),
      );
    const { placements } = await inPage('petBridge.getAppearance()');

    await openSettings('Salt & Pepper');
    await click('[href="#manage"]');
    await until('the actions are listed', async () => (await listed()).length === 4);
    await type('#search', '走路');
    assert.deepEqual(await listed(), ['small']);
    await click('[data-managed="small"]');
    assert.equal(await value('#action-use'), 'walk');
    await until('the video plays', () =>
      inSettings(`document.querySelector('#preview').currentTime > 0`),
    );

    // The pet does the action that is selected, with the use in the form.
    await until('the pet has not walked for a moment', async () => {
      const { x } = pet().getBounds();
      await delay(300);
      return pet().getBounds().x === x;
    });
    await inPage(`{
      window.isOldPage = true;
      window.tried = [];
      const { fetch } = window;
      window.fetch = (url) => (window.tried.push(decodeURIComponent(url)), fetch(url));
    } undefined`);
    const { x: standing } = pet().getBounds();
    await click('#try-action');
    await until('the pet walks', () => pet().getBounds().x !== standing);
    await click('[data-managed="small"]');
    assert.equal(await inPage('window.isOldPage'), true);
    assert.equal(await inSettings(`document.querySelector('#try-action').hidden`), false);
    await type('#action-use', 'start');
    assert.equal(await inSettings(`document.querySelector('#try-action').hidden`), true);
    await click('#undo-edit');
    await inPage('window.tried.length = 0');
    await type('#search', '');
    await click('[data-managed="jump"]');
    await click('#try-action');
    await until('the pet jumps', () => inPage(`window.tried.some((url) => url.endsWith('/jump.webm'))`));
    await type('#search', '走路');
    await click('[data-managed="small"]');

    // A weight is saved at once, and the pet goes on with what it does.
    const chances = () =>
      inSettings(`Object.fromEntries([...document.querySelectorAll('[data-chance]')]
        .map((cell) => [cell.dataset.chance, cell.textContent]))`);
    const setWeight = (name, weight) =>
      inSettings(`{
        const field = document.querySelector('[data-weight="${name}"]');
        field.value = ${JSON.stringify(weight)};
        field.dispatchEvent(new Event('input', { bubbles: true }));
        field.dispatchEvent(new Event('change', { bubbles: true }));
      }`);
    const weights = async () => (await characterOf(pet())).actions.weights;
    await type('#search', '');
    assert.equal(await inSettings(`document.querySelector('[data-weight="tea time"]').value`), '1');
    await inPage('window.isOldPage = true');
    await setWeight('tea time', '3');
    assert.equal((await chances())['tea time'], '75%');
    assert.equal((await chances()).stand, '25%');
    await until('the weight is saved', async () => (await weights()).length === 1);
    assert.deepEqual(await weights(), [['tea time', 3]]);
    await setWeight('tea time', '');
    assert.equal(await inSettings(`document.querySelector('[data-weight="tea time"]').value`), '3');
    assert.equal(await inPage('window.isOldPage'), true);
    // The length of a recorded video is not known.
    const seconds = `[...document.querySelectorAll('[data-chance]')].map((cell) => cell.nextSibling.textContent)`;
    assert.match((await inSettings(seconds)).join(' '), /\d\.\d/);
    await type('#search', '走路');
    await click('[data-managed="small"]');

    // The alignment follows the new name, and the search does not hide the action.
    await type('#action-name', '散步');
    await type('#action-folder', '戶外');
    await savingQuietly(() => click('#save-action'));
    await showsAction('散步');
    assert.deepEqual(await listed(), ['散步']);
    const renamed = await inPage('petBridge.getAppearance()');
    assert.deepEqual(renamed.character.actions.walk, ['散步']);
    assert.deepEqual(renamed.placements, [['散步', placements[0][1]]]);
    assert.deepEqual(actionsIn(await readMenu())['戶外'], ['散步']);
    openMenu.close();

    // A name that is taken changes nothing and leaves what was typed.
    await type('#action-name', 'STAND');
    await click('#save-action');
    assert.match((await until('the reason is shown', () => messages.pop())).detail, /已經有叫「stand」/);
    assert.equal(await value('#action-name'), 'STAND');
    await click('#undo-edit');
    assert.equal(await value('#action-name'), '散步');

    await type('#search', '');
    await click('[data-managed="tea time"]');
    await inSettings(`document.querySelector('#action-use').value = 'click'`);
    await inSettings(`document.querySelector('#action-use').dispatchEvent(new Event('input', { bubbles: true }))`);
    await savingQuietly(() => click('#save-action'));
    await showsAction('tea time');
    assert.ok((await characterOf(pet())).actions.click.includes('tea time'));

    // Another video leaves the name, the use and the folder alone.
    const video = path.join(profile, 'characters', 'tester', 'tester-animation', '甜點', 'tea time.webm');
    fileToOpen = path.join(directory, 'good.webm');
    await writeFile(fileToOpen, readFileSync('assets/default-pet/slime-animation/drag.webm'));
    await switching(() => click('#replace-video'));
    await showsAction('tea time');
    assert.deepEqual(readFileSync(video), readFileSync(fileToOpen));
    assert.ok((await characterOf(pet())).actions.click.includes('tea time'));

    answer = 1;
    await click('#delete-action');
    assert.match((await until('it is asked', () => messages.pop())).message, /刪除.*tea time/);
    await until('the page is free again', () =>
      inSettings(`!document.querySelector('[data-section="manage"]').inert`),
    );
    assert.deepEqual(trashed, []);
    answer = 0;
    await switching(() => click('#delete-action'));
    messages.pop();
    assert.deepEqual(trashed, ['tea time.webm']);
    await until('the list is shorter', async () => (await listed()).length === 3);

    fileToOpen = path.join(directory, 'tea time.webm');
    await click('#add-action');
    await fillAddAction({ name: '下午茶', use: 'click', folder: '甜點' });
    await switching(submitAddAction);
    await showsAction('下午茶');
    assert.equal(await value('#action-use'), 'click');
    assert.equal(await value('#action-folder'), '甜點');
    await closeSettings();
    assert.deepEqual(messages, []);
  },
  'a mode has its own weights and is chosen in the menu': async () => {
    const click = (selector) => inSettings(`document.querySelector('${selector}').click()`);
    const type = (selector, text) =>
      inSettings(`{
        const field = document.querySelector('${selector}');
        field.value = ${JSON.stringify(text)};
        field.dispatchEvent(new Event('input', { bubbles: true }));
        field.dispatchEvent(new Event('change', { bubbles: true }));
      }`);
    const modes = () =>
      inSettings(`[...document.querySelectorAll('#mode option')].map((option) => option.text)`);
    const shownMode = () =>
      inSettings(`document.querySelector('#mode').selectedOptions[0]?.text`);
    const isOpen = () => inSettings(`document.querySelector('#mode-dialog').open`);
    const weight = (name) =>
      inSettings(`document.querySelector('[data-weight="${name}"]')?.value`);
    const petWeights = async () => (await characterOf(pet())).actions.weights;

    await choose('動作模式', '管理模式…');
    await until('the modes show', async () => settingsWindow() && (await shownMode()) === '一般');
    assert.equal(await inSettings(`document.querySelector('#delete-mode').disabled`), true);
    await click('#add-mode');
    await type('#mode-name', '工作 & 讀書');
    await click('#save-mode');
    await until('the mode is added', async () => (await shownMode()) === '工作 & 讀書');
    assert.equal(await isOpen(), false);

    // The pet is still in the normal mode.
    await inPage('window.isOldPage = true');
    const before = await petWeights();
    await type('[data-weight="stand"]', '7');
    await delay(300);
    assert.deepEqual(await petWeights(), before);
    await type('#mode', '');
    assert.equal(await weight('stand'), '1');
    // The mode follows a weight that it does not set.
    await type('[data-weight="下午茶"]', '4');
    await until('the weight is saved', async () => new Map(await petWeights()).get('下午茶') === 4);
    const id = await inSettings(`document.querySelector('#mode').options[1].value`);
    await type('#mode', id);
    assert.deepEqual([await weight('stand'), await weight('下午茶')], ['7', '4']);

    assert.deepEqual(checkedIn(await readMenu(), '動作模式'), ['一般']);
    openMenu.close();
    await choose('動作模式', '工作 && 讀書');
    assert.equal(petSettings().mode, id);
    assert.equal(new Map(await petWeights()).get('stand'), 7);
    assert.equal(await inPage('window.isOldPage'), true);
    assert.deepEqual(checkedIn(await readMenu(), '動作模式'), ['工作 && 讀書']);
    openMenu.close();

    // The pet does an action at another time, and its menu lists it elsewhere.
    const normal = (await readMenu(), actionsIn(openMenu.menu));
    openMenu.close();
    await click('[data-managed="jump"]');
    await type('#action-use', 'idle');
    await type('#action-folder', '辦公室');
    await savingQuietly(() => click('#save-action'));
    await until('the change shows', () =>
      inSettings(`document.querySelector('#action-folder')?.value === '辦公室'`),
    );
    assert.equal(await shownMode(), '工作 & 讀書');
    const inMode = (await characterOf(pet())).actions;
    assert.ok(inMode.rest.includes('jump') && !inMode.click.includes('jump'));
    assert.deepEqual(actionsIn(await readMenu())['辦公室'], ['jump']);
    openMenu.close();
    await type('#mode', '');
    assert.equal(await inSettings(`document.querySelector('#action-use').value`), 'click');
    await type('#mode', id);
    await savingQuietly(() => click('#reset-action'));
    await until('nothing is left to reset', () =>
      inSettings(`document.querySelector('[data-managed="jump"][aria-pressed="true"]') !== null &&
        document.querySelector('#reset-action').disabled`),
    );
    assert.deepEqual(actionsIn(await readMenu()), normal);
    openMenu.close();

    // A name that is taken stays in the dialog, to be corrected.
    await click('#rename-mode');
    await type('#mode-name', '一般');
    await click('#save-mode');
    assert.match((await until('the reason is shown', () => messages.pop())).detail, /一般/);
    await until('the dialog is free again', () =>
      inSettings(`!document.querySelector('#save-mode').disabled`),
    );
    assert.equal(await isOpen(), true);
    await type('#mode-name', '工作');
    await click('#save-mode');
    await until('the mode has its new name', async () => (await shownMode()) === '工作');
    assert.deepEqual(checkedIn(await readMenu(), '動作模式'), ['工作']);
    openMenu.close();

    await click('#delete-mode');
    await until('the mode is gone', async () => (await modes()).length === 1);
    assert.match(messages.pop().message, /刪除.*工作/);
    assert.deepEqual(checkedIn(await readMenu(), '動作模式'), ['一般']);
    openMenu.close();
    assert.equal(new Map(await petWeights()).has('stand'), new Map(before).has('stand'));
    await type('[data-weight="下午茶"]', '1');
    await closeSettings();
    assert.deepEqual(messages, []);
  },
  'the actions of a character that no pet has are changed in the settings': async () => {
    const click = (selector) => inSettings(`document.querySelector('${selector}').click()`);
    const property = (selector, name) => inSettings(`document.querySelector('${selector}').${name}`);
    const rename = (name) =>
      inSettings(`{
        const field = document.querySelector('#action-name');
        field.value = ${JSON.stringify(name)};
        field.dispatchEvent(new Event('input', { bubbles: true }));
      }`);
    const before = (await characterOf(pet())).actions;
    await switching(() => choose('切換角色', '史萊姆'));
    await inPage('window.isOldPage = true');

    await openSettings('史萊姆');
    await click('[href="#manage"]');
    await settingsList('drag', 'hop', 'idle', 'look', 'walk');
    assert.equal(await property('#off-desktop', 'hidden'), true);
    assert.equal(await property('#try-action', 'disabled'), false);
    await chooseInSettings('tester');
    await settingsList('stand', 'jump', '散步', '下午茶');
    assert.equal(settingsWindow().getTitle(), '設定：史萊姆');
    assert.equal(await property('#off-desktop', 'hidden'), false);
    assert.equal(await property('#try-action', 'disabled'), true);
    await until('the video plays', async () => (await property('#preview', 'currentTime')) > 0);

    // The page starts again with the same character after a change.
    await click('[data-managed="jump"]');
    await rename('跳');
    answer = 1;
    await chooseInSettings('slime');
    assert.match((await until('it is asked', () => messages.pop())).message, /還沒儲存/);
    answer = 0;
    await until('the choice goes back', async () =>
      (await property('.manage .character select', 'value')) === 'tester',
    );
    await click('#save-action');
    await settingsList('stand', '跳', '散步', '下午茶');
    fileToOpen = path.join(directory, 'nap.webm');
    await click('#add-action');
    await fillAddAction({ use: 'click' });
    await submitAddAction();
    await addActionCloses();
    await settingsList('stand', '跳', '散步', '下午茶', 'nap');
    await click('[href="#align"]');
    await until('the actions are read', async () => !(await property('#save', 'disabled')));
    assert.equal(await inSettings(`document.querySelector('.align [data-action="跳"]') !== null`), true);
    assert.equal(await inPage('window.isOldPage'), true);
    assert.equal(petSettings().characterId, null);

    // A pet that gets the character plays what was changed.
    await switching(() => choose('切換角色', 'Salt && Pepper'));
    await until('the settings show the new character', () =>
      settingsWindow().getTitle() === '設定：Salt & Pepper',
    );
    await click('[href="#manage"]');
    await settingsList('stand', '跳', '散步', '下午茶', 'nap');
    assert.equal(await property('#off-desktop', 'hidden'), true);
    const { click: clicks } = (await characterOf(pet())).actions;
    assert.ok(clicks.includes('跳') && clicks.includes('nap'));

    // The menu of the pet asks for the modes of its own character.
    await chooseInSettings('slime');
    await settingsList('drag', 'hop', 'idle', 'look', 'walk');
    await choose('動作模式', '管理模式…');
    await settingsList('stand', '跳', '散步', '下午茶', 'nap');

    await click('[data-managed="nap"]');
    await switching(() => click('#delete-action'));
    messages.pop();
    await settingsList('stand', '跳', '散步', '下午茶');
    await click('[data-managed="跳"]');
    await rename('jump');
    await click('#save-action');
    await settingsList('stand', 'jump', '散步', '下午茶');
    assert.deepEqual((await characterOf(pet())).actions.click.sort(), before.click.sort());
    await closeSettings();
    assert.deepEqual(messages, []);
  },
  'another pet appears beside the first one': async () => {
    await choose('再叫一隻', '史萊姆');
    await until('two pets show', allReady(2));
    const [first, second] = windows().map((window) => window.getBounds());
    assert.ok(Math.abs(first.x - second.x) >= first.width, 'The pets overlap.');
    assert.equal(first.y, second.y);
    assert.deepEqual(savedPets().map(({ characterId }) => characterId), ['tester', null]);
    assert.deepEqual(savedPets()[1].position, { x: second.x, y: second.y });
  },
  'each pet has its own menu, size and drag': async () => {
    const [first, second] = windows();
    const firstBounds = first.getBounds();
    current = 1;
    assert.deepEqual(checkedIn(await readMenu(), '切換角色'), ['史萊姆']);
    openMenu.close();
    // The window that is open for the first pet turns to this one.
    current = 0;
    await openSettings('Salt & Pepper');
    current = 1;
    await openSettings('史萊姆');
    await slideTo(75);
    await resizingEnds(75, second);
    await until('the picture has the new size', pictureHas(135));
    await choose('暫停走動');
    assert.deepEqual(await inPage('petBridge.startWalk()'), { left: 0, right: 0 });
    current = 0;
    const room = await inPage('petBridge.startWalk()');
    assert.ok(room.left + room.right > 0);
    // It may have walked, but nothing else.
    assert.deepEqual({ ...first.getBounds(), x: 0 }, { ...firstBounds, x: 0 });
    assert.deepEqual(
      savedPets().map(({ size, walkingPaused }) => [size, walkingPaused]),
      [[150, false], [75, true]],
    );
  },
  'an action is tried on the pet that has the character': async () => {
    // The settings belong to the second pet, and only the first one has this character.
    await inSettings(`document.querySelector('[href="#manage"]').click()`);
    await chooseInSettings('tester');
    await settingsList('stand', 'jump', '散步', '下午茶');
    // It has not played since the page of the pet started, so its video is loaded now.
    await inPage(`{
      const { fetch } = window;
      window.tried = [];
      window.fetch = (url) => (window.tried.push(decodeURIComponent(url)), fetch(url));
    } undefined`);
    await inSettings(`document.querySelector('[data-managed="下午茶"]').click()`);
    await inSettings(`document.querySelector('#try-action').click()`);
    await until('the pet does it', () => inPage(`window.tried.some((url) => url.endsWith('/下午茶.webm'))`));
  },
  'a changed character is updated on every pet that shows it': async () => {
    current = 1;
    await switching(() => choose('切換角色', 'Salt && Pepper'));
    await until('the settings show the new character', () =>
      settingsWindow().getTitle() === '設定：Salt & Pepper',
    );
    current = 0;
    await windows()[1].webContents.executeJavaScript('window.isOldPage = true');
    fileToOpen = path.join(directory, 'nap.webm');
    await switching(() => addAction());
    await until('the other pet starts again', () =>
      windows()[1].webContents.executeJavaScript(
        `!window.isOldPage && document.title === 'desk-pet ready'`,
      ),
    );
    for (const window of windows()) {
      assert.ok((await characterOf(window)).actions.rest.includes('nap'));
    }
  },
  'a click reaches each pet': async () => {
    await clickEachPet(2);
  },
  'each pet can be given its own mode from its menu and the settings': async () => {
    const modeOf = (index) => savedPets()[index].mode;
    const shownMode = () =>
      inSettings(`document.querySelector('#mode').selectedOptions[0]?.text`);
    const showsMode = (name) =>
      until(`the settings show the mode "${name}"`, async () => (await shownMode()) === name);
    const inMenuOf = async (index, ...labels) => {
      current = index;
      await choose('動作模式', ...labels);
    };
    await inMenuOf(1, '管理模式…');
    await showsMode('一般');
    await inSettings(`document.querySelector('#add-mode').click()`);
    await inSettings(`document.querySelector('#mode-name').value = '夜晚'`);
    await inSettings(`document.querySelector('#save-mode').click()`);
    await showsMode('夜晚');
    await inMenuOf(1, '夜晚');
    assert.ok(modeOf(1));
    for (const [index, name] of ['一般', '夜晚'].entries()) {
      current = index;
      assert.deepEqual(checkedIn(await readMenu(), '動作模式'), [name]);
      openMenu.close();
    }

    // The settings show the mode of the pet that they were opened from.
    await inMenuOf(0, '管理模式…');
    await showsMode('一般');
    await inMenuOf(1, '管理模式…');
    await showsMode('夜晚');
    // They follow the menu while they are open.
    await inMenuOf(1, '一般');
    assert.equal(modeOf(1), null);
    await showsMode('一般');
    await inMenuOf(1, '夜晚');
    await showsMode('夜晚');
    await inSettings(`document.querySelector('#delete-mode').click()`);
    await showsMode('一般');
    messages.pop();
    await closeSettings();
    current = 0;
  },
  'no more than five pets fit': async () => {
    // The displays of test machines are small.
    await openSettings('Salt & Pepper');
    await slideTo(75);
    await resizingEnds(75);
    await until('the picture has the new size', pictureHas(135));
    for (const count of [3, 4, 5]) {
      await choose('再叫一隻', '史萊姆');
      await until(`${count} pets show`, allReady(count));
    }
    const bounds = windows().map((window) => window.getBounds());
    for (const one of bounds) {
      const others = bounds.filter((other) => other !== one);
      const covered = others.some(
        (other) => other.x <= one.x && other.x + other.width >= one.x + one.width,
      );
      assert.equal(covered, false, 'A pet is hidden behind another one.');
    }
    assert.equal(itemIn(await readMenu(), '再叫一隻（最多 5 隻）').enabled, false);
    openMenu.close();
  },
  'one pet can be sent away': async () => {
    current = 1;
    const [first, second, ...others] = windows();
    await openSettings('Salt & Pepper');
    await choose('收起這隻');
    await until('its window is gone', () => second.isDestroyed());
    await until('its settings are gone', () => settingsWindow() === undefined);
    assert.deepEqual(windows(), [first, ...others]);
    assert.equal(savedPets().length, 4);
    current = 0;
  },
  'a green-screen video becomes a new character': async () => {
    // The first folder has no tool in it.
    folderToOpen = path.join(directory, 'nowhere');
    await choose('新增角色…');
    await until('the folder is refused', () => messages.length === 2);
    assert.match(messages.pop().detail, /找不到去背工具/);
    assert.match(messages.pop().message, /選擇去背工具的資料夾/);
    folderToOpen = path.join(directory, 'tool');
    await choose('新增角色…');
    await showsForm('新增角色');
    messages.pop();
    assert.equal(savedSettings().greenScreen.toolFolder, folderToOpen);
    assert.equal(await inGreenScreen(`document.querySelector('#start').disabled`), true);

    fileToOpen = path.join(directory, 'grey.mp4');
    await submitForm('Salt & Pepper');
    assert.match((await until('the name is refused', () => messages.pop())).detail, /已經有/);
    await submitForm('小藍');
    assert.match((await until('the video is refused', () => messages.pop())).detail, /不是綠色/);
    await showsForm('新增角色');
    fileToOpen = path.join(directory, 'stand.mp4');
    await switching(async () => {
      await submitForm('小藍');
      await startConversion();
    });
    await until('the window closes', () => greenScreenWindow() === undefined);
    const { character } = await inPage('petBridge.getAppearance()');
    assert.equal(character.name, '小藍');
    assert.deepEqual(character.actions.rest, ['idle']);
    assert.equal(petSettings().characterId, character.id);
    assert.deepEqual(messages, []);
  },
  'a green-screen video becomes an action': async () => {
    fileToOpen = path.join(directory, 'warn.mp4');
    const slide = (id, value) =>
      inGreenScreen(`{
        const slider = document.querySelector('#${id}');
        slider.value = '${value}';
        slider.dispatchEvent(new Event('input', { bubbles: true }));
      }`);
    await switching(async () => {
      await addAction({ folder: '特技' });
      await showsPreview();
      // Going back keeps what was filled in, and the settings.
      await slide('feather', 1);
      await inGreenScreen(`document.querySelector('#back').click()`);
      const filled = `document.querySelector('#folder')?.value`;
      await until('the first step shows again', () =>
        addActionWindow() && inAddAction(filled).then((folder) => folder === '特技'),
      );
      await submitAddAction();
      await showsPreview();
      const [width] = greenScreenWindow().getContentSize();
      assert.ok(width > 700);
      const backdrop = () =>
        inGreenScreen(`getComputedStyle(document.querySelector('#stage-area')).backgroundColor`);
      await inGreenScreen(`document.querySelector('[title="綠"]').click()`);
      assert.equal(await backdrop(), 'rgb(0, 255, 0)');
      const press = (id) => inGreenScreen(`document.querySelector('#${id}').click()`);
      const textOf = (id) => inGreenScreen(`document.querySelector('#${id}').textContent`);
      await slide('shrink', 2);
      // Only one frame was changed, which may not be what is wanted.
      await press('convert');
      assert.match(await textOf('convert'), /只改第 1 格/);
      await press('apply-all');
      await slide('frame', 3);
      await slide('shrink', 5);
      await slide('frame', 6);
      await slide('shrink', 4);
      assert.match(await textOf('own-frames'), /36$/);
      await press('apply-all');
      assert.match(await textOf('apply-all'), /蓋掉另外 1 格/);
      await press('drop-own');
      assert.match(await textOf('apply-all'), /第 6 格/);
      assert.equal(await inGreenScreen(`document.querySelector('#shrink').value`), '2');
      await startConversion();
    });
    assert.match((await until('the warning shows', () => messages.pop())).detail, /超出右邊/);
    const { settings, previews, frames } = lastRun();
    assert.equal(settings.shrink, 2);
    assert.equal(settings.feather, 1);
    assert.deepEqual(frames, [{ frame: 3, settings: { ...settings, shrink: 5 } }]);
    assert.deepEqual(previews.at(-1), { frame: 6, settings, patches: [], original: false });
    const { character } = await inPage('petBridge.getAppearance()');
    assert.deepEqual(savedSettings().greenScreen.adjustments[character.id], settings);
    assert.deepEqual(character.actions.rest, ['idle', 'warn']);
    assert.deepEqual(actionsIn(await readMenu())['特技'], ['warn']);
    openMenu.close();
  },
  'some pictures of a folder become an action': async () => {
    const folder = path.join(directory, 'wink 1');
    await mkdir(folder);
    const picture = await inPage(`(async () => {
      const canvas = new OffscreenCanvas(64, 48);
      const context = canvas.getContext('2d');
      context.fillStyle = '#0f0';
      context.fillRect(0, 0, 64, 48);
      return new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer()).toBase64();
    })()`);
    for (let number = 1; number <= 12; number++) {
      await writeFile(path.join(folder, `${number}.png`), Buffer.from(picture, 'base64'));
    }
    fileToOpen = path.join(folder, '7.png');
    await choose('新增動作…');
    const shown = await fillAddAction();
    assert.equal(shown.name, 'wink 1');
    assert.match(shown.text, /全部 12 張，會用 12 張。[^]*會用 12 張，長 0\.5 秒/);
    await until('the pictures play', () =>
      inAddAction(`document.querySelector('#position').value > 2`),
    );
    const type = (id, value) =>
      inAddAction(`{
        const field = document.querySelector('${id}');
        field.value = '${value}';
        field.dispatchEvent(new Event('input', { bubbles: true }));
      }`);
    const isRefused = () => inAddAction(`document.querySelector('#add').disabled`);
    await type('.first', 11);
    await type('.last', 10);
    assert.equal(await isRefused(), true);
    await type('.first', 9);
    assert.equal(await isRefused(), false);
    // The picture that was typed last stays in view.
    assert.equal(await inAddAction(`document.querySelector('#picture-name').textContent`), 'wink 1：9.png');

    // The tool is too old at first. The form stays, so nothing has to be typed again.
    const file = path.join(folderToOpen, 'interface.json');
    const stored = readFileSync(file, 'utf8');
    await writeFile(file, JSON.stringify({ ...JSON.parse(stored), frames: false }));
    answer = 1;
    await submitAddAction();
    assert.match((await until('the reason is shown', () => messages.pop())).detail, /新版/);
    answer = 0;
    await writeFile(file, stored);
    await until('the form is free again', async () => !(await isRefused()));
    await switching(async () => {
      await submitAddAction();
      await showsPreview();
      // What was chosen for the last action of this character.
      assert.equal(await inGreenScreen(`document.querySelector('#shrink').value`), '2');
      await startConversion();
    });
    await until('the window closes', () => greenScreenWindow() === undefined);
    const { list } = lastRun();
    assert.deepEqual(list, {
      rate: 24,
      pictures: [path.join(folder, '9.png'), path.join(folder, '10.png')],
    });
    assert.ok((await characterOf(pet())).actions.rest.includes('wink 1'));
    assert.deepEqual(messages, []);
  },
  'an action is made again with the last pictures and settings': async () => {
    const folder = path.join(directory, 'wink 1');
    const { id } = await characterOf(pet());
    const click = (selector) => inSettings(`document.querySelector('${selector}').click()`);
    const info = () => inSettings(`document.querySelector('#edit-info dl').innerText`);
    const select = async (name) => {
      await until(`"${name}" is listed`, () =>
        inSettings(`!!document.querySelector('[data-managed="${name}"]')`),
      );
      await click(`[data-managed="${name}"]`);
    };
    const typeFirst = (value) =>
      inAddAction(`{
        const field = document.querySelector('.first');
        field.value = '${value}';
        field.dispatchEvent(new Event('input', { bubbles: true }));
      }`);
    await openSettings('小藍');
    await click('[href="#manage"]');
    await select('idle');
    assert.match(await info(), /stand\.mp4/);
    await select('wink 1');
    assert.ok((await info()).includes(folder));
    assert.match(await info(), /第 9 張到第 10 張[^]*每秒 24 張[^]*邊緣內縮 2 像素/);

    // The alignment has to outlast the new video, and the information a new name.
    const placement = { x: 0.1, y: 0, scale: 1, mirrored: true };
    await inSettings(`alignBridge.save({
      reference: null, placements: [['wink 1', ${JSON.stringify(placement)}]],
    })`);
    await select('wink 1');
    await inSettings(`{
      document.querySelector('#action-name').value = 'wink';
      document.querySelector('#action-use').value = 'click';
      document.querySelector('#edit').dispatchEvent(new Event('input', { bubbles: true }));
    }`);
    await savingQuietly(() => click('#save-action'));
    await select('wink');
    assert.match(await info(), /第 9 張到第 10 張/);
    await writeFile(path.join(folderToOpen, 'result.webm'),
      readFileSync('assets/default-pet/slime-animation/hop.webm'));
    await click('#remake-action');
    const shown = await fillAddAction();
    assert.match(shown.text, /重新編輯「wink」[^]*會用 2 張/);
    assert.doesNotMatch(shown.text, /用途|名稱/);
    await typeFirst(8);
    await switching(async () => {
      await submitAddAction();
      await showsPreview();
      assert.equal(await inGreenScreen(`document.querySelector('#shrink').value`), '2');
      await startConversion();
    });
    await until('the window closes', () => greenScreenWindow() === undefined);
    assert.equal(lastRun().list.pictures.length, 3);
    const { character, placements } = await inPage('petBridge.getAppearance()');
    assert.deepEqual(character.actions.click, ['wink']);
    assert.deepEqual(placements, [['wink', placement]]);
    await select('wink');
    assert.match(await info(), /第 8 張到第 10 張/);

    // The pictures were moved, and are chosen again at their new place.
    const moved = path.join(directory, 'moved');
    await rename(folder, moved);
    fileToOpen = path.join(moved, '1.png');
    await click('#remake-action');
    assert.match((await fillAddAction()).text, /會用 3 張/);
    assert.match(messages.pop().message, /找不到「wink」的原始檔案/);
    await inAddAction(`document.querySelector('#cancel').click()`);
    await addActionCloses();

    // Nothing is known about an action that was added before.
    await rm(path.join(profile, 'edits', `${id}.json`));
    await settingsWindow().webContents.reload();
    await select('wink');
    assert.equal(await inSettings(`document.querySelector('#no-edit').hidden`), false);
    await click('#remake-action');
    assert.match((await fillAddAction()).text, /全部 12 張，會用 12 張/);
    assert.match(messages.pop().message, /沒有編輯資訊/);
    await inAddAction(`document.querySelector('#cancel').click()`);
    await addActionCloses();

    // A video has nothing to choose before the background is removed.
    fileToOpen = path.join(directory, 'again.mp4');
    await click('#remake-action');
    await switching(startConversion);
    messages.pop();
    await until('the window closes', () => greenScreenWindow() === undefined);
    await select('wink');
    assert.match(await info(), /again\.mp4/);
    await closeSettings();
    assert.deepEqual(messages, []);
  },
  'areas of the picture are covered before the background is removed': async () => {
    const { id } = await characterOf(pet());
    const press = (id) => inGreenScreen(`document.querySelector('#${id}').click()`);
    const inPanel = (selector) => inGreenScreen(`document.querySelector('${selector}').innerText`);
    const patches = () => inGreenScreen(`document.querySelectorAll('#patch-list li').length`);
    const type = (id, value) =>
      inGreenScreen(`{
        const field = document.querySelector('#${id}');
        field.value = '${value}';
        field.dispatchEvent(new Event('change', { bubbles: true }));
      }`);
    const showsOriginal = () =>
      until('the original shows', () =>
        inGreenScreen(`document.querySelector('#preview-state').textContent.includes('原圖')`),
      );
    /** Drags on the picture, between two places in shares of it. */
    const drag = async (from, to) => {
      const { x, y, width, height } = await inGreenScreen(`(() => {
        const { x, y, width, height } = document.querySelector('#picture').getBoundingClientRect();
        return { x, y, width, height };
      })()`);
      const at = ([across, down]) => ({
        x: Math.round(x + width * across),
        y: Math.round(y + height * down),
      });
      const { webContents } = greenScreenWindow();
      const middle = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
      const button = { button: 'left', clickCount: 1 };
      webContents.sendInputEvent({ type: 'mouseDown', ...button, ...at(from) });
      for (const place of [middle, to]) {
        webContents.sendInputEvent({ type: 'mouseMove', modifiers: ['leftButtonDown'], ...at(place) });
        await delay(50);
      }
      webContents.sendInputEvent({ type: 'mouseUp', ...button, ...at(to) });
      await delay(100);
    };
    const isAbout = (value, expected) =>
      assert.ok(Math.abs(value - expected) < 0.02, `${value} is not about ${expected}`);

    fileToOpen = path.join(directory, 'cover.mp4');
    await addAction();
    await showsPreview();
    assert.equal(await inGreenScreen(`document.querySelector('#reuse-patches').hidden`), true);
    await press('add-rectangle');
    await showsOriginal();
    // A click is not enough to cover anything.
    await drag([0.2, 0.2], [0.2, 0.2]);
    assert.equal(await patches(), 0);
    await drag([0.2, 0.2], [0.6, 0.4]);
    assert.equal(await patches(), 1);
    // Drags without choosing a shape move what is there.
    await drag([0.4, 0.3], [0.5, 0.5]);
    await press('add-ellipse');
    await drag([0.8, 0.1], [0.9, 0.2]);
    await press('pick-color');
    await drag([0.5, 0.95], [0.5, 0.95]);
    await press('patch-sometimes');
    await type('patch-to', 4);
    assert.match(await inPanel('#patch-list'), /1\. 方形（全部）[^]*2\. 橢圓形（第 1–4 格）/);
    // One more, which is removed again.
    await press('add-ellipse');
    await drag([0.1, 0.8], [0.2, 0.9]);
    assert.equal(await patches(), 3);
    await inGreenScreen(`document.querySelector('#overlay').focus()`);
    greenScreenWindow().webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Delete' });
    await until('the patch is gone', async () => (await patches()) === 2);
    await inGreenScreen(`document.querySelector('[name="view"][value="result"]').click()`);
    await switching(startConversion);
    await until('the window closes', () => greenScreenWindow() === undefined);

    const { patches: sent, previews } = lastRun();
    assert.deepEqual(previews.at(-1).patches, sent);
    assert.ok(previews.some(({ original }) => original));
    const [rectangle, ellipse] = sent;
    // The tool shows the middle half of the picture.
    isAbout(rectangle.x, 0.25 + 0.3 * 0.5);
    isAbout(rectangle.y, 0.4);
    isAbout(rectangle.width, 0.2);
    isAbout(rectangle.height, 0.2);
    assert.deepEqual([rectangle.shape, rectangle.color, rectangle.frames], ['rectangle', null, null]);
    assert.deepEqual([ellipse.shape, ellipse.frames], ['ellipse', [[1, 4]]]);
    assert.equal(ellipse.color.length, 3);
    const saved = JSON.parse(readFileSync(path.join(profile, 'edits', `${id}.json`), 'utf8'));
    assert.equal(saved.find(({ action }) => action === 'cover').patches.length, 2);

    // The next action does not start with them, but can use them.
    fileToOpen = path.join(directory, 'cover again.mp4');
    await addAction();
    await showsPreview();
    assert.equal(await patches(), 0);
    await press('reuse-patches');
    assert.equal(await patches(), 2);
    assert.doesNotMatch(await inPanel('#patch-list'), /–/);
    greenScreenWindow().close();
    await until('the window closes', () => greenScreenWindow() === undefined);
    assert.deepEqual(messages, []);
  },
  'a small spot is cleared where it moves to': async () => {
    const { id } = await characterOf(pet());
    const press = (id) => inGreenScreen(`document.querySelector('#${id}').click()`);
    const textOf = (id) => inGreenScreen(`document.querySelector('#${id}').innerText`);
    const listShows = (pattern) =>
      until(`the list shows ${pattern}`, async () => pattern.test(await textOf('patch-list')));
    const hintShows = (pattern) =>
      until(`the hint shows ${pattern}`, async () => pattern.test(await textOf('patch-hint')));
    const showFrame = (frame) =>
      inGreenScreen(`{
        const slider = document.querySelector('#frame');
        slider.value = ${frame};
        slider.dispatchEvent(new Event('input', { bubbles: true }));
      }`);
    /** Clicks on the picture, at a place in shares of it. */
    const click = async (across, down) => {
      const place = await inGreenScreen(`(() => {
        const { x, y, width, height } = document.querySelector('#picture').getBoundingClientRect();
        return {
          x: Math.round(x + width * ${across}),
          y: Math.round(y + height * ${down}),
        };
      })()`);
      const event = { button: 'left', clickCount: 1, ...place };
      const { webContents } = greenScreenWindow();
      webContents.sendInputEvent({ type: 'mouseDown', ...event });
      webContents.sendInputEvent({ type: 'mouseUp', ...event });
    };

    fileToOpen = path.join(directory, 'spots.mp4');
    await addAction();
    await showsPreview();
    await showFrame(5);
    await press('add-spot');
    // Too large, and the person can click again at once.
    await click(0.02, 0.02);
    await hintShows(/太大/);
    await click(0.5, 0.5);
    await listShows(/小塊（第 4–6 格）/);
    // It stays in the view without the background.
    assert.equal(
      await inGreenScreen(`document.querySelector('[name="view"]:checked').value`),
      'result',
    );
    await press('spot-drop');
    await listShows(/小塊（第 4、6 格）/);
    await showFrame(8);
    await press('spot-more');
    await click(0.5, 0.5);
    await listShows(/小塊（第 4、6–9 格）/);
    await inGreenScreen(`{
      const slider = document.querySelector('#spot-tolerance');
      slider.value = 90;
      slider.dispatchEvent(new Event('change', { bubbles: true }));
    }`);
    await until('the tolerance is checked', () =>
      inGreenScreen(`!document.querySelector('#spot-tolerance').disabled`),
    );
    await switching(startConversion);
    await until('the window closes', () => greenScreenWindow() === undefined);

    const { patches, previews, follows } = lastRun();
    assert.deepEqual(previews.at(-1).patches, patches);
    assert.equal(patches.length, 1);
    const [{ points, ...spot }] = patches;
    assert.deepEqual(spot, { shape: 'spot', target: [250, 251, 252], tolerance: 90, color: null });
    assert.deepEqual(points.map(([frame]) => frame), [4, 6, 7, 8, 9]);
    assert.deepEqual(follows.map(({ single }) => single), [false, false, false, true]);
    const saved = JSON.parse(readFileSync(path.join(profile, 'edits', `${id}.json`), 'utf8'));
    const [{ points: kept }] = saved.find(({ action }) => action === 'spots').patches;
    assert.deepEqual(kept[0], { part: 0, frame: 4, x: points[0][1], y: points[0][2] });

    // Spots belong to their video.
    fileToOpen = path.join(directory, 'no spots.mp4');
    await addAction();
    await showsPreview();
    await press('reuse-patches');
    assert.doesNotMatch(await textOf('patch-list'), /小塊/);
    greenScreenWindow().close();
    await until('the window closes', () => greenScreenWindow() === undefined);
    assert.deepEqual(messages, []);
  },
  'places are painted over by hand': async () => {
    const { id } = await characterOf(pet());
    const press = (id) => inGreenScreen(`document.querySelector('#${id}').click()`);
    const list = () => inGreenScreen(`document.querySelector('#patch-list').innerText`);
    const listShows = (pattern) =>
      until(`the list shows ${pattern}`, async () => pattern.test(await list()));
    const set = (id, value) =>
      inGreenScreen(`{
        const slider = document.querySelector('#${id}');
        slider.value = ${value};
        slider.dispatchEvent(new Event('input', { bubbles: true }));
      }`);
    /** Drags on the picture through these places, in shares of it. */
    const paint = async (...places) => {
      const { x, y, width, height } = await inGreenScreen(`(() => {
        const { x, y, width, height } = document.querySelector('#picture').getBoundingClientRect();
        return { x, y, width, height };
      })()`);
      const at = ([across, down]) => ({
        x: Math.round(x + width * across),
        y: Math.round(y + height * down),
      });
      const { webContents } = greenScreenWindow();
      const button = { button: 'left', clickCount: 1 };
      webContents.sendInputEvent({ type: 'mouseDown', ...button, ...at(places[0]) });
      for (const place of places.slice(1)) {
        webContents.sendInputEvent({ type: 'mouseMove', modifiers: ['leftButtonDown'], ...at(place) });
        await delay(50);
      }
      webContents.sendInputEvent({ type: 'mouseUp', ...button, ...at(places.at(-1)) });
      await delay(100);
    };

    fileToOpen = path.join(directory, 'painted.mp4');
    await addAction();
    await showsPreview();
    assert.equal(await inGreenScreen(`document.querySelector('#erase-brush').disabled`), true);
    await press('add-brush');
    await paint([0.2, 0.2], [0.4, 0.4], [0.6, 0.4]);
    await listShows(/筆刷（第 1 格）/);
    // One entry holds the strokes of all frames, and a click is a dot.
    await set('frame', 3);
    // The slider goes through a list of sizes, and starts with the finest one.
    await set('brush-size', 0);
    assert.equal(
      await inGreenScreen(`document.querySelector('#brush-size-text').textContent`),
      '0.05%',
    );
    await set('brush-size', 16);
    await paint([0.5, 0.5]);
    await listShows(/筆刷（第 1、3 格）/);
    await press('erase-brush');
    await paint([0.5, 0.5], [0.5, 0.6]);
    await paint([0.1, 0.1], [0.1, 0.2]);
    await press('brush-undo');
    assert.equal(
      await inGreenScreen(`document.querySelector('[name="view"]:checked').value`),
      'result',
    );
    await switching(startConversion);
    await until('the window closes', () => greenScreenWindow() === undefined);

    const { patches, previews } = lastRun();
    assert.deepEqual(previews.at(-1).patches, patches);
    assert.equal(patches.length, 1);
    const [{ shape, color, strokes }] = patches;
    assert.deepEqual([shape, color], ['brush', null]);
    assert.deepEqual(
      strokes.map(({ frame, size, erase }) => [frame, size, erase]),
      [[1, 0.012, false], [3, 0.05, false], [3, 0.05, true]],
    );
    assert.deepEqual(strokes.map(({ points }) => points.length), [3, 1, 2]);
    const saved = JSON.parse(readFileSync(path.join(profile, 'edits', `${id}.json`), 'utf8'));
    const [kept] = saved.find(({ action }) => action === 'painted').patches;
    assert.deepEqual(kept.strokes.map(({ part, frame }) => [part, frame]), [[0, 1], [0, 3], [0, 3]]);
    assert.deepEqual(messages, []);
  },
  'several folders become one action': async () => {
    const toolFolder = folderToOpen;
    const picture = readFileSync(path.join(directory, 'moved', '1.png'));
    const folders = ['turn 10', 'turn 9'].map((name) => path.join(directory, name));
    for (const folder of folders) {
      await mkdir(folder);
      for (const number of [1, 2, 3]) await writeFile(path.join(folder, `${number}.png`), picture);
    }
    const [ten, nine] = folders;
    const parts = () =>
      inAddAction(`[...document.querySelectorAll('#parts li')].map((row) => [
        row.querySelector('.part-name').textContent,
        row.querySelector('.first').valueAsNumber,
        row.querySelector('.last').valueAsNumber,
      ])`);
    const inPart = (index, code) =>
      inAddAction(`{
        const row = document.querySelectorAll('#parts li')[${index}];
        const type = (name, value) => {
          const field = row.querySelector('.' + name);
          field.value = value;
          field.dispatchEvent(new Event('input', { bubbles: true }));
        };
        ${code};
      }`);
    const press = (id) => inGreenScreen(`document.querySelector('#${id}').click()`);
    const show = (frame, shrink) =>
      inGreenScreen(`{
        const set = (id, value) => {
          const slider = document.querySelector(id);
          slider.value = value;
          slider.dispatchEvent(new Event('input', { bubbles: true }));
        };
        set('#frame', ${frame});
        ${shrink === undefined ? '' : `set('#shrink', ${shrink})`}
      }`);
    const shownPicture = () =>
      inGreenScreen(`document.querySelector('#frame-place').textContent`);

    fileToOpen = path.join(directory, 'moved', '1.png');
    await choose('新增動作…');
    await fillAddAction({ name: '轉身' });
    // One of the chosen folders has no pictures. The others are sorted by number.
    const empty = path.join(directory, 'empty');
    await mkdir(empty);
    folderToOpen = [empty, ...folders];
    await inAddAction(`document.querySelector('#add-folders').click()`);
    assert.match((await until('a folder is refused', () => messages.pop())).detail, /「empty」/);
    await until('the folders are listed', async () => (await parts()).length === 3);
    folderToOpen = toolFolder;
    assert.deepEqual(await parts(), [['moved', 1, 12], ['turn 9', 1, 3], ['turn 10', 1, 3]]);
    await inPart(0, `row.querySelector('.remove').click()`);
    await inPart(0, `type('first', 2)`);
    await inPart(1, `type('last', 1)`);
    await inPart(1, `row.querySelector('.earlier').click()`);
    assert.deepEqual(await parts(), [['turn 10', 1, 1], ['turn 9', 2, 3]]);
    assert.match(
      await inAddAction(`document.querySelector('#range-hint').textContent`),
      /2 個資料夾，會用 3 張/,
    );

    // Only the pictures that are used are shown, each with its own settings.
    await submitAddAction();
    await showsPreview();
    assert.equal(await inGreenScreen(`document.querySelector('#frame').max`), '10');
    await show(3, 7);
    assert.equal(await shownPicture(), 'turn 9：第 3 張');
    // The settings follow their picture when the folders change places.
    await press('back');
    await until('the first step shows again', async () =>
      addActionWindow() && (await parts().catch(() => [])).length === 2,
    );
    await inPart(1, `row.querySelector('.earlier').click()`);
    assert.deepEqual(await parts(), [['turn 9', 2, 3], ['turn 10', 1, 1]]);
    await submitAddAction();
    await showsPreview();
    assert.match(
      await inGreenScreen(`document.querySelector('#own-frames').textContent`),
      /：2$/,
    );
    await show(3);
    assert.equal(await shownPicture(), 'turn 10：第 1 張');
    await switching(async () => {
      await press('convert');
      await startConversion();
    });
    await until('the window closes', () => greenScreenWindow() === undefined);
    const { list, frames } = lastRun();
    assert.deepEqual(list.pictures, [
      path.join(nine, '2.png'),
      path.join(nine, '3.png'),
      path.join(ten, '1.png'),
    ]);
    assert.deepEqual(frames.map(({ frame, settings }) => [frame, settings.shrink]), [[2, 7]]);

    // Making it again starts with the same folders. One of them was moved.
    const moved = path.join(directory, 'turned');
    await rename(ten, moved);
    fileToOpen = path.join(moved, '1.png');
    await openSettings('小藍');
    await inSettings(`document.querySelector('[href="#manage"]').click()`);
    await until('the action is listed', () =>
      inSettings(`!!document.querySelector('[data-managed="轉身"]')`),
    );
    await inSettings(`document.querySelector('[data-managed="轉身"]').click()`);
    assert.match(
      await inSettings(`document.querySelector('#edit-info dl').innerText`),
      /來源 1[^]*turn 9[^]*第 2 張到第 3 張[^]*來源 2[^]*turn 10[^]*另有 1 格/,
    );
    await inSettings(`document.querySelector('#remake-action').click()`);
    await fillAddAction();
    assert.ok(messages.pop().detail.includes(ten));
    assert.deepEqual(await parts(), [['turn 9', 2, 3], ['turned', 1, 1]]);
    await inAddAction(`document.querySelector('#cancel').click()`);
    await addActionCloses();
    await closeSettings();
    assert.deepEqual(messages, []);
  },
  'a cancelled video changes nothing and leaves the menu free': async () => {
    fileToOpen = path.join(directory, 'slow.mp4');
    await addAction();
    await startConversion();
    await until('the progress shows', () =>
      greenScreenWindow() && inGreenScreen(`document.querySelector('#progress').value === 0.5`),
    );
    await choose('新增角色…');
    assert.match((await until('it is refused', () => messages.pop())).message, /還在處理/);
    // Meanwhile another character can be chosen and changed.
    fileToOpen = path.join(directory, 'good.zip');
    await switching(() => choose('匯入角色包…'));
    await inGreenScreen(`document.querySelector('#working .cancel').click()`);
    await until('the window closes', () => greenScreenWindow() === undefined);
    await until('the files are gone', () => !readdirSync(profile).includes('green-screen'));
    assert.deepEqual(messages, []);
  },
  'an imported character is measured once': async () => {
    fileToOpen = path.join(directory, 'wave.mp4');
    await addAction();
    await showsForm('去背工具還不認識「Salt & Pepper」');
    await switching(async () => {
      await submitForm();
      await startConversion();
    });
    await until('the window closes', () => greenScreenWindow() === undefined);
    await switching(async () => {
      await addAction();
      await startConversion();
    });
    await until('the window closes', () => greenScreenWindow() === undefined);
    assert.ok((await characterOf(pet())).actions.rest.includes('wave'));
    assert.deepEqual(messages, []);
  },
  'a transparent video of the whole picture gets the size that the tool gives': async () => {
    const characters = path.join(folderToOpen, 'characters.json');
    await writeFile(characters,
      JSON.stringify([{ name: 'Salt & Pepper', source: [640, 360], crop: [80, 20, 480, 300] }]));
    fileToOpen = path.join(directory, 'tea time.webm');
    await switching(() => addAction({ name: 'whole', use: 'click' }));
    const { placements } = await inPage('petBridge.getAppearance()');
    const { x, y, scale } = new Map(placements).get('whole');
    assert.ok(Math.abs(scale - 360 / 300) < 1e-6, `The size is ${scale}.`);
    assert.ok(Math.abs(y - 40 / 300) < 1e-6, `It moves down by ${y}.`);
    assert.ok(Math.abs(x) < 1e-6, `It moves by ${x}.`);
    await rm(characters);
    assert.deepEqual(messages, []);
  },
  'a start action flies down and lands when it is set to': async () => {
    const ground = pet().getBounds();
    const isVisible = () =>
      inPage(`document.querySelector('#pet').style.visibility !== 'hidden'`);
    let count = flights.length;
    fileToOpen = path.join(directory, 'tea time.webm');
    await switching(() => addAction({ name: 'arrive', use: 'start' }));
    const [flight, ...others] = await flightsAfter(count);
    assert.deepEqual(others, []);
    assertFlew(flight, 'start', ground);
    assert.equal(await isVisible(), true);
    assert.deepEqual(pet().getBounds(), ground);
    assert.deepEqual(actionsIn(await readMenu())['啟動與結束'], ['arrive']);
    openMenu.close();

    await openSettings('Salt & Pepper');
    await inSettings(`document.querySelector('[href="#manage"]').click()`);
    await until('the actions are listed', () =>
      inSettings(`!!document.querySelector('[data-managed="arrive"]')`),
    );
    await inSettings(`document.querySelector('[data-managed="stand"]').click()`);
    assert.equal(await inSettings(`document.querySelector('#flight-rows').hidden`), true);
    await inSettings(`document.querySelector('[data-managed="arrive"]').click()`);
    await until('the landing time can be set', () =>
      inSettings(`!document.querySelector('#contact').disabled`),
    );
    await inSettings(`{
      const slider = document.querySelector('#contact');
      slider.value = 0.5;
      slider.dispatchEvent(new Event('input', { bubbles: true }));
    }`);
    await until('the preview shows that moment', () =>
      inSettings(`document.querySelector('#preview').paused &&
        document.querySelector('#preview').currentTime === 0.5`),
    );
    count = flights.length;
    await inPage('window.isOldPage = true');
    await inSettings(`document.querySelector('#preview-flight').click()`);
    await until('the pet flies', () => flights[count]?.samples.some(([, height]) => height < 0.9));
    await until('the pet leaves its own window', async () => !(await isVisible()));
    // The main process is busy now and then, which must not hold up the flight.
    const until200 = performance.now() + 200;
    while (performance.now() < until200);
    const [preview] = await flightsAfter(count);
    assertFlew(preview, 'start', ground);
    const steps = preview.samples.slice(1).map(([time], index) => time - preview.samples[index][0]);
    assert.ok(Math.max(...steps) < 150, `It stood still for ${Math.max(...steps)} ms.`);
    // It has shown the flight without a change.
    assert.equal(await inPage('window.isOldPage'), true);
    assert.deepEqual((await characterOf(pet())).actions.start, [{ name: 'arrive', contact: null, inPlace: false, direction: 'top' }]);
    count = flights.length;
    await savingQuietly(() => inSettings(`document.querySelector('#save-action').click()`));
    await delay(300);
    assert.equal(flights.length, count);
    assert.deepEqual((await characterOf(pet())).actions.start, [{ name: 'arrive', contact: 0.5, inPlace: false, direction: 'top' }]);
    await closeSettings();

    // The size can change on the way.
    const size = savedPets()[current].size;
    await openSettings('Salt & Pepper');
    count = flights.length;
    await choose('播放動作', '啟動與結束', 'arrive');
    await until('the pet flies', () => flights.length > count);
    await slideTo(size - 10);
    await flightsAfter(count);
    await resizingEnds(size - 10);
    const { y, height } = pet().getBounds();
    assert.ok(height < ground.height);
    assert.equal(y + height, ground.y + ground.height);
    await slideTo(size);
    await closeSettings();
    await resizingEnds(size);
    assert.deepEqual(messages, []);
  },
  'a pet that leaves can interrupt its action': async () => {
    await openSettings('Salt & Pepper');
    const checked = `document.querySelector('[name="leave"]:checked').value`;
    assert.equal(await inSettings(checked), 'keep');
    for (const [value, waits] of [['interrupt', false], ['keep', true]]) {
      await inSettings(`document.querySelector('[name="leave"][value="${value}"]').click()`);
      await until('the choice is saved', () => savedSettings().finishActionOnLeave === waits);
    }
    await closeSettings();
  },
  'an end action flies up and out of the screen': async () => {
    const ground = pet().getBounds();
    let count = flights.length;
    fileToOpen = path.join(directory, 'tea time.webm');
    await switching(() => addAction({ name: 'leave', use: 'end' }));
    // Adding it shows it, and then the pet comes back.
    await until('the pet comes back', () => flights.length === count + 2);
    const [away, back] = await flightsAfter(count);
    assertFlew(away, 'end', ground);
    assertFlew(back, 'start', ground);
    assert.deepEqual((await characterOf(pet())).actions.end, [{ name: 'leave', contact: null, inPlace: false, direction: 'top' }]);

    // One that is sent away flies as well, and is no longer saved.
    const petCount = windows().length;
    count = flights.length;
    await choose('再叫一隻', 'Salt && Pepper');
    await until('it shows', allReady(petCount + 1));
    await flightsAfter(count);
    current = petCount;
    const window = pet();
    const place = window.getBounds();
    count = flights.length;
    // It finishes what it is doing first.
    let hasInterrupted = false;
    window.webContents.on('console-message', ({ message }) => {
      if (message === 'interrupted') hasInterrupted = true;
    });
    await inPage(`{
      const { pause } = HTMLMediaElement.prototype;
      HTMLMediaElement.prototype.pause = function () {
        if (!this.ended) console.log('interrupted');
        return pause.call(this);
      };
    } undefined`);
    await choose('收起這隻');
    assert.equal(savedPets().length, petCount);
    await until('it is gone', () => window.isDestroyed());
    const [last] = await flightsAfter(count);
    assertFlew(last, 'end', place);
    assert.equal(hasInterrupted, false);
    current = 0;
    assert.deepEqual(messages, []);
  },
  'a flight can come from another side': async () => {
    const ground = pet().getBounds();
    const display = screen.getDisplayMatching(ground).bounds;
    await openSettings('Salt & Pepper');
    await inSettings(`document.querySelector('[href="#manage"]').click()`);
    await until('the actions are listed', () =>
      inSettings(`!!document.querySelector('[data-managed="arrive"]')`),
    );
    await inSettings(`document.querySelector('[data-managed="arrive"]').click()`);
    const fly = async (direction, button) => {
      await until('it can be tried out', () =>
        inSettings(`!document.querySelector('#preview-flight').disabled`),
      );
      await inSettings(`{
        const choice = document.querySelector('#direction');
        choice.value = '${direction}';
        choice.dispatchEvent(new Event('input', { bubbles: true }));
      }`);
      const count = flights.length;
      if (button === '#save-action') {
        await savingQuietly(() => inSettings(`document.querySelector('#save-action').click()`));
      }
      await inSettings(`document.querySelector('#preview-flight').click()`);
      const [flight] = await flightsAfter(count);
      const { x, y, width, height } = flight.bounds;
      return { x, y, right: x + width, bottom: y + height, samples: flight.samples };
    };
    const isNear = (a, b) => assert.ok(Math.abs(a - b) <= 2, `${a} is not near ${b}.`);

    const left = await fly('left', '#preview-flight');
    isNear(left.x, display.x);
    isNear(left.y, ground.y);
    isNear(left.right, ground.x + ground.width);
    assert.ok(left.samples.find(([, , across]) => across !== 0)[2] < -0.9);
    assert.equal(left.samples.at(-1)[2], 0);
    assert.ok(left.samples.every(([, up]) => up === 0));
    assert.equal((await characterOf(pet())).actions.start[0].direction, 'top');

    const corner = await fly('top-left', '#save-action');
    isNear(corner.x, display.x);
    isNear(corner.y, display.y);
    isNear(corner.bottom, ground.y + ground.height);
    assert.ok(corner.samples.some(([, up, across]) => up > 0 && Math.abs(up + across) < 0.01));
    assert.deepEqual(corner.samples.at(-1).slice(1).map(Math.abs), [0, 0]);
    assert.equal((await characterOf(pet())).actions.start[0].direction, 'top-left');

    await until('the actions are listed again', () =>
      inSettings(`!!document.querySelector('[data-managed="arrive"]')`),
    );
    await fly('top', '#save-action');
    assert.equal((await characterOf(pet())).actions.start[0].direction, 'top');
    await closeSettings();
    assert.deepEqual(pet().getBounds(), ground);
    assert.deepEqual(messages, []);
  },
  'an action can play at the place of the pet instead': async () => {
    const setMovement = async (action, movement) => {
      await inSettings(`document.querySelector('[data-managed="${action}"]').click()`);
      await inSettings(`{
        const choice = document.querySelector('#movement');
        choice.value = '${movement}';
        choice.dispatchEvent(new Event('input', { bubbles: true }));
      }`);
      assert.equal(
        await inSettings(`document.querySelector('#contact-row').hidden`),
        movement === 'in-place',
      );
      await until('it can be tried out', () =>
        inSettings(`!document.querySelector('#preview-flight').disabled`),
      );
    };
    const isHidden = `document.querySelector('#pet').style.visibility === 'hidden'`;
    const ground = pet().getBounds();
    const count = flights.length;
    await openSettings('Salt & Pepper');
    await inSettings(`document.querySelector('[href="#manage"]').click()`);
    await until('the actions are listed', () =>
      inSettings(`!!document.querySelector('[data-managed="leave"]')`),
    );
    await setMovement('arrive', 'in-place');
    await savingQuietly(() => inSettings(`document.querySelector('#save-action').click()`));
    await until('the actions are listed again', () =>
      inSettings(`!!document.querySelector('[data-managed="leave"]')`),
    );
    assert.equal(await inSettings(`document.querySelector('#movement').value`), 'in-place');

    // Trying it out saves nothing.
    await setMovement('leave', 'in-place');
    await inSettings(`document.querySelector('#preview-flight').click()`);
    await until('the pet is out of sight', () => inPage(isHidden));
    await until('the pet comes back', async () => !(await inPage(isHidden)));
    assert.equal((await characterOf(pet())).actions.end[0].inPlace, false);
    await savingQuietly(() => inSettings(`document.querySelector('#save-action').click()`));
    const { start, end } = (await characterOf(pet())).actions;
    assert.deepEqual(start, [{ name: 'arrive', contact: 0.5, inPlace: true, direction: 'top' }]);
    assert.deepEqual(end, [{ name: 'leave', contact: null, inPlace: true, direction: 'top' }]);
    await closeSettings();

    const petCount = windows().length;
    await choose('再叫一隻', 'Salt && Pepper');
    await until('it shows', allReady(petCount + 1));
    current = petCount;
    const window = pet();
    const startedAt = performance.now();
    await choose('收起這隻');
    await until('it is gone', () => window.isDestroyed());
    // The video has been played to its end.
    assert.ok(performance.now() - startedAt > 900, 'It left too early.');
    current = 0;
    assert.equal(flights.length, count);

    // It flies again, also after the restart.
    await openSettings('Salt & Pepper');
    await inSettings(`document.querySelector('[href="#manage"]').click()`);
    for (const [action, flightCount] of [['arrive', 1], ['leave', 2]]) {
      await until('the actions are listed', () =>
        inSettings(`!!document.querySelector('[data-managed="leave"]')`),
      );
      const before = flights.length;
      await setMovement(action, 'fly');
      await savingQuietly(() => inSettings(`document.querySelector('#save-action').click()`));
      await choose('播放動作', '啟動與結束', action);
      await until('the pet flies', () => flights.length === before + flightCount);
      await flightsAfter(before);
    }
    await closeSettings();
    assert.deepEqual(pet().getBounds(), ground);
    assert.deepEqual(messages, []);
  },
  'everything can be shown in English': async () => {
    const chooseLanguage = async (language, title) => {
      await inSettings(`document.querySelector('[href="#language"]').click()`);
      await inSettings(`document.querySelector('[name="language"][value="${language}"]').click()`);
      if (title === undefined) return;
      await until('the settings show in the language', () =>
        settingsWindow().getTitle() === title && !settingsWindow().webContents.isLoading(),
      );
      assert.equal(savedSettings().language, language);
      const { hash } = new URL(settingsWindow().webContents.getURL());
      assert.equal(hash, '#language');
    };
    // What people named themselves is not translated.
    const names = ['繁體中文', '語言'];
    const assertEnglish = (what, text) => {
      const rest = names.reduce((left, name) => left.replaceAll(name, ''), text);
      assert.ok(rest.trim().length > 0, what);
      assert.doesNotMatch(rest, /[\p{Script=Han}「」，。：（）]/u, what);
    };
    /** All texts of a page, also hidden ones. */
    const allTexts = `[...document.querySelectorAll('body, body *, template')].flatMap((element) => [
      ...[...(element.content ?? element).childNodes]
        .map((node) => element.content ? node.textContent : node.nodeType === 3 ? node.data : ''),
      ...['title', 'aria-label', 'placeholder'].map((name) => element.getAttribute(name) ?? ''),
    ]).join('\\n')`;

    await openSettings('Salt & Pepper');
    // Changes to an action would get lost, so it asks first.
    await inSettings(`document.querySelector('[href="#manage"]').click()`);
    await until('the actions show', () => inSettings(`!!document.querySelector('#action-name').value`));
    await inSettings(`{
      const field = document.querySelector('#action-name');
      field.value += ' 2';
      field.dispatchEvent(new Event('input', { bubbles: true }));
    }`);
    const { actions } = await inSettings('manageBridge.getCharacter()');
    names.push(...actions.flatMap(({ name, folder }) => [name, folder ?? []].flat()));
    names.push(...(await inSettings('settingsBridge.getCharacters()')).map(({ name }) => name));
    answer = 1;
    await chooseLanguage('en');
    assert.match((await until('it asks', () => messages.pop())).message, /還沒儲存/);
    await until('the choice goes back', () =>
      inSettings(`document.querySelector('[name="language"]:checked').value === 'zh-Hant'`),
    );
    answer = 0;
    await chooseLanguage('en', 'Settings: Salt & Pepper');
    assert.match(messages.pop().message, /還沒儲存/);
    for (const [section, isReady] of [
      ['size', 'true'],
      ['timing', 'true'],
      ['tool', 'true'],
      ['language', 'true'],
      ['manage', `document.querySelector('#details').textContent !== ''`],
      ['align', `!document.querySelector('#align-all').disabled`],
    ]) {
      await inSettings(`document.querySelector('[href="#${section}"]').click()`);
      await until(`${section} is ready`, () => inSettings(isReady));
    }
    assertEnglish('settings', await inSettings(allTexts));

    const menu = await readMenu();
    const labels = (items) => items.flatMap((item) => [item.label, ...labels(item.submenu?.items ?? [])]);
    const characters = labelsOf(menu, 'Switch character');
    assert.ok(characters.includes('Slime'));
    names.push(...characters);
    assertEnglish('menu', labels(menu.items).join('\n'));
    openMenu.close();
    await choose('About');
    const { title, message, detail } = await until('about shows', () => messages.pop());
    assertEnglish('about', [title, message, detail].join('\n'));

    const folder = path.join(directory, 'wave');
    await mkdir(folder);
    const picture = readFileSync('assets/default-pet/icon.png');
    for (const number of [1, 2, 3]) await writeFile(path.join(folder, `${number}.png`), picture);
    fileToOpen = path.join(folder, '1.png');
    await choose('Add action…');
    await fillAddAction({ name: 'English' });
    assertEnglish('add action', await inAddAction(allTexts));
    await submitAddAction();
    await until('a frame shows', () =>
      greenScreenWindow() &&
      inGreenScreen(`document.querySelector('#preview-state').textContent.includes('Zoom')`),
    );
    await inGreenScreen(`document.querySelector('#add-rectangle').click()`);
    assertEnglish('green screen', await inGreenScreen(allTexts));
    greenScreenWindow().close();
    await until('the window closes', () => greenScreenWindow() === undefined);

    await chooseLanguage('zh-Hant', '設定：Salt & Pepper');
    await closeSettings();
    assert.deepEqual(messages, []);
  },
  'the settings show the folder of the tool': async () => {
    await openSettings('Salt & Pepper');
    await inSettings(`document.querySelector('[href="#tool"]').click()`);
    const shown = `document.querySelector('#tool-folder').textContent`;
    assert.equal(await inSettings(shown), folderToOpen);
    await rm(path.join(folderToOpen, 'interface.json'));
    await settingsWindow().webContents.reload();
    await until('the problem shows', () =>
      inSettings(`document.querySelector('#tool-problem').textContent.includes('找不到')`),
    );
    await closeSettings();
  },
  'the default character can be chosen again': async () => {
    await switching(() => choose('切換角色', '史萊姆'));
    assert.equal(petSettings().characterId, null);
  },
  'a pet does not fly when it is given a character with a start action': async () => {
    // It is still there after the restart, where it does fly.
    current = 1;
    if ((await characterOf(pet())).id === 'tester') await switching(() => choose('切換角色', '小藍'));
    const count = flights.length;
    await switching(() => choose('切換角色', 'Salt && Pepper'));
    await delay(300);
    assert.equal(flights.length, count);
    current = 0;
  },
  'the default character takes no actions': async () => {
    await choose('新增動作…');
    assert.match((await until('the reason is shown', () => messages.pop())).message, /內建角色/);
  },
};

// The app is started a second time, to see whether the pets come back.
const stepsAfterRestart = {
  'all pets come back where they were': async () => {
    await until('four pets show', allReady(4));
    const place = ({ x, y }) => `${x},${y}`;
    const expected = savedPets().map(({ position }) => place(position)).sort();
    assert.deepEqual(windows().map((window) => place(window.getBounds())).sort(), expected);
    // Only the characters with a start action fly.
    const characters = await Promise.all(windows().map(characterOf));
    const countOf = (use) => characters.filter(({ actions }) => actions[use].length > 0).length;
    assert.ok(countOf('start') > 0);
    assert.equal((await flightsAfter(0)).length, countOf('start'));

    // Quitting waits until the pets have flown away.
    const count = flights.length;
    const leaving = countOf('end');
    app.once('will-quit', () => {
      const ends = flights.slice(count).map(({ samples }) => samples.at(-1)?.[1]);
      if (leaving > 0 && ends.length === leaving && ends.every((height) => height === 1)) {
        console.log('ok: quitting waits until the pets have flown away');
        return;
      }
      console.error('FAILED: the app quit before the pets had flown away:', ends);
      app.exit(1);
    });
    assert.deepEqual(labelsOf(await readMenu(), '再叫一隻'), ['史萊姆', '小藍', 'Salt && Pepper']);
    openMenu.close();
  },
};

app.whenReady().then(async () => {
  try {
    await until('the pet shows', isReady);
    for (const [name, step] of Object.entries(
      process.env.DESK_PET_TEST_RESTARTED ? stepsAfterRestart : steps,
    )) {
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
