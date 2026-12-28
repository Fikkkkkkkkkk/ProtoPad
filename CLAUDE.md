# ProtoPad

Browser-based circuit simulator: wire virtual parts on a canvas, write Arduino code, run it live.
The MVP is an Arduino Uno with LEDs, resistors and buttons. Architecture and roadmap: `design.md`.

## Commands

- `npm run dev`: dev server on http://localhost:5173
- `npm run typecheck`, `npm run lint`, `npm test`: fast checks
- `npm run test:e2e`: Playwright against a production build, using the installed Microsoft Edge
- `npm run build:demo`, `npm run test:demo`: the version for a website, in `dist-demo/`, and its tests in `e2e/demo/`
- `npm run format`: apply Biome formatting and safe fixes
- `npm run normalize -- <component>`: make a component's `visual.svg` and pins from the original drawing
- `npm run screenshots`: take the pictures for `README.md` from the running dev server
- `npm run build`: type-check and production build

## Folder structure

| Path            | Owns                                                                                    |
| --------------- | --------------------------------------------------------------------------------------- |
| `components/`   | One folder per part: `source.json`, `definition.json` and the generated `visual.svg`    |
| `scripts/`      | `normalize.ts`, which makes those drawings from Fritzing's                              |
| `examples/`     | Projects that come with ProtoPad, as files saved by it. All appear in the Examples list |
| `src/canvas/`   | Rendering, parts tray, pan/zoom, dragging, wiring                                       |
| `src/parts/`    | Component registry: what each part is and how it behaves                                |
| `src/store/`    | Saved project (circuit and sketch), persistence, live simulation state (Zustand)        |
| `src/sim/`      | Netlist solver, AVR emulator, Web Worker and its messages                               |
| `src/editor/`   | CodeMirror editor and compile diagnostics                                               |
| `src/compiler/` | `Compiler` interface and its client                                                     |
| `server/`       | Local `arduino-cli` compile service, installed into Vite as a plugin                    |
| `docs/`         | `guide.md` and `setup.md` for users, and `images/`, made by `scripts/screenshots.ts`    |
| `emulator/`     | Rust wrapper that builds the ESP32 emulator in `src/sim/esp32/`. Rarely changes         |
| `.tools/`       | Compilers and Rust, about 12 GB. Not in Git                                             |
| `e2e/`          | Playwright tests. Unit tests sit beside their source as `*.test.ts`                     |

## Architectural boundaries

1. `src/sim/` never imports React, the store or DOM APIs. It must run in a worker and in Vitest.
2. UI and worker talk only through typed messages. Never run the emulator on the main thread.
3. `useCircuit` holds the saved project only: circuit and sketch. Simulation state lives in `useSimulation`, and view
   state (pan, zoom, selection) in the canvas, so neither enters saves or undo history.
4. Part-specific facts live in `src/parts/`. The tray lists the registry, so only add parts that really simulate. Canvas and simulator code must not branch on part type.
5. Read pin names and positions from the element's `pinInfo`. For `components/`, the script measures the
   positions. Never copy or correct them by hand.
6. Only `src/compiler/` knows how code gets compiled. Everything else uses the interface.
7. Store positions in world coordinates. Convert from screen pixels at the event handler.

## Component drawings

- Never draw hardware by hand or make up SVG shapes for it. Use the breadboard view from
  [Fritzing's parts](https://github.com/fritzing/fritzing-parts) (`svg/core/breadboard/`), or `@wokwi/elements`.
- For Raspberry Pi boards, use `fritzing/fritzing-parts` or `adafruit/Fritzing-Library`, not Wokwi. As of December
  2026 neither has a Pico, Pico W, Pi 5 or Pi Zero 2 W. Fritzing's `controller_pico` is another product.
  Our Pico comes from Raspberry Pi's own download, whose terms are in `CREDITS.md`.
- Adafruit's parts are zip files (`.fzpz`). Put their breadboard drawing into the component's folder as `original.svg`.
- The canvas has 10 px per 2.54 mm (`GRID` in `src/parts/grid.ts`). Every pin of a component is on a whole step of
  that grid, and `npm run normalize` fails if one is not.
- To add a component: write `source.json` (file, commit, scale, connector names) and `definition.json` (name,
  category, pin types, electrical model), run the script, then list it in `src/parts/components.ts`,
  `src/parts/componentElement.ts` and the registry. Look at the result, also on a breadboard.
- Never edit `visual.svg`. Change `source.json` or the script instead.
- Record every drawing, font and library in `CREDITS.md`, with its licence and our changes. Fritzing's drawings are
  CC BY-SA 3.0, so ours made from them are too.

## Interface design

- Model it after professional tools such as KiCad, Linear and VS Code: dense, quiet and dark.
- Take colours from the variables in `src/app.css`: neutral slate surfaces, one accent colour.
- Crisp 1 px borders, corners of 3 px at most, no shadows on panels.
- JetBrains Mono for code, the serial monitor and labels of pins.
- Muted, authentic colours for circuit boards and parts.
- No decorative gradients and no bouncy or playful animations. Movement and glow only show what the circuit does.

## Coding standards

- Strict TypeScript. No `any` and no non-null `!`; narrow or throw with a useful message.
- Named exports, function components, and small pure functions for geometry and circuit logic.
- Validate data from outside the app: saved files, server responses.
- Comments explain why, not what.
- Biome formats and lints. ESLint is not used: `typescript-eslint` did not support TypeScript 7
  when the project started.
- Ask before adding a runtime dependency.

## Workflow

- Work on one roadmap phase at a time and do not build ahead of it.
- Logic gets unit tests. Canvas interactions get a Playwright test.
- Before calling work done, run typecheck, lint, unit tests and e2e, and look at UI changes in a browser.
- Update `design.md` in the same change when a decision in it changes.
- `README.md` is for people who browse the repo, so keep it short: details go into `docs/`. When boards, parts or
  features are added, update its lists there and run `npm run screenshots` while the dev server runs, then look at the pictures in `docs/images/`.
- Commit or push only when asked. Work on a branch once `main` has its first commit.

## Gotchas

- Do not use pointer capture when dragging parts: it swallows the `mouseup` that Wokwi's pushbutton
  needs, leaving it stuck down. Use `startDrag` in `src/canvas/drag.ts`.
- If the dev page goes blank with "does not provide an export" after a save, but the build passes,
  Vite cached a half-written file. Restart the dev server.
- `vite.config.ts` loads `server/`, so imports there need their `.ts` extension.
- `card`, `editor`, `examples`, `sensors`, `displays`, `lights`, `mega`, `graph`, `moreParts`, `motors`, `multimeter` and `screen` in `e2e/` compile for real and need `arduino-cli` with `arduino:avr` and
  the libraries in `README.md`.
  Other tests use the ready-made programs in `src/sim/*.fixture.ts`.
- Everything ProtoPad needs stays inside this folder, in `.tools/`. Paths there are close to Windows' limit
  of 260 characters, so do not nest it deeper.
- Each Python program needs a fresh worker: `src/sim/pi/kernel.py` changes Python for good.
- React's wheel listeners are passive. Zoom needs a native listener.
- If the repo is in a synced folder, such as OneDrive, and installs fail with `EPERM` or `EBUSY`, pause syncing and retry.
