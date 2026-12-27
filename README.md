# ProtoPad

A browser-based circuit simulator: wire an Arduino Uno to virtual parts, write a sketch, and run it live.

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

If `arduino-cli` is somewhere unusual, set the `ARDUINO_CLI` environment variable to its full path.

Compiling works through `npm run dev` and `npx vite preview` on your own computer only. It is not
safe to offer to strangers: see `design.md`.
