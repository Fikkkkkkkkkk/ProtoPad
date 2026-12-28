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
 Editor ──► Compiler ──► program ──────────► Simulation worker (avr8js, rp2040js, esp32sim, Python)
```

**Status:** Phases 1 to 4 are built, and phase 5: both Nanos, the Mega, the Pico, the ESP32 and the Raspberry Pi.

## Canvas and wiring engine

- Parts are HTML custom elements, our own from `components/` or from `@wokwi/elements`, inside one transformed
  "world" layer.
- **Grid:** 10 px at zoom 1 are 2.54 mm (0.1 inch). Parts snap to it by their first pin, and so do the bends of
  wires. Wokwi's drawings have 9.6 px per 2.54 mm, so the canvas enlarges them. Their pins may be a little off.
- Wires are an SVG layer in the same world, so both share a single pan/zoom transform. Pin targets
  sit above the wires so that a connected pin stays clickable.
- `screen = world * zoom + offset`; pan and zoom are local canvas state.
- Click a pin, optionally click the canvas to add bends, then click a second pin. A selected
  wire has handles that add, move or (double-click) remove bends.
- Wires connect two pins and may have bend points. Endpoints are stored as pin references, not
  coordinates, so wires follow parts when they move.
- Parts can be turned in steps of 90 degrees, around their top left corner. Turning in the editor
  moves that corner as well, so that the middle stays in place.
- Legs near the holes of a breadboard are pulled in. Which legs are plugged in follows from the
  positions, so it is not saved. Moving a breadboard takes along what is plugged into it.
- Breadboards and their holes are drawn below everything else, so that a plugged part covers its
  holes and can still be operated.
- A new wire is red if it carries power, black if ground, and otherwise the least used of the other
  colours. The colour is saved by name, and users can change it.

We chose this over Konva, which cannot draw HTML elements, and React Flow, whose node-graph model
fits breadboards and free-form wire bends poorly.

## Component registry

`src/parts/registry.ts` maps a part type to its label, tray category, custom element and
attributes, and to its electrical behaviour:

- pins it holds at a fixed level (`supplies`) or joins through a resistance (`resistance`), whose value the user can change
- how pin levels become visual state (`visual`): an LED's brightness is anode minus cathode, less with much
  resistance
- pins that it joins, such as while pressed (`contacts`), and taps that slide along a resistance
  (`dividers`), both depending on how the user has set the part
- how the user operates it (`controls`), and where, if the rest of it is for dragging (`grip`)
- on boards, which one it is and the pins that the program controls (`board`)
- on breadboards, that its pins are holes for the legs of other parts (`holes`)
- for parts that react to the timing of signals, which simulation they need (`device`)

### Components

A part that has a folder in `components/` is described by files instead of code:

| File              | Contains                                                                          | Written by                               |
| ----------------- | --------------------------------------------------------------------------------- | ---------------------------------------- |
| `source.json`     | Which Fritzing file, at which commit, its scale, and our names for its connectors | Hand                                     |
| `definition.json` | Name, category, size, pins with type and position in grid steps, electrical model | Hand; script fills in size and positions |
| `visual.svg`      | The normalized drawing                                                            | `scripts/normalize.ts`                   |

The script opens the original in a browser, as only that knows where shapes end up. It finds the connectors,
moves and scales the drawing so that each is on a whole grid step, removes what is not needed, and stops if a pin
does not fit. `src/parts/componentElement.ts` turns the files into a custom element, and `component()` in the
registry turns the electrical model (`board`, `led`, `switch` or `holes`) into behaviour. A `module` says in the registry what it does.

- The Uno's header from SCL to pin 8 is 1 mm off the 2.54 mm grid in reality. Ours is moved onto it, so that
  every pin follows the same rule.
- Parts without a folder there use Wokwi's elements. The Pico is Raspberry Pi's own drawing, as neither Fritzing's nor
  Adafruit's library has one. They also lack the Pico W, Pi 5 and Pi Zero 2 W.
- The holes of the breadboard's rails are also moved by 1 mm, to be in line with the columns.
- We chose files over code so that adding a part needs little more than data. The registry keeps what data cannot
  say, such as how a joystick springs back.
- Fritzing's drawings are CC BY-SA 3.0, which also covers our versions. `CREDITS.md` lists them.

### Pins and tray

Pins come from each element's `pinInfo`. Names sharing a prefix before the dot, such as `GND.1` and
`GND.2`, are connected internally. Voltages such as `3.3V` are the exception. The strips of the
breadboard work the same way: `10t.f` to `10t.j` are one strip, and the letters are
those printed on the board.

The parts tray lists the registry by category, so a new entry appears there by itself. Only parts that
the simulator can run belong in it. Two entries may share an element, as the LED colours do. Saved
circuits refer to parts by registry key, so keys are never renamed. A clicked part goes to a free
spot in view, using the size measured from its preview.

## Interface design

It is modelled after professional tools such as KiCad, Linear and VS Code: dark slate surfaces, 1 px borders,
JetBrains Mono for code, serial text and pin labels, and muted colours. There are no decorative gradients or playful
animations. What glows or moves shows the state of the circuit. The colours are variables in `src/app.css`, and
`src/editor/theme.ts` uses them for the editor.

## State management

| State                                                      | Lives in              | Saved | Undo                                    |
| ---------------------------------------------------------- | --------------------- | ----- | --------------------------------------- |
| Project name, parts, wires, sketch and Python source       | Zustand store         | Yes   | Parts and wires; the editor has its own |
| Pan, zoom, selection                                       | Canvas component      | No    | No                                      |
| Pin levels, controls, device states, speed, errors, serial | `useSimulation` store | No    | No                                      |

Saved document shape:

```ts
interface CircuitDoc {
  name?: string; // empty until the user names the project
  version: 4; // `src/store/upgrade.ts` converts older ones, which had other drawings and scales
  parts: { id: string; type: PartType; x: number; y: number }[];
  wires: {
    id: string;
    from: PinRef;
    to: PinRef;
    points: { x: number; y: number }[];
    color?: WireColor;
  }[]; // always saved; older saves lack it
  sketch: string; // optional when loading: saves from before the editor lack it
  python: string; // the program for boards that run Python; also optional
}
interface PinRef {
  partId: string;
  pin: string;
}
```

**Project files** have the same contents, so `parseCircuit` checks and converts them as well. Saving is a download,
which works in every browser; the File System Access API would allow saving over the same file, but only in Edge and
Chrome, and tests cannot operate its window. `src/store/projectFile.ts` remembers what is in the file, and asks before
replacing a project that differs from it. The examples in `examples/` are such files too: to add one, save it there.
Opening a project stops the program, forgets undo steps, and brings all parts into view.

Saves go to `localStorage` after every change and are validated on load. An unreadable save is kept
under a second key and the starter circuit loads instead. A dragged part's position stays in the
canvas until release, so a drag is one undo step. Undo history is not saved. The sketch is saved with the
circuit, but has its own undo history in the editor.

## Simulation loop

1. The worker creates the board's emulator, `avr8js` for the Uno, `rp2040js` for the
   Pico or `esp32sim` for the ESP32, and runs the program in short slices.
   Slices keep the worker free to receive input.
2. When output pins change, the worker sends one update per slice, about 60 a second.
3. The main thread groups connected pins into nets with union-find, resolves their levels and updates
   part visuals. Rewiring while running takes effect at once.
4. Servos, buzzers and displays depend on the exact timing of signals, which averaged levels hide. They
   are simulated in the worker (`src/sim/devices.ts`), which is told what each of their pins is
   connected to and reports an angle, a pitch or the text. `src/sound.ts` plays the pitch.
   Sensors (`src/sim/sensors.ts`) also answer: they drive a pin at exact moments, for which each board
   offers `at` and `setSignals`. This is how the DHT22 sends its bits and the HC-SR04 its echo.
   Displays with I2C (`src/sim/displays.ts`) get whole bytes from the board's I2C hardware through `setI2c`.
   Only parts on the pins that the program uses, with power and the right address, answer. Some programs set
   the pins themselves, as the Pico's `Wire` does to look for parts. `src/sim/i2cWires.ts` follows those.
   SPI works the same way, with `setSpi` and `src/sim/spiWires.ts`, except that a part listens while its CS pin is low.
5. Stop terminates the worker.
6. Pressing a button or rewiring changes the netlist. The levels at the board's input pins go back to
   the worker, which also applies the internal pull-ups that `avr8js` lacks.
7. The serial graph reads its numbers from the kept text (`src/serialNumbers.ts`), so the worker knows nothing
   about it, and the graph can also be opened after the program has stopped.
8. Serial output is sent once per slice. The app keeps the last 50,000 characters. Text sent to the
   program arrives at its own baud rate, and waits until the program opens the port.

A duty cycle is measured over whole PWM cycles, so that a dimmed LED does not flicker.

Every emulated board implements `Board` in `src/sim/board.ts`. Its time is in microseconds, so that the
worker and the devices do not depend on a clock speed. To add a board, list it in `BOARD_KINDS`; the type
checker then asks for its emulator in the worker and its compiler in `server/compilePlugin.ts`.

**Uno, Nano and Mega (`src/sim/avr.ts`):**

- `src/sim/avrChips.ts` says which pins, timers and registers each has. `avr8js` only comes with the Uno's chip.
  The numbers of the Mega's ATmega2560 are those in avr-libc's `iomxx0_1.h`.
- Of the Mega's four serial ports, only the one to the computer is connected. Its input capture pins, and
  counting pulses from outside, are not simulated.
- All three use the package `arduino:avr`, in `.tools/uno`.

**Pico (`src/sim/pico.ts`):**

- The processor runs at 12 MHz instead of 200, because a browser cannot keep up. Timers, PWM, serial and PIO
  keep their real speed, so only long calculations take longer than on a real board.
- `src/sim/bootrom.ts` replaces the chip's boot ROM, whose maths functions are licensed for real chips only.
  Each function is a breakpoint, at which JavaScript does the work.
- `src/sim/pioPacer.ts` runs PIO, which `tone()` and `Servo` use, on the simulated clock. `rp2040js` runs it
  from a browser timer. Countdown loops are skipped at once.
- `pico.ts` keeps the processor awake while an interrupt is pending. `rp2040js` would sleep forever in a delay with
  interrupts off, which programs for the DHT22 use.
- The second processor core, Wi-Fi and Bluetooth are not simulated.
- As on a real Pico, text printed before the USB connection is up, about half a second, is lost, and `Servo`
  sends pulses of 1000 to 2000 microseconds, which turn a servo from 44 to 141 degrees.

The Nano RP2040 Connect is the same chip with other names for its pins. Its Wi-Fi chip, sensors and the RGB LED and
analog inputs behind them are not simulated.

The Feather RP2040 also only has other names. The Metro Mini has the Uno's chip and pins, so it is the board kind `uno`,
and the Pi Zero is the kind `pi`. The Feather ESP32 V2 has 8 MB of flash and extra memory in reality. Its sketches are
compiled for 4 MB and without it, which is what the emulator has.

**ESP32 (`src/sim/esp32.ts`):**

- The emulator is `esp32sim` (MIT), written in Rust and built to WebAssembly. `emulator/` wraps the parts we
  need of one tested version: pins, PWM, analog inputs, I2C, SPI and the serial port. The result and the chip's own
  start-up code (Apache 2.0) are in `src/sim/esp32/`, so that only changing it needs Rust.
- Each instruction counts as 5 clock cycles, and sketches are compiled for 80 MHz. Otherwise a sketch that
  never pauses ran at a tenth of real time. Timers, PWM and serial keep their real speed. It was 8 at first, but
  then IRremote's 20,000 interrupts a second left no time for the sketch. With 5, busy sketches ran at 1.3 to 1.8
  times real time in December 2026.
- The emulator tells about each pin at the moment it changes, and parts can answer through `drive` before the program
  goes on. The HX711 needs this, as programs read each bit right after the clock pulse.
- The emulator says how a PWM signal is, not when it changes, so `esp32.ts` carries the signals out for parts
  such as servos.
- An unconnected input reads high without a pull-down, unlike on our other boards. This way
  `INPUT_PULLUP` works from the first moment.
- Changing a pin's mode takes over 100 microseconds at this speed, so that a program misses the start of a
  DHT22's answer. `slack` in `Board` makes the sensor wait for it.
- The chip's report about starting up is hidden, except after a crash. Wi-Fi and Bluetooth are not connected.

**Raspberry Pi (`src/sim/pi.ts`, `src/sim/pi/`):**

- Nothing is emulated. Pyodide (MPL 2.0) runs the user's Python in the worker, with the real `gpiozero` and
  `colorzero` (BSD, as the original wheels). Booting Linux in the browser would take far too long.
- `kernel.py` replaces `lgpio`, the driver under `gpiozero`, by the virtual pins. `rpi_gpio.py` is our own
  `RPi.GPIO` on top of the same.
- Python in the browser has no threads, which `gpiozero` needs. `kernel.py` replaces the locks and starts
  under Python's `threading` module, so that threads take turns on simulated time. A waiting thread pauses
  with JavaScript Promise Integration (JSPI), which browsers have since September 2026.
- Every loop and pin access takes a little simulated time, so that a loop without `sleep` cannot stop the
  clock. One long calculation inside a library still can, until the user presses Stop.
- Python takes 4 to 5 s to load. So a worker loads it as soon as the board is on the canvas, and another one
  while a program runs, as each program needs a fresh Python.
- A program can end, unlike a sketch. The simulation then stops, and an error is shown at its line.
- With `lgpio`, `gpiozero` rounds PWM to whole percents. So servos move in steps of about 18 degrees.
- `adafruit_dht.py` and `board.py` are our own versions of Adafruit's library for the DHT22, on the same virtual pins.
- `smbus2.py` is our own version of `smbus2` and `smbus`, for I2C at GPIO 2 and 3. SPI and the serial pins only
  work as plain GPIO.

`src/sim/outputs.ts` carries out PWM signals for this board and the ESP32.

Only one board can run at a time. An output wired to an input of the same Uno arrives there a slice
later, about 16 ms, so sketches cannot measure their own fast signals. `analogRead` returns 0 on a
pin that floats, where a real one gives noise.

If the computer cannot keep up, the simulation slows down and reports its speed; it does not skip
cycles. Messages:

```ts
type ToWorker =
  | { type: 'prepare'; board: BoardKind } // loads what the board needs, before the user runs
  | { type: 'start'; board: BoardKind; program: string; devices: DeviceWiring[] }
  | { type: 'inputs'; inputs: Record<string, number> } // 1 is the supply; undriven pins are left out
  | { type: 'devices'; devices: DeviceWiring[] } // after rewiring
  | { type: 'serial'; text: string };
