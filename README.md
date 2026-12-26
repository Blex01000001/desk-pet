# desk-pet

A desktop pet for Windows, built with Electron.

> Early development. The app currently opens an empty window; the pet itself
> arrives in the next pull requests.

## Planned for version 1

- Transparent, always-on-top pet
- Dragging
- Random actions, including walking left and right
- Right-click menu, with character packs imported from a zip file

## Development

Requires Node.js 22.18 or later and Windows 10 or later.

```sh
npm ci
npm start
```

| Command | What it does |
| --- | --- |
| `npm start` | Builds and opens the app |
| `npm run typecheck` | Checks types |
| `npm test` | Runs the unit tests |
| `npm run check:assets` | Fails if artwork is tracked outside `assets/default-pet/` |
| `npm run smoke` | Starts the built app and checks that its window loads |

## Characters and licensing

The code is released under the [MIT License](LICENSE). Characters are separate
from the app: this repository holds one simple default character only, and every
other character is imported by the user as a zip pack.

Do not commit character packs, or images and videos from them. Their licenses
are decided by their authors. Keep packs outside this folder.
