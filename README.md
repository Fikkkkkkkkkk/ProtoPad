# ProtoPad

A browser-based circuit simulator: wire an Arduino Uno, Nano or Mega, Nano RP2040 Connect, Raspberry Pi Pico, ESP32 or Raspberry Pi 4 to virtual parts, write a sketch or a Python program, and run it live.

Credits and licences of the drawings, font and libraries are in [CREDITS.md](CREDITS.md).

## Setup

You need Node.js 24 and Arduino's command-line tools, which compile the sketches. On Windows:

```powershell
winget install ArduinoSA.CLI
```

If `arduino-cli` is somewhere unusual, set the `ARDUINO_CLI` environment variable to its full path, or put
a copy in `.tools\bin`.

The compilers go into `.tools` in this folder, which Git ignores. Each board has its own folder there. Run
the commands below in a new terminal in this folder, and close it afterwards, as they change where
`arduino-cli` keeps its files. The first ones are for the Uno, Nano and Mega, and for the
libraries for servos, displays, lights and sensors:

```powershell
$env:ARDUINO_DIRECTORIES_USER = "$PWD\.tools"
$env:ARDUINO_DIRECTORIES_DATA = "$PWD\.tools\uno"
arduino-cli core install arduino:avr
arduino-cli lib install Servo LiquidCrystal "DHT sensor library" "Adafruit Unified Sensor"
arduino-cli lib install "Adafruit SSD1306" "Adafruit GFX Library" "Adafruit BusIO" "LiquidCrystal I2C"
arduino-cli lib install --no-deps "Adafruit NeoPixel" RTClib "Adafruit MPU6050"
```

Then start ProtoPad:

```powershell
npm install
npm run dev
```

## Projects

ProtoPad keeps the open project in the browser, which forgets it if you clear the site's data. **Save** (Ctrl+S)
writes it to a file ending in `.protopad.json` among your downloads, and **Open** reads one back. Before **New**,
**Open** or an example replaces a project with changes that are in no file, ProtoPad asks. **Examples** has a blinking
LED for each board, a button that controls an LED, four circuits with sensors, one of them with a
display, and a ring of colour lights with a knob. To change what a sensor measures, click it and move its slider.

## Parts with I2C

All of them can share the same two pins, as each has its own address:

| Board          | SDA (`Data` on the OLED) | SCL (`Clk` on the OLED) |
| -------------- | ------------------------ | ----------------------- |
| Uno, Nanos     | A4                       | A5                      |
| Mega           | 20                       | 21                      |
| Pico           | GP4                      | GP5                     |
| ESP32          | D21                      | D22                     |
| Raspberry Pi 4 | GPIO2                    | GPIO3                   |

| Part                                                 | Address |
| ---------------------------------------------------- | ------- |
| OLED display                                         | `0x3C`  |
| LCD 16×2 (I2C) and LCD 20×4 (I2C)                    | `0x27`  |
| Clock (DS1307), which starts at the computer's time  | `0x68`  |
| Motion sensor (MPU6050)                              | `0x68`  |
| Motion sensor with its AD0 pin at the supply voltage | `0x69`  |

Sketches can use `Adafruit_SSD1306`, `LiquidCrystal_I2C`, `RTClib` and `Adafruit_MPU6050`. Python has `smbus2` and `smbus`, but no libraries for
displays. It has none for the colour lights either, whose signal is too fast for Python on its own.

Rest the pointer on a part for a moment to read what it does and how to wire it.

## Other boards

### Raspberry Pi Pico

This package takes about 1.5 GB:

```powershell
$env:ARDUINO_DIRECTORIES_DATA = "$PWD\.tools\pico"
$index = "https://github.com/earlephilhower/arduino-pico/releases/download/global/package_rp2040_index.json"
arduino-cli core update-index --additional-urls $index
arduino-cli core install rp2040:rp2040 --additional-urls $index
```

The first sketch takes about 2 minutes to compile, the first after a restart about 35 seconds, and later
ones about 3 seconds.

### ESP32

This package is a download of 2.4 GB and takes about 8 GB:

```powershell
$env:ARDUINO_DIRECTORIES_DATA = "$PWD\.tools\esp32"
$index = "https://espressif.github.io/arduino-esp32/package_esp32_index.json"
arduino-cli core update-index --additional-urls $index
arduino-cli core install esp32:esp32 --additional-urls $index
```

The `Servo` library does not work on the ESP32. `ESP32Servo` replaces it:

```powershell
$env:ARDUINO_DIRECTORIES_USER = "$PWD\.tools"
arduino-cli lib install ESP32Servo
```

The first sketch takes about 2 minutes to compile, the first after a restart about 35 seconds, and later
ones about 16 seconds.

The emulator in `src/sim/esp32` is ready to use. To change it, install Rust in `.tools\rust` by setting
`CARGO_HOME` to `.tools\rust\cargo` and `RUSTUP_HOME` to `.tools\rust\rustup` before running
[rustup](https://rustup.rs) with the target `wasm32-unknown-unknown`. Then `node emulator/build.mjs`
builds it in about 3 minutes.

### Raspberry Pi 4

This needs no setup, as `npm install` brings Python along. Programs can use `gpiozero`, `RPi.GPIO` and most
of Python itself, and `print` and `input` use the serial monitor. There is no Linux: no terminal, `apt`,
camera or other hardware. It needs a browser from September 2026 or later: Edge or Chrome 137, Firefox 153
or Safari 27. Only Edge has been tested.

Compiling works through `npm run dev` and `npx vite preview` on your own computer only. It is not
safe to offer to strangers: see `design.md`.
