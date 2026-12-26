# desk-pet

A desktop pet for Windows, built with Electron.

> Early development. The app shows an animated default pet that
> acts at random, walks left and right, and can be dragged with the left mouse
> button. Right-click it for the menu, which also imports characters.

## Planned for version 1

- Transparent, always-on-top pet
- Dragging
- Random actions, including walking left and right
- Right-click menu, with character packs imported from a zip file

## Installing

The installer is for Windows 10 or later (64-bit). It installs for the current
user only and does not need administrator rights.

The installer is not signed, so Windows may show a blue "Windows protected your
PC" screen. If you got the file from this repository, choose **More info**, then
**Run anyway**.

Uninstall it from the Windows settings. Imported characters and settings stay in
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
| `npm run package` | Windows only: builds the installer into `release/` |
| `npm run test:installer` | Windows only, after packaging: installs, opens and uninstalls the app. Stops if desk-pet is already installed |
| `npm run test:menu` | After a build: uses every menu item, including the import, in the running app |
| `npm run test:window` | Windows only, after a build: checks staying on top, click-through and dragging with the real cursor |

## Characters and licensing

The code is released under the [MIT License](LICENSE). The licenses of the
software it includes are installed next to the app, starting with
`THIRD_PARTY_NOTICES.txt`. Characters are separate
from the app: this repository holds one simple default character only, and every
other character is imported by the user as a zip pack.

Do not commit character packs, or images and videos from them. Their licenses
are decided by their authors. Keep packs outside this folder.
