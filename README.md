# desk-pet

A desktop pet for Windows, built with Electron.

> Early development. The app shows an animated default pet that
> acts at random, walks left and right, and can be dragged with the left mouse
> button. Right-click it for the menu, which also creates, imports and exports
> characters, adds actions to them and calls up to five pets at once.

## Planned for version 1

- Transparent, always-on-top pet
- Dragging
- Random actions, including walking left and right
- Right-click menu, with character packs imported from a zip file

## Running the packaged app

The app comes as a zip file for Windows 10 or later (64-bit) and needs no
installation. Extract the whole zip to a folder, then open `desk-pet.exe` in it.

The app is not signed, so Windows may show a blue "Windows protected your PC"
screen. If you got the file from this repository, choose **More info**, then
**Run anyway**.

To remove the app, delete its folder. Imported characters and settings are in
`%APPDATA%\desk-pet`; delete that folder to remove them too.

## Development

Requires Node.js 22.18 or later and Windows 10 or later.

```sh
npm ci
npm start
```

| Command | What it does |
| --- | --- |
| `update-and-start.bat` | Windows only: double-click to switch to the newest `main`, install what changed and open the app |
| `npm start` | Builds and opens the app |
| `npm run typecheck` | Checks types |
| `npm test` | Runs the unit tests |
| `npm run test:start` | Windows only: runs `update-and-start.bat` in a temporary clone |
| `npm run check:assets` | Fails if artwork is tracked outside `assets/default-pet/` |
| `npm run smoke` | Starts the built app and checks that its window loads |
| `npm run render:default-pet` | Renders the default character again, using [ffmpeg](https://ffmpeg.org/) |
| `npm run package` | Builds the zip file for Windows into `release/` |
| `npm run test:package` | Windows only, after packaging: extracts the zip file and opens the app |
| `npm run test:menu` | After a build: uses every menu item, including the import and the alignment, in the running app |
| `npm run test:window` | Windows only, after a build: checks staying on top, click-through and dragging with the real cursor |

## Actions in the menu

**播放動作** lists the actions by category. To choose the categories yourself,
open **開啟動作資料夾**, make a folder for each category there and move the videos
into them:

```text
my-puppy-animation/
├── idle.webm
├── 吃東西/
│   └── cake.webm
└── 跳舞/
    └── spin.webm
```

The name of the folder is the category, and the menu shows the change the next
time it opens. Folders inside these folders are not read, and two videos may not
have the same name. A character pack can hold the same folders. Importing a
character again replaces its folders with those of the pack, so export it first
to keep yours.

Videos that are in no folder are sorted by the app. Reactions to clicks and dragging are
under **互動反應** and walks under **走動**. For the others, the `id` of the entry in
`animations.categories` of the config file that lists the action is used. An
action without one is sorted by its name: `idle-drinking tea` goes under
**吃東西** and `idle-跳舞` under **跳舞**. Names that say nothing are under **日常**.

## Settings

**設定…** in the menu opens the settings of the pet that was right-clicked. The
sections are on the left:

- **大小** makes this pet larger or smaller, from 50% up to the original
  resolution of its video, where one pixel of the video takes one pixel of the
  display. The first resting action decides. On a display with another scale the
  limit differs, and a pet that is too large there is shown smaller.
- **動作切換** applies to all pets. It says whether an action from **播放動作**
  interrupts the current one or waits until it has ended, and whether holding or
  dragging a pet with the left button switches to its drag action or leaves the
  current one alone. While one action waits, choosing another replaces it.
- **對齊動作** lines up the actions of its character, as described below.
- **去背工具** shows and changes the folder of the background-removal tool.

Sizes and choices apply at once and are saved. The alignment has its own
**儲存** button.

## Several pets

Choose **再叫一隻** in the menu and pick a character to add another pet, up to five.
Each pet walks and is dragged on its own, and has its own character, size and
menu. All of them come back at the next start. **收起這隻** removes one pet, and
**結束** closes the app with all of them.

## Characters and licensing

The code is released under the [MIT License](LICENSE). The licenses of the
software it includes are in the app's folder, starting with
`THIRD_PARTY_NOTICES.txt`. Characters are separate
from the app: this repository holds one simple default character only, and every
other character is imported by the user as a zip pack.

To add one action to a character, choose **新增動作…** in the menu, pick a WebM
video (VP9 with transparency) or a green-screen MP4, and say when to play it. The file name
becomes the name of the action, and a video with the same name is replaced.
Added actions are stored with the imported copy only, so importing the
character's original zip again removes them. An exported zip keeps them.

**匯出角色包…** saves the character of the pet as a zip that **匯入角色包…** reads
again, here or on another computer. It holds every action with its folder, the
config file and the saved alignment, in `<id>-alignment.json`. Importing a pack
that has this file replaces the alignment the character had. Other files of the
original pack, such as pictures the app does not use, are not kept by the import
and so are not in the export either. The default character cannot be exported.

## Green-screen videos

**新增角色…** makes a character from a name and one green-screen video of it
standing still. **新增動作…** adds further green-screen MP4 files to it.

Both need a background-removal tool,
[green-screen-tool](https://github.com/Blex01000001/green-screen-tool), which is a
separate program: its video encoder is licensed under the GPL, so it is not part
of this app. That repository holds the code only, without the Python and FFmpeg
it needs to run; its README lists what to add. The app asks for the folder
of the tool once and then runs it in the background, one video at a time.
Closing the window that shows the progress cancels the work.

The size of the character and the place of its feet are measured in the first
video, and the tool uses them for all others, so make those with the same
picture size and distance. For a character that was imported as a zip, the app
asks for its idle green-screen video the first time, or for the name under which
the tool already knows the character.

Tests use `test/green-screen-tool.mjs` in place of the real tool. To connect
another one, see the start of that file and `src/main/green-screen-tool.ts`.

## Lining up the actions of a character

Videos that were made separately often show the character at a different size or
place, so the pet jumps when the action changes. Choose **設定…** in
the menu and then **對齊動作** to correct that for the character of the pet. Pick the action that looks right as
the standard and press **全部自動對齊**, which compares the first frame of every
action. Actions marked **請檢查** start in a different pose and need a look: drag
the character, or change the numbers. **左右翻轉** turns a video around, such as a
walk that faces left. Nothing changes until you press **儲存**.

The videos themselves are never changed. The corrections are kept in
`%APPDATA%\desk-pet\alignments`, also when a pack
without an alignment is imported again, and a video that has been replaced starts without one.

Do not commit character packs, or images and videos from them. Their licenses
are decided by their authors. Keep packs outside this folder.
