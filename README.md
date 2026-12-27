# desk-pet

A desktop pet for Windows, built with Electron. It stands on top of your other
windows, rests, acts and walks about on its own, and is controlled from its
right-click menu. The menus and windows of the app are in Traditional Chinese.

## Features

- Transparent and always on top; clicks beside the pet reach the window behind it
- Arriving from above the screen and leaving through its top, with actions of your own
- Random actions, walking left and right, reactions to clicks, and dragging with
  the left mouse button
- Up to five pets at once, each with its own character, size and place
- Characters as zip packs that can be imported and exported
- New characters and actions from your own videos: transparent WebM, or
  green-screen MP4 or PNG files with a separate background-removal tool
- A settings window with the size of the pet, how actions interrupt each other,
  a list to find, change and delete the actions of a character, and a tool that
  lines them up

Version 1 is complete, and the app has grown since. There is no published release
yet; the next section says how to get the app.

## Getting the app

It needs Windows 10 or later (64-bit). There are two ways to get it:

- **As a zip file, without installing anything.** Every successful
  [CI run on `main`](https://github.com/Blex01000001/desk-pet/actions/workflows/ci.yml?query=branch%3Amain)
  has the zip under **Artifacts**. Downloading it needs a GitHub account, and
  GitHub deletes it after 90 days. Extract the whole zip to a folder, then open
  `desk-pet.exe` in it.
- **From the source code.** With [Git](https://git-scm.com/) and
  [Node.js](https://nodejs.org/) 22.18 or later, clone this repository and
  double-click `update-and-start.bat`. Each time, it updates to the newest
  `main` and opens the app.

The app is not signed, so Windows may show a blue "Windows protected your PC"
screen. If you got the file from this repository, choose **More info**, then
**Run anyway**.

To remove the app, delete its folder. Imported characters and settings are in
`%APPDATA%\desk-pet`; delete that folder to remove them too.

## The menu

Right-click a pet to open its menu:

| Item | What it does |
| --- | --- |
| **再叫一隻** | Adds another pet with the character you pick |
| **收起這隻** | Removes this pet, unless it is the only one |
| **切換角色** | Gives this pet another character |
| **新增角色…** | Makes a character from a green-screen video |
| **匯入角色包…** | Imports a character from a zip file |
| **匯出角色包…** | Saves the character as a zip file |
| **新增動作…** | Adds a video to the character as an action |
| **開啟動作資料夾** | Opens the folder with the videos of the character |
| **播放動作** | Plays an action of your choice |
| **暫停走動** | Stops this pet from walking about |
| **設定…** | Opens the settings |
| **關於** | Shows the version and the license of the character |
| **結束** | Closes the app with all pets |

The built-in slime cannot be changed or exported, so **匯出角色包…**, **新增動作…**
and **開啟動作資料夾** need another character.

## Several pets

Choose **再叫一隻** in the menu and pick a character to add another pet, up to five.
Each pet walks and is dragged on its own, and has its own character, size and
menu. All of them come back at the next start. **收起這隻** removes one pet, and
**結束** closes the app with all of them.

## Characters

The app comes with one simple character, a slime. Every other character is
imported as a zip pack or made with **新增角色…**.

A character pack holds a config file and WebM videos (VP9 with transparency):

```text
my-puppy.zip
├── my-puppy-config.json
└── my-puppy-animation/
    ├── idle.webm
    ├── spin.webm
    ├── drag.webm
    └── walk.webm
```

```json
{
  "pets": [{ "name": "My puppy" }],
  "animations": {
    "idle": ["idle"],
    "drag": ["drag"],
    "moves": { "actions": [{ "name": "walk" }] },
    "categories": [{ "id": "跳舞", "weight": 1, "actions": ["spin"] }]
  }
}
```

`my-puppy` is the id of the character: English letters, digits, `_` and `-`.
Importing a pack replaces the character that has the same id. The config file
names each video without `.webm`. The pet rests with the `idle` actions and now
and then plays one from `categories`, where a higher `weight` is picked more
often.
Walking videos should face right; the app mirrors them for the other direction.
A pack can be up to 300 MB, with up to 300 videos of at most 64 MB each.

To add one action to a character, choose **新增動作…** in the menu, pick a WebM
video (VP9 with transparency), a green-screen MP4 or a green-screen PNG. A window shows the video
and asks for the name of the action, its category and when to play it: while
resting (**待機**), clicked with the left button (**點擊**), dragged (**拖曳**),
walking (**走路**), arriving (**啟動**) or leaving (**結束**). A click plays one of the actions for clicks at random, and
nothing when the character has none. The window says so when the name is
taken; the video then replaces the one of that action.
**動作管理** in the settings changes and deletes actions.
Added and changed actions are stored with the imported copy only, so importing the
character's original zip again undoes the changes. An exported zip keeps them.

**匯出角色包…** saves the character of the pet as a zip that **匯入角色包…** reads
again, here or on another computer. It holds every action with its folder, the
config file and the saved alignment, in `<id>-alignment.json`. Importing a pack
that has this file replaces the alignment the character had. Other files of the
original pack, such as pictures the app does not use, are not kept by the import
and so are not in the export either.

### Arriving and leaving

A pet with an action for **啟動** flies down from above the screen to its usual place
when the app starts, and when **再叫一隻** adds it. A pet with an action for **結束**
takes off and flies out at the top after **結束** or **收起這隻** in the menu; the app
closes when all pets are away, or at once if you choose **結束** again. When there are
several of these actions, one is picked at random. A character without them appears and
disappears at its place, as the slime does.

In these videos, the character stays in the middle of the picture, and the app moves the
picture. To arrive, it flies on the spot, touches the ground and ends in its resting pose.
To leave, it starts in its resting pose, takes off and goes on flying on the spot. While
such an action plays, the mouse goes through the pet.

The app has to know when the feet touch or leave the ground. It assumes three quarters
of the video for arriving and one quarter for leaving. To correct that, select the action
under **動作管理** in the settings, drag **著地** or **起飛** to that frame and press
**儲存**. **試飛** makes the pet fly once with the time that is set, before it is saved.
**播放動作** also plays the flight; a pet that has left this way comes back. In a config
file, these actions are listed under `animations`:

```json
"start": [{ "name": "arrive", "landing": 3 }],
"end": [{ "name": "leave", "takeoff": 1 }]
```

`landing` and `takeoff` are in seconds and can be left out.

## Green-screen videos

**新增角色…** makes a character from a name and one green-screen video of it
standing still. **新增動作…** adds further green-screen MP4 files to it.

**新增動作…** also takes an action as PNG files, one per picture, that are together
in a folder of their own. Pick any of them: the app reads all PNG files of the
folder, in the order of the numbers in their names. The window then plays them and
asks for the first and the last picture to use and for the number of pictures per
second, which is 24 unless you change it.

**加入資料夾…** in that window adds more folders, also several at once, to join them
to one action. They are played in the order of the list, which the arrows change,
and each has its own first and last picture. All pictures have to be the same size.
The next step shows only the pictures that are used.

Both need a background-removal tool,
[green-screen-tool](https://github.com/Blex01000001/green-screen-tool), which is a
separate program: its video encoder is licensed under the GPL, so it is not part
of this app. That repository holds the code only, without the Python and FFmpeg
it needs to run; its README lists what to add. The app asks for the folder
of the tool once and then runs it in the background, one video at a time.
Closing the window that shows the progress cancels the work. An older version of
the tool is refused with a message.

Before the background is removed, a window shows how single frames will look. Put
black, white, green or another color behind the character and zoom in with the
mouse wheel to find leftovers, then adjust:

- **邊緣內縮** moves the outline inwards by up to 10 pixels, which removes a rim of
  leftover pixels.
- **邊緣柔化** blurs the outline.
- **清除殘留** clears faint spots of the background.
- **補實角色** fills parts of the character that turned see-through.
- **去綠邊範圍** sets how deep below the outline green is taken out of the colors.
- A checkbox decides whether watermarks in two corners are removed.

Something that stands at a fixed place, and that is not green, can be covered under
**修補**. Press **＋ 方形** or **＋ 橢圓形** and drag over it on the original picture. The
area gets the color of the green screen and disappears with it, or a color picked from
the picture, to hide a spot on the character. It is used for all frames unless you
choose a span. The place is fixed, so the area also covers the character when it moves
there. **沿用上次的修補** adds the areas of the last action of the character.

Small spots on the character that stay, such as white specks, can be cleared with
**點選清除**: press it and click the spot. The tool looks for the same spot in the frames
before and after, and the list shows where it was found. **這一格不清** leaves out the
frame in view, and **補點漏掉的格** adds frames that were missed with another click. A
spot becomes transparent, or gets a color. **顏色範圍** tells how much its color may
differ. Areas that are too large are refused, because they are likely to be a part of the
character.

What cannot be clicked because its surroundings look alike can be painted over with
**筆刷**. A stroke only counts for the frame in view. **復原筆刷** brings back what was
painted too far, and **退一筆** takes back the last stroke.

An older version of the tool cannot do these, and the window says so.

The settings below belong to the frame in view. Adjust one frame until it looks right and
press **把第 N 格的設定套用到全部**, then go through the video and correct the frames
that need something else. The settings of a frame can also be applied to a span of
frames. Settings that were made for other frames are only overwritten after asking.

In **新增動作…** this is the second step: **下一步** leads to it and **上一步** back,
and both keep what was entered. **開始去背** then works on the whole video. The next
action of the same character starts with the settings for all frames.

The app remembers what each of these actions was made from: the video or folders,
the first and last picture of each, the pictures per second, the covered areas and the
settings above.
**動作管理** in the settings shows this, and **重新編輯…** there starts from it to make
the action again. The new video replaces the old one and keeps its alignment. The
original files are not copied, so leave them where they are; the app asks for them
when they are gone. It also asks for actions that were added before the app
remembered this. The information is kept in `%APPDATA%\desk-pet\edits` and is not
part of an exported pack.

The size of the character and the place of its feet are measured in the first
video, and the tool uses them for all others, so make those with the same
picture size and distance. For a character that was imported as a zip, the app
asks for its idle green-screen video the first time, or for the name under which
the tool already knows the character.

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

Videos that are in no folder are sorted by the app. Actions for clicks and
dragging are under **互動反應**, walks under **走動** and flights under **啟動與結束**. For the others, the `id` of the entry in
`animations.categories` of the config file that lists the action is used. An
action without one is sorted by its name: `idle-drinking tea` goes under
**吃東西** and `idle-跳舞` under **跳舞**. When the name says
nothing either, it goes under **日常**, or under **其他** if the config file does not
list it at all.

## Lining up the actions of a character

Videos that were made separately often show the character at a different size or
place, so the pet jumps when the action changes. Choose **設定…** in the menu and
then **對齊動作** to correct that for the character of the pet. Pick the action
that looks right as the standard and press **全部自動對齊**, which compares the first frame of every
action. Actions marked **請檢查** start in a different pose and need a look: drag
the character, or change the numbers. **左右翻轉** turns a video around, such as a
walk that faces left. Nothing changes until you press **儲存**.

Transparent videos that show the whole picture, such as those from the
[PNG Video Editor](https://github.com/Blex01000001/green-screen-tool), need no
correction. When the background-removal tool knows the character, the pet shows
them at the same size and place as the videos that the tool cuts out for it,
where the empty space around the character is cut off. This works for videos
with exactly as many pixels as the one that the tool measured, unless the
character takes up less than about half of the picture. **還原這支** goes back to
this size and place after a change.

The videos themselves are never changed. The corrections are kept in
`%APPDATA%\desk-pet\alignments`, also when a pack without an alignment is
imported again, and a video that has been replaced starts without one.

## Settings

**設定…** in the menu opens the settings of the pet that was right-clicked. The
sections are on the left:

- **大小** makes this pet larger or smaller, from 50% up to the original
  resolution of its video, where one pixel of the video takes one pixel of the
  display. The first resting action decides. On a display with another scale the
  limit differs, and a pet that is too large there is shown smaller.
- **動作切換** applies to all pets. It says whether an action from **播放動作**
  interrupts the current one or waits until it has ended, and whether the
  left button interrupts it: then a click plays an action for clicks at once, and
  holding or dragging a pet switches to its drag action. Otherwise the action for
  clicks waits, and holding or dragging leaves the current action alone. While one action waits, choosing another replaces it.
- **動作管理** lists the actions of its character. Search them by name, category or
  use, and select one to see its video. You can rename it, change when it is
  played, move it to another category, give it another video or delete it.
  **儲存** applies changes to the fields. The video of a deleted action goes to the
  recycle bin. For an action made from a green-screen video or PNG files it also
  shows what it was made from, and **重新編輯…** makes it again, as described above.
  The category is the folder of the video, as described above;
  leave it empty to let the app sort the action. The built-in slime can only be
  looked at.
- **對齊動作** lines up the actions of its character, as described above.
- **去背工具** shows and changes the folder of the background-removal tool.

Sizes and choices apply at once and are saved. The actions and the alignment
have their own **儲存** buttons.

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
| `npm run test:menu` | After a build: uses every menu item, including the import and the settings, in the running app |
| `npm run test:window` | Windows only, after a build: checks staying on top, click-through and dragging with the real cursor |

Tests use `test/green-screen-tool.mjs` in place of the real tool. To connect
another one, see the start of that file and `src/main/green-screen-tool.ts`.

## License

The code and the default character are released under the [MIT License](LICENSE).
The licenses of the software the app includes are in its folder, starting with
`THIRD_PARTY_NOTICES.txt`.

Other characters are not part of this repository, and their licenses are decided
by their authors. Do not commit character packs, or images and videos from them.
Keep packs outside this folder.
