# ProtoPad

A circuit simulator in your browser. Put a board and parts on a canvas, wire them pin to pin, write an Arduino sketch
or a Python program, and watch it run, without any hardware.

![A kitchen scale running in ProtoPad: an Arduino Uno with a weight sensor, a remote and a colour screen that shows 1230 g](docs/images/scale.png)

Your compiled sketch really runs, on an emulator of the board's chip. So the libraries that you would use with
real parts, such as `Servo`, `Adafruit_NeoPixel` or `IRremote`, work here too.

## What it can do

- **Wire like on a desk.** Drag parts from the tray, click two pins to connect them, bend and colour the wires, or
  plug parts into a breadboard. Undo and redo cover all of it.
- **Run real code.** Edit C++ or Python next to the circuit. Compiler errors are marked at their line.
- **Choose your resistors.** Set any value from 1 Ω to 10 MΩ. It changes the colour bands, how bright an LED is and
  the voltage between two resistors.
- **Get told about wiring mistakes**, such as an LED without a resistor or with a wrong one, a short circuit or a
  part without power.
- **Measure voltages** between any two pins with a multimeter, to find out why a circuit does not work.
- **Operate the parts while the program runs.** Press buttons, turn knobs, use the remote, and set with a slider what a
  sensor measures.
- **See and hear the result.** LEDs dim, motors turn, displays show text and pictures, and buzzers play their pitch.
- **Talk to the program** through the serial monitor, or let it draw the printed numbers as a graph.
- **Start from an example**, and save your own projects as files.

<table>
  <tr>
    <td><img src="docs/images/ring.png" alt="A ring of 16 colour lights and a knob on an Arduino Uno"></td>
    <td><img src="docs/images/python.png" alt="A Python program that blinks an LED on a Raspberry Pi 4"></td>
  </tr>
  <tr>
    <td>Colour lights, controlled with a knob</td>
    <td>Python with <code>gpiozero</code> on a Raspberry Pi 4</td>
  </tr>
  <tr>
    <td><img src="docs/images/card.png" alt="A card that explains the temperature and humidity sensor"></td>
    <td><img src="docs/images/error.png" alt="A missing semicolon, marked in the editor and explained below it"></td>
  </tr>
  <tr>
    <td>Rest the pointer on a part to read what it does and how to wire it</td>
    <td>A missing semicolon, found by the compiler</td>
  </tr>
  <tr>
    <td><img src="docs/images/warnings.png" alt="Two warnings: an LED has no resistor, and a servo has no power"></td>
    <td><img src="docs/images/resistors.png" alt="Three LEDs with resistors of 220 Ω, 2.2 kΩ and 47 kΩ, each dimmer than the one before"></td>
  </tr>
  <tr>
    <td>Mistakes in the wiring, and what to do about them</td>
    <td>The larger the resistor, the dimmer the LED</td>
  </tr>
  <tr>
    <td><img src="docs/images/lock.png" alt="A keypad, a servo and two LEDs on an Arduino Uno. The green LED is on"></td>
    <td><img src="docs/images/logger.png" alt="A memory card and a sensor on an Arduino Uno, with the measurements in the card's file"></td>
  </tr>
  <tr>
    <td>The keypad lock from the examples, opened with the right code</td>
    <td>A data logger. Click the memory card to read its files</td>
  </tr>
  <tr>
    <td><img src="docs/images/heart.png" alt="A heartbeat sensor on an Arduino Uno. A display draws the beats and shows 75 bpm"></td>
    <td><img src="docs/images/telephone.png" alt="A telephone dial on an Arduino Uno"></td>
  </tr>
  <tr>
    <td>A heart monitor. Set the heart rate with a slider</td>
    <td>An old telephone dial. Click a number to dial it</td>
  </tr>
  <tr>
    <td colspan="2"><img src="docs/images/multimeter.png" alt="A multimeter that shows 2.01 V across an LED on an Arduino Uno"></td>
  </tr>
  <tr>
    <td colspan="2">The multimeter: this LED takes 2 V, and its resistor the rest</td>
  </tr>
  <tr>
    <td colspan="2"><img src="docs/images/motor.png" alt="A DC motor, an L293D driver and a knob on an Arduino Uno. The motor turns at 66 %"></td>
  </tr>
  <tr>
    <td colspan="2">A knob sets the speed and direction of a motor, through an L293D driver</td>
  </tr>
  <tr>
    <td colspan="2"><img src="docs/images/shift.png" alt="Eight LEDs on a 74HC595 shift register and an Adafruit Metro Mini"></td>
  </tr>
  <tr>
    <td colspan="2">A running light: a shift register controls eight LEDs with three pins</td>
  </tr>
  <tr>
    <td colspan="2"><img src="docs/images/graph.png" alt="Two sensors on an Arduino Uno. The serial monitor draws the heartbeat and two claps as lines"></td>
  </tr>
  <tr>
    <td colspan="2">The numbers that a sketch prints, as a graph</td>
  </tr>
