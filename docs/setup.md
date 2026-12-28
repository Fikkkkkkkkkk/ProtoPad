# Setup of other boards

First follow the [setup in the README](../README.md#setup). Run these commands in a new terminal in the `ProtoPad`
folder, and close it afterwards, as they change where `arduino-cli` keeps its files.

If `arduino-cli` is somewhere unusual, set the `ARDUINO_CLI` environment variable to its full path, or put a copy in
`.tools\bin`.

## Raspberry Pi Pico, Nano RP2040 Connect and Feather RP2040

This package takes about 1.5 GB:

```powershell
$env:ARDUINO_DIRECTORIES_DATA = "$PWD\.tools\pico"
$index = "https://github.com/earlephilhower/arduino-pico/releases/download/global/package_rp2040_index.json"
arduino-cli core update-index --additional-urls $index
arduino-cli core install rp2040:rp2040 --additional-urls $index
```

The first sketch takes about 2 minutes to compile, the first after a restart about 35 seconds, and later
ones about 3 seconds.

## ESP32 and Feather ESP32 V2

This package is a download of 2.4 GB and takes about 10 GB. Afterwards you can delete `.tools\esp32\staging`, which
only has the downloaded files, and get 2.3 GB back.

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

## Raspberry Pi 4 and Zero

This needs no setup, as `npm install` brings Python along. Programs can use `gpiozero`, `RPi.GPIO` and most
of Python itself, and `print` and `input` use the serial monitor. There is no Linux: no terminal, `apt`,
camera or other hardware. It needs a browser from September 2026 or later: Edge or Chrome 137, Firefox 153
or Safari 27. Only Edge has been tested.

## Demo for a website

`npm run build:demo` puts a version for any web server into `dist-demo`. It needs no compiler: the examples, and the
sketch that every board starts with, are compiled in advance. Visitors can change circuits and Python programs, but not
Arduino code. If it will not be at the root of the website, add its folder, such as `-- --base /ProtoPad/`.

The normal version is only for your own computer, as its compile service is not safe to offer to strangers. See
[design.md](../design.md#code-editor-and-compiler).
