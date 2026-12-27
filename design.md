# ProtoPad MVP design

## Goal

A user places an Arduino Uno, LED, resistor and button, wires them, writes a sketch, presses Run,
and sees the LED respond to the code and the button.

**Not in the MVP:** analog circuit solving (SPICE), breadboards, ESP32, Pico, Raspberry Pi, accounts,
sharing and public hosting.

## Overview

```
 Component registry ──► Canvas ◄──► Circuit store ──► Netlist
                          ▲                              │
                          │ part states                  ▼
 Editor ──► Compiler ──► HEX ──────────────► Simulation worker (avr8js)
```

**Status:** Phase 1 is built: canvas, wiring, registry, store and local saving. The rest is planned.

## Canvas and wiring engine

- Parts are HTML custom elements from `@wokwi/elements`, inside one transformed "world" layer.
- Wires are an SVG layer in the same world, so both share a single pan/zoom transform. Pin targets
  sit above the wires so that a connected pin stays clickable.
- `screen = world * zoom + offset`; pan and zoom are local canvas state.
- Click a pin, optionally click the canvas to add bends, then click a second pin. Bends cannot be
  edited afterwards yet.
- Wires connect two pins and may have bend points. Endpoints are stored as pin references, not
  coordinates, so wires follow parts when they move.

We chose this over Konva, which cannot draw HTML elements, and React Flow, whose node-graph model
fits breadboards and free-form wire bends poorly.

## Component registry

`src/parts/registry.ts` maps a part type to its label, custom element and attributes. In Phase 2,
definitions gain electrical behaviour:

- which pins are connected inside the part, given its state (a pressed button joins its contacts)
- how net levels become visual state (an LED lights when its anode is high and cathode is low)

Pins come from each element's `pinInfo`. Names sharing a prefix before the dot, such as `GND.1` and
`GND.2`, are connected internally.

## State management

| State                                     | Lives in         | Saved | Undo                                    |
| ----------------------------------------- | ---------------- | ----- | --------------------------------------- |
| Parts, wires, sketch source               | Zustand store    | Yes   | Parts and wires; the editor has its own |
| Pan, zoom, selection                      | Canvas component | No    | No                                      |
| Pin levels, LED brightness, serial output | Simulation layer | No    | No                                      |

Saved document shape:

```ts
interface CircuitDoc {
  version: 1;
  parts: { id: string; type: PartType; x: number; y: number }[];
  wires: { id: string; from: PinRef; to: PinRef; points: { x: number; y: number }[] }[];
}
interface PinRef {
  partId: string;
  pin: string;
}
```

Saves go to `localStorage` after every change and are validated on load. An unreadable save is kept
under a second key and the starter circuit loads instead. A dragged part's position stays in the
canvas until release, so a drag is one undo step. Undo history is not saved.

## Simulation loop

1. Build a netlist: group connected pins into nets with union-find.
2. The worker loads the HEX into `avr8js` and runs it in short slices, paced to the Uno's 16 MHz.
   Slices keep the worker free to receive input and Stop messages.
3. When output pins change, the worker sends batched updates, at most once per display frame.
4. The main thread resolves net levels and updates part visuals.
5. Button presses change the netlist, and new input levels go back to the worker.

If the computer cannot keep up, the simulation slows down and reports its speed; it does not skip
cycles. Messages:

```ts
type ToWorker =
  { type: 'start'; hex: string } | { type: 'stop' } | { type: 'input'; pin: string; high: boolean };
type FromWorker =
  | { type: 'pins'; levels: Record<string, number> } // duty cycle 0..1 since the last update
  | { type: 'serial'; text: string }
  | { type: 'speed'; ratio: number };
```

**Electrical model:** nets are high, low or floating. Resistors count as connections when tracing
nets, except that a pull-up or pull-down must lose to a direct connection. We can warn about an LED
without a resistor or a short from 5V to GND, but do not calculate voltage or current.

## Code editor and compiler

CodeMirror 6 with C++ highlighting. Compile errors appear at their line.

```ts
interface Compiler {
  compile(
    source: string,
  ): Promise<
    { ok: true; hex: string } | { ok: false; diagnostics: { line: number; message: string }[] }
  >;
}
```

The first implementation calls a local Node service that runs `arduino-cli` for `arduino:avr:uno`.
The service must:

- listen on `127.0.0.1` only, and reject requests from origins other than the app
- start `arduino-cli` with an argument list, never through a shell
- use a fresh temporary directory per build, with source size and time limits

This is for local use. Compiling strangers' code publicly needs real sandboxing. An in-browser
WebAssembly compiler could later replace the service through the same interface; the one we found,
`@horang-corp/avr-gcc-wasm`, was a 55 MB proof of concept in December 2026.

## Roadmap

| Phase                | Delivers                                                         | Done when                                           |
| -------------------- | ---------------------------------------------------------------- | --------------------------------------------------- |
| 0. Foundation        | Tooling, docs, canvas shell                                      | Parts can be added, dragged, panned and zoomed      |
| 1. Wiring            | Pins, wires, select, delete, undo/redo, local save               | An Uno + LED + resistor circuit survives a reload   |
| 2. Run code          | Worker with a precompiled Blink, then editor and compile service | An edited Blink sketch changes the LED's blink rate |
| 3. Interaction (MVP) | Button input, serial monitor, PWM brightness                     | A button controls an LED through user code          |
| 4. More parts        | Breadboard, potentiometer, buzzer, servo, display                | Each part is added through the registry             |
| 5. More boards       | Pico via `rp2040js`; ESP32 research                              | Pico runs Blink                                     |
| Later                | Raspberry Pi as Python with simulated GPIO                       | To be scoped                                        |

## Main risks

- **Real-time speed:** measure the emulator early in Phase 2, on a slow laptop too.
- **Compile setup:** users need `arduino-cli` until compilation moves into the browser or a server.
- **Electrical accuracy:** the model is simplified. The interface must not imply otherwise.