</table>

## Boards

| Board                       | Program in  | How it runs                                                    |
| --------------------------- | ----------- | -------------------------------------------------------------- |
| Arduino Uno, Nano and Mega  | Arduino C++ | Emulated with [avr8js](https://github.com/wokwi/avr8js)        |
| Adafruit Metro Mini         | Arduino C++ | The same as an Uno                                             |
| Raspberry Pi Pico           | Arduino C++ | Emulated with [rp2040js](https://github.com/wokwi/rp2040js)    |
| Arduino Nano RP2040 Connect | Arduino C++ | Emulated with rp2040js, without its Wi-Fi and built-in sensors |
| Adafruit Feather RP2040     | Arduino C++ | Emulated with rp2040js, without its colour LED                 |
| ESP32                       | Arduino C++ | Emulated with esp32sim, without Wi-Fi and Bluetooth            |
| Adafruit Feather ESP32 V2   | Arduino C++ | The same, without its colour LED and with 4 MB of memory       |
| Raspberry Pi 4 and Zero     | Python      | Python runs in the browser on virtual pins, without Linux      |

## Parts

| Kind     | Parts                                                                                                                                                                                                                                                        |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Lights   | LEDs in five colours, RGB LED, 7-segment digit, LED bar, and WS2812 colour lights: single, strip, ring and matrix                                                                                                                                            |
| Controls | Buttons, slide switch, DIP switch, rotary knob, keypad, infrared remote, telephone dial, potentiometers, joystick                                                                                                                                            |
| Sensors  | Light, temperature (NTC and TMP36), soil moisture, magnet (reed switch), temperature and humidity (DHT22), gas, flame, presence, tilt, sound (two sizes), heartbeat, distance (HC-SR04), infrared receiver, weight (HX711), motion (MPU6050), clock (DS1307) |
| Outputs  | Servo, stepper motor, DC motor, motor driver (L293D), transistor (NPN), diode, relay, shift register (74HC595), buzzer, LCD 16×2 and 20×4, OLED display, colour screen (ILI9341), microSD card                                                               |
| Others   | Breadboard, resistors of any value                                                                                                                                                                                                                           |

**What it is not:** ProtoPad simulates logic levels, timing and simple voltages. Of current it knows only
how much an LED roughly gets. It warns when a DC motor hangs on a pin, but not when a servo or relay needs more
power than there is, and its warnings about wiring do not cover every mistake.

## Setup

ProtoPad runs on your own computer, and has only been tried on Windows with Microsoft Edge. You need Node.js 24 and
Arduino's command-line tools, which compile the sketches. For the Raspberry Pis, Node.js is enough.

```powershell
winget install ArduinoSA.CLI
```

If `arduino-cli` is somewhere unusual, set the `ARDUINO_CLI` environment variable to its full path, or put
a copy in `.tools\bin`.

The compilers go into `.tools` in this folder, which Git ignores. Each board has its own folder there. Run
the commands below in a new terminal in this folder, and close it afterwards, as they change where
`arduino-cli` keeps its files. The first ones are for the Uno, Nano, Mega and Metro Mini, and for the
libraries for servos, displays, lights and sensors:

```powershell
$env:ARDUINO_DIRECTORIES_USER = "$PWD\.tools"
$env:ARDUINO_DIRECTORIES_DATA = "$PWD\.tools\uno"
arduino-cli core install arduino:avr
arduino-cli lib install Servo LiquidCrystal "DHT sensor library" "Adafruit Unified Sensor"
arduino-cli lib install "Adafruit SSD1306" "Adafruit GFX Library" "Adafruit BusIO" "LiquidCrystal I2C"
arduino-cli lib install --no-deps "Adafruit NeoPixel" RTClib "Adafruit MPU6050"
arduino-cli lib install --no-deps IRremote "HX711 Arduino Library" "Adafruit ILI9341" SD
```

Then start ProtoPad:

```powershell
npm install
npm run dev
```

and open http://localhost:5173 in your browser. The Pico and ESP32 need [larger downloads](#other-boards).

## Projects

ProtoPad keeps the open project in the browser, which forgets it if you clear the site's data. **Save** (Ctrl+S)
writes it to a file ending in `.protopad.json` among your downloads, and **Open** reads one back. Before **New**,
**Open** or an example replaces a project with changes that are in no file, ProtoPad asks. **Examples** has a blinking
LED for four of the boards, a button that controls an LED, four circuits with sensors, one of them with a
display, a ring of colour lights with a knob, a kitchen scale with a remote and a colour screen, a servo with a knob, a
keypad lock, a reaction game, a data logger with a memory card, a clap switch, a heart monitor, a telephone dial, a graph of two sensors, a running light, and a DC motor and a stepper motor with a knob. To change what a sensor measures, click it and move its slider.

## The multimeter

Open it with the button in the corner of the canvas, or with M. The black probe starts at the board's ground, so click
any pin to read its voltage. To measure across a part, click the black probe in the panel and then the pin where it
should go. While the multimeter is open, clicks on pins draw no wires. Parts still work, so you can press a button and
watch its pin.

It gives the average of a PWM signal, as a real one does. It takes 2 V for every LED, whatever its colour. It does
not measure current or resistance.

## The serial graph

**Graph** in the serial monitor draws the last 300 lines that contain numbers. Print a name and a colon before each
number to name its line, as in `light:512,heat:20`. Rest the pointer on the graph to read older values, and click a
name to hide its line. It shows up to six lines, which share one scale.

## Parts with I2C

All of them can share the same two pins, as each has its own address:

| Board                  | SDA (`Data` on the OLED) | SCL (`Clk` on the OLED) |
| ---------------------- | ------------------------ | ----------------------- |
| Uno, Nanos, Metro Mini | A4                       | A5                      |
| Feathers               | SDA                      | SCL                     |
| Mega                   | 20                       | 21                      |
| Pico                   | GP4                      | GP5                     |
| ESP32                  | D21                      | D22                     |
| Raspberry Pis          | GPIO2                    | GPIO3                   |

| Part                                                 | Address |
| ---------------------------------------------------- | ------- |
| OLED display                                         | `0x3C`  |
| LCD 16×2 (I2C) and LCD 20×4 (I2C)                    | `0x27`  |
| Clock (DS1307), which starts at the computer's time  | `0x68`  |
| Motion sensor (MPU6050)                              | `0x68`  |
| Motion sensor with its AD0 pin at the supply voltage | `0x69`  |

Sketches can use `Adafruit_SSD1306`, `LiquidCrystal_I2C`, `RTClib` and `Adafruit_MPU6050`. Python has `smbus2` and `smbus`, but no libraries for
displays. It has none for the colour lights either, whose signal is too fast for Python on its own.

## The colour screen and the memory card

Both use SPI, and can share its pins. On the card, `DI` is `MOSI` and `DO` is `MISO`. Their other pins, CS, D/C and
RST, can go to any digital pins. Power the screen's `LED` too, or it stays dark.

| Board                  | `MOSI` | `SCK` | `MISO`, for the card |
| ---------------------- | ------ | ----- | -------------------- |
| Uno, Nanos, Metro Mini | 11     | 13    | 12                   |
| Feathers               | MOSI   | SCK   | MISO                 |
| Mega                   | 51     | 52    | 50                   |
| Pico                   | GP19   | GP18  | GP16                 |
| ESP32                  | D23    | D18   | D19                  |

They do not work with the Raspberry Pis, whose Python has no library for them here.

The card holds 32 MB and works with the `SD` library. Click it to read its files, to put your own files on it, or
to download them. File names on it have at most 8 letters and an extension of 3, so longer ones are cut. It keeps them after **Stop**, but not
after you reload the page or open another project, and they are not saved with the project. On the ESP32, `FILE_WRITE`
starts a file anew, as on a real one. Use `FILE_APPEND` to add to it.

## The shift register

A 74HC595 gives you eight outputs for three pins. Connect `DS` to the data pin, `SHCP` to the clock and `STCP` to the
latch, `MR` to VCC and `OE` to GND. `shiftOut` and `SPI.transfer` both work. For more outputs, lead `Q7S` to the `DS`
of the next one and give both the same clock and latch.

Its outputs follow the screen, about 60 times a second. That is enough for LEDs and relays, but not for a display, a
servo or digits that take turns.

## Motors

A real motor needs more current than a pin can give, so something has to switch it. The numbers under the motor show its
speed and direction.

- **Transistor**, for one direction: the motor goes between 5V and `C`, `E` to GND, and `B` to a pin through 1 kΩ. A diode
  across the motor protects a real transistor, with its stripe (`C`) at 5V. The wrong way round, it is a short circuit.
- **L293D**, for both directions: the motor goes between `OUT1` and `OUT2`. `IN1` and `IN2` set the direction, and
  `analogWrite` at `EN1` the speed. Connect `VCC`, `VMOT` and a GND. It also drives a stepper motor.

A transistor here only works with `E` at GND. Buzzers, servos and other parts that need exact signals do not work
behind one, but LEDs, relays and motors do. Voltage that real drivers lose, about 1.5 V, is not taken off.

## Remote and weight sensor

The remote needs no wires: every infrared receiver on the canvas gets its signals. With `IRremote`, power is `0x45` and
0 is `0x16`, as with the real remote.

Reading the weight sensor stops a sketch from receiving for a moment, also on real boards. If a sketch uses both,
only read the weight while `IrReceiver.isIdle()`, as the example does.

## Other boards

### Raspberry Pi Pico, Nano RP2040 Connect and Feather RP2040

This package takes about 1.5 GB:

```powershell
$env:ARDUINO_DIRECTORIES_DATA = "$PWD\.tools\pico"
$index = "https://github.com/earlephilhower/arduino-pico/releases/download/global/package_rp2040_index.json"
arduino-cli core update-index --additional-urls $index
arduino-cli core install rp2040:rp2040 --additional-urls $index
```

The first sketch takes about 2 minutes to compile, the first after a restart about 35 seconds, and later
ones about 3 seconds.

### ESP32 and Feather ESP32 V2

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

### Raspberry Pi 4 and Zero

This needs no setup, as `npm install` brings Python along. Programs can use `gpiozero`, `RPi.GPIO` and most
of Python itself, and `print` and `input` use the serial monitor. There is no Linux: no terminal, `apt`,
camera or other hardware. It needs a browser from September 2026 or later: Edge or Chrome 137, Firefox 153
or Safari 27. Only Edge has been tested.

Compiling works through `npm run dev` and `npx vite preview` on your own computer only. It is not
safe to offer to strangers: see `design.md`.

## Development

`npm run typecheck`, `npm run lint`, `npm test` and `npm run test:e2e` check the project. [design.md](design.md)
explains how it works and why. `npm run screenshots` takes the pictures above again.

## Credits

The drawings of the parts come from [Fritzing](https://github.com/fritzing/fritzing-parts),
[Adafruit](https://github.com/adafruit/Fritzing-Library),
[Wokwi](https://github.com/wokwi/wokwi-elements) and Raspberry Pi. [CREDITS.md](CREDITS.md) lists everything that
ProtoPad uses, with its licences. ProtoPad is not affiliated with Arduino, Adafruit, Raspberry Pi or Espressif.
