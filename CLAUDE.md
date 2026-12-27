# ProtoPad

Browser-based circuit simulator: wire virtual parts on a canvas, write Arduino code, run it live.
The MVP is an Arduino Uno with LEDs, resistors and buttons. Architecture and roadmap: `design.md`.

## Commands

- `npm run dev`: dev server on http://localhost:5173
- `npm run typecheck`, `npm run lint`, `npm test`: fast checks
- `npm run test:e2e`: Playwright against a production build, using the installed Microsoft Edge
- `npm run format`: apply Biome formatting and safe fixes
- `npm run build`: type-check and production build

## Folder structure

| Path            | Owns                                                                             |
| --------------- | -------------------------------------------------------------------------------- |
| `src/canvas/`   | Rendering, parts tray, pan/zoom, dragging, wiring                                |
| `src/parts/`    | Component registry: what each part is and how it behaves                         |
| `src/store/`    | Saved project (circuit and sketch), persistence, live simulation state (Zustand) |
| `src/sim/`      | Netlist solver, AVR emulator, Web Worker and its messages                        |
| `src/editor/`   | CodeMirror editor and compile diagnostics                                        |
| `src/compiler/` | `Compiler` interface and its client                                              |
| `server/`       | Local `arduino-cli` compile service, installed into Vite as a plugin             |
| `emulator/`     | Rust wrapper that builds the ESP32 emulator in `src/sim/esp32/`. Rarely changes  |
| `.tools/`       | Compilers and Rust, about 10 GB. Not in Git                                      |
| `e2e/`          | Playwright tests. Unit tests sit beside their source as `*.test.ts`              |

## Architectural boundaries

1. `src/sim/` never imports React, the store or DOM APIs. It must run in a worker and in Vitest.
2. UI and worker talk only through typed messages. Never run the emulator on the main thread.
3. `useCircuit` holds the saved project only: circuit and sketch. Simulation state lives in `useSimulation`, and view
   state (pan, zoom, selection) in the canvas, so neither enters saves or undo history.
4. Part-specific facts live in `src/parts/`. The tray lists the registry, so only add parts that really simulate. Canvas and simulator code must not branch on part type.
5. Read pin names and positions from the Wokwi element's `pinInfo`. Do not copy them by hand.
6. Only `src/compiler/` knows how code gets compiled. Everything else uses the interface.
7. Store positions in world coordinates. Convert from screen pixels at the event handler.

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
- Commit or push only when asked. Work on a branch once `main` has its first commit.

## Gotchas

- Do not use pointer capture when dragging parts: it swallows the `mouseup` that Wokwi's pushbutton
  needs, leaving it stuck down. Use `startDrag` in `src/canvas/drag.ts`.
- If the dev page goes blank with "does not provide an export" after a save, but the build passes,
  Vite cached a half-written file. Restart the dev server.
- `vite.config.ts` loads `server/`, so imports there need their `.ts` extension.
- `e2e/editor.spec.ts` compiles for real and needs `arduino-cli` with `arduino:avr` (see `README.md`).
  Other tests use the ready-made programs in `src/sim/*.fixture.ts`.
- Everything ProtoPad needs stays inside this folder, in `.tools/`. Paths there are close to Windows' limit
  of 260 characters, so do not nest it deeper.
- Each Python program needs a fresh worker: `src/sim/pi/kernel.py` changes Python for good.
- React's wheel listeners are passive. Zoom needs a native listener.
- The repo is in a OneDrive folder. If installs fail with `EPERM` or `EBUSY`, pause syncing and retry.