type FromWorker =
  | { type: 'started' }
  | { type: 'ended'; end: ProgramEnd } // the program ended by itself, perhaps by an error
  | { type: 'pins'; levels: Record<string, number> } // duty cycle 0..1 since the last update
  | { type: 'devices'; states: Record<string, DeviceState> } // by part id
  | { type: 'serial'; text: string }
  | { type: 'speed'; ratio: number }
  | { type: 'error'; message: string };
```

**Sensors:** what one measures is set with sliders, which the bar below the canvas shows while the sensor is
selected. The registry lists them as `settings`. Like the position of a knob, they are not saved with the project.
The sensors for light, gas, flame, presence, tilt, soil and magnets, the NTC and the TMP36 are only voltage dividers and switches, so they
need nothing in the worker. The sound and heartbeat sensors (`src/sim/waves.ts`) put out a wave, so they drive their
pin with a share of the supply voltage, again and again. A sound is always a tone of 440 Hz, and its loudness sets
how far it swings. Their digital output stays high while it is loud, where a real one would flicker with the wave.
The telephone dial (`src/sim/dialer.ts`) sends its pulses at the speed of a real one, ten a second, which can take
longer than the drawing takes to turn back.
The keypad (`src/sim/keypad.ts`) is in the worker, because programs scan it within microseconds.

**Lights, knob, motor and relay:**

- WS2812 lights (`src/sim/pixels.ts`) read the length of every pulse. In a chain, `deviceWiring` connects each part to
  the pin at the start and tells it how many lights come before, so no light has to send anything on.
- The ESP32 sends to lights with its RMT, which the program has to refill in time. Our processor is five times
  slower than a real one, so `emulator/src/lib.rs` slows each message down as much. The lights then get its bits as a
  whole through `onMessage`, as its pulses are too long.
- The knob (`src/sim/encoder.ts`) sends its pulses from the worker, 2 ms apart, so that no notch is lost.
- The stepper motor (`src/sim/stepper.ts`) can take its power straight from the pins, or from an L293D.
- Relays, transistors and the L293D have `reacts` in the registry, which turns the levels at their pins into a state.
  `operateParts` finds the levels, updates the states, and repeats until they settle. The state then closes `contacts`,
  or puts levels on pins (`drives`).
- With PWM at its base, a transistor puts the average on C: high for the time that it is off. A steady voltage in between
  counts as PWM too, and only circuits with E at GND work. A real solver for transistors would need current.
- A diode is a contact that closes while its anode is higher than its cathode. `operateParts` compares the levels that
  they would have without it (`oneWay`), as both are the same once it conducts. It takes no voltage for the program;
  only the multimeter counts 0.7 V. With PWM on both sides it compares averages.
- An L293D that is always on also passes the exact signals of its inputs on (`follows`), which stepper motors need.
- The DC motor shows its speed as text and with a light that moves over its axle, as the drawing is from the side.
  Its voltage drop and starting voltage are not simulated.
- `fragile` in the registry names pins that need something between them and the board, for the warnings.
- Real relays and motors need more current than a pin gives. Current is not simulated, so their cards say it.

**Shift register (`src/sim/shiftRegister.ts`):**

- The 74HC595 is in the worker, as programs send its bits within microseconds. Its state has `switches`, which the store
  puts where the user's settings of other parts are. Its `contacts` then join each output to VCC or GND.
- So its outputs change with the screen, not with the program. That is too slow for digits that take turns, or for parts
  that need exact signals.
- Several in a row work like colour lights: all read the first one's data pin and skip the bits of those before.
- Without a wire at MR or OE it works anyway. A real one then does as it likes, so its card says to connect them.

**Remote, weight and colour screen:**

- The remote has no pins. `isRemote` and `hearsRemote` in the registry make `deviceWiring` give the code of the pressed
  button to every receiver. `src/sim/infrared.ts` sends it as NEC, with the codes of the real remote and not those in
  Wokwi's documentation, which have their bits the other way round.
- The HX711 (`src/sim/weight.ts`) has a 5 kg cell with 419.43 counts per gram, and no offset. Reading it blocks
  interrupts, which spoils a message that IRremote is receiving. That happens on real boards too.
- The ILI9341 (`src/sim/colorScreen.ts`) keeps its pixels as the panel shows them and sends the whole picture at most
  20 times a second. An Uno fills it in half a second. It is white while it has light but no program, like a real one.
- The Raspberry Pi has no SPI, as its Python has no library for it.

**Memory card:**

- `src/sim/sdCard.ts` answers the commands of a 32 MB card over SPI. `src/sim/fat.ts` formats it with FAT16, and reads
  its files for the app. Only sectors that a program wrote take up memory.
- What a part keeps without power is its memory. The worker sends each change to the app (`memories`), as Stop ends the
  worker at once, and gets everything back at the next start. It is live state: neither saved nor undone.
- The Uno, Nano and Mega use Arduino's SD library. The packages of the other boards bring their own.
- Files that the user adds are written in the app, by `writeFile`, only while nothing runs. Otherwise the program and the
  app would both change the same card. Names are cut to 8.3, as Arduino's library cannot open longer ones.
- The card detect pin is not connected, and a program that sets the SPI pins itself cannot read the card.

**Cards:** `src/parts/descriptions.ts` has a text for every part, which the type checker enforces. The card
(`src/canvas/PartCard.tsx`) appears after half a second, and never while the user presses, drags or wires.
The DS1307 clock and the MPU6050 motion sensor (`src/sim/registerParts.ts`) are read over I2C. The clock starts at the
computer's time and then follows simulated time. Of the motion sensor, tilt and rotation are set separately. Its
FIFO, interrupt pin and motion processor are not simulated.

**Electrical model:** a net has a level from 0 (ground) to 1 (the board's supply, 5V for the Uno and 3.3V
for the others), which is a voltage or a duty cycle, or no level when it floats or is shorted. An analog input sees the average of a PWM signal.
A net without its own driver takes its level through resistors, so a pull-up or pull-down loses to a
direct connection. Where resistors lead to different levels, `src/sim/netlist.ts` solves
the network, so hand-made dividers and ladders give the right voltage. A potentiometer is two resistors of 10 kΩ
together. Components in series with an LED other than resistors, such as a second LED, are not modelled.

**Resistance and current:** `Part.ohms` is the value that the user has set, and is saved. Without it, the part has the
usual value of its type. `solveCircuit` also gives the resistance between a pin and what drives it. From that follow
an LED's brightness (full up to 220 Ω, then falling slowly, as eyes see it) and its warnings about too much or too
little current. These assume an LED of 2V and 20 mA. LEDs do not change the voltages around them, and no other
current is calculated.

**Multimeter:** `src/parts/multimeter.ts` solves the circuit once more, four times a second and only while it is open,
because the levels that the simulation uses are too simple to show as a voltage:

- LEDs take 2V, so a dark one gets the whole voltage and a lit one leaves the rest to its resistor. Which are lit is
  found by trying. `analogRead` between an LED and its resistor still gives the level without this.
- PWM is solved for each part of its cycle and averaged, as an LED has no fixed share of an average voltage. All PWM
  signals count as beginning together.
- 5V supplies have 5V on boards with 3.3V too (`fiveVolts` in the registry). Joining the two counts as a short circuit.
- The worker sends what only it knows: pull-ups and pull-downs, and what sensors put out (`PinSources`). What the sensors
  put out counts as at most the board's voltage. The Raspberry Pi 4 does not tell about its pull-downs.
- A pin that nothing gives a voltage is said to be so, where a real multimeter would show a small random number.

**Wiring warnings:** `src/parts/warnings.ts` looks at the wiring itself, also while nothing runs. It finds lights without
a resistor or the wrong way round, short circuits between supplies, outputs that are wired straight to a supply, and
parts in use without power. The registry says which pins these are, as `lights` and `power`.

- Half a circuit always has something missing, so the canvas only shows a count, and opens the list on Run.
- A false warning is worse than a missing one. Unconnected parts, and power that comes through a switch, a relay or a
  pin, give none. Every example is tested to have none.
- On 3.3V boards the 5V supply counts as 3.3V, so a wire between those two is not found.

## Code editor and compiler

CodeMirror 6 with C++ highlighting. Compile errors appear at their line.

```ts
interface Compiler {
  compile(source: string, board: BoardKind, signal?: AbortSignal): Promise<CompileResult>;
}
type CompileResult = { ok: true; program: string } | { ok: false; diagnostics: Diagnostic[] };
interface Diagnostic {
  message: string;
  line: number | null;
  column: number | null;
}
```

The first implementation calls a local service that runs `arduino-cli` for `arduino:avr:uno`. It is a
Vite plugin, so `npm run dev` starts it and it shares the app's origin. It must:

- accept requests only from this computer and from the app's own origin
- start `arduino-cli` with an argument list, never through a shell
- use a fresh temporary directory per build, with source size and time limits
- compile one sketch at a time, because simultaneous first builds corrupt `arduino-cli`'s core cache

**Pico and ESP32 (`server/fastCli.ts`):** `arduino-cli` needs about half a minute per build, mostly to
read the board's package, and about 2 minutes for the first. So it does the first build, and later builds
with the same includes repeat only its final compiler commands: about 3 s for the Pico and 16 s for the
ESP32, whose program is much larger. When the result could differ, `arduino-cli` builds again. Each board
has its own data folder in `.tools/`, because `arduino-cli` reads every installed package on each run, and
large ones made Uno builds three times slower.

**Demo (`npm run build:demo`):** a build of files only, for a website. `server/demoPlugin.ts` compiles every example, and
the starter sketch for every board, and stores each program under a hash of its board and exact text. The app looks a
sketch up by the same hash, so it never runs a program that differs from what the editor shows. ESP32 builds put paths
of source files into programs, so these are replaced, and the build fails if the user's folder is in one.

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
| 5. More boards       | Nanos, Mega; Pico via `rp2040js`; ESP32 via `esp32sim`; Pi       | All run Blink                                       |
| 6. Real drawings     | `components/` with Fritzing's drawings, 2.54 mm grid, dark look  | Every hand-made drawing is replaced                 |

## Main risks

- **Real-time speed:** Blink ran at 4 to 5 times real time on the development computer in December
  2026. Still to be measured on a slow laptop and with heavier sketches.
- **Compile setup:** users need `arduino-cli` until compilation moves into the browser or a server.
- **Electrical accuracy:** the model is simplified. The interface must not imply otherwise.
