# ProtoPad

A browser-based circuit simulator: wire an Arduino Uno or Raspberry Pi Pico to virtual parts, write a sketch, and run it live.

## Setup

You need Node.js 24 and Arduino's command-line tools, which compile the sketches. On Windows:

```powershell
winget install ArduinoSA.CLI
```

Then, in a new terminal:

```powershell
arduino-cli core install arduino:avr
npm install
npm run dev
```

Sketches that include `Servo.h` or `LiquidCrystal.h` also need those libraries:

```powershell
arduino-cli lib install Servo LiquidCrystal
```

### Raspberry Pi Pico

The Pico needs a separate package, which takes about 1.5 GB. It goes into its own folder, because it would
otherwise slow down compiling for the Uno:

```powershell
$env:ARDUINO_DIRECTORIES_DATA = "$HOME\.protopad\pico"
$index = "https://github.com/earlephilhower/arduino-pico/releases/download/global/package_rp2040_index.json"
arduino-cli core update-index --additional-urls $index
arduino-cli core install rp2040:rp2040 --additional-urls $index
```

Close that terminal afterwards, as the first line changes where `arduino-cli` looks for the Uno too. The
first Pico sketch takes about 2 minutes to compile, the first after a restart about 35 seconds, and later
ones about 3 seconds.

If `arduino-cli` is somewhere unusual, set the `ARDUINO_CLI` environment variable to its full path.

Compiling works through `npm run dev` and `npx vite preview` on your own computer only. It is not
safe to offer to strangers: see `design.md`.
