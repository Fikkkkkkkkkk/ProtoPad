# ProtoPad

A circuit simulator in your browser. Put a board and parts on a canvas, wire them pin to pin, write an Arduino sketch
or a Python program, and watch it run, without any hardware.

![A kitchen scale running in ProtoPad: an Arduino Uno with a weight sensor, a remote and a colour screen that shows 1230 g](docs/images/scale.png)

Your compiled sketch really runs, on an emulator of the board's chip. So the libraries that you would use with
real parts, such as `Servo`, `Adafruit_NeoPixel` or `IRremote`, work here too.

[Features](#features) · [Boards](#boards) · [Parts](#parts) · [Setup](#setup) · [Guide](docs/guide.md) ·
[How it works](design.md)

## Features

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
    <td><img src="docs/images/lock.png" alt="A keypad, a servo and two LEDs on an Arduino Uno. The green LED is on"></td>
    <td><img src="docs/images/heart.png" alt="A heartbeat sensor on an Arduino Uno. A display draws the beats and shows 75 bpm"></td>
  </tr>
  <tr>
    <td>A keypad lock, opened with the right code</td>
    <td>A heart monitor. Set the heart rate with a slider</td>
  </tr>
  <tr>
    <td><img src="docs/images/motor.png" alt="A DC motor, an L293D driver and a knob on an Arduino Uno. The motor turns at 66 %"></td>
    <td><img src="docs/images/graph.png" alt="Two sensors on an Arduino Uno. The serial monitor draws the heartbeat and two claps as lines"></td>
  </tr>
  <tr>
    <td>A knob sets the speed and direction of a motor</td>
    <td>The numbers that a sketch prints, as a graph</td>
  </tr>
  <tr>
    <td><img src="docs/images/warnings.png" alt="Two warnings: an LED has no resistor, and a servo has no power"></td>
    <td><img src="docs/images/error.png" alt="A missing semicolon, marked in the editor and explained below it"></td>
  </tr>
  <tr>
    <td>Mistakes in the wiring, and what to do about them</td>
    <td>A missing semicolon, found by the compiler</td>
  </tr>
</table>

The other examples include a kitchen scale, a data logger with a memory card, a reaction game, a parking alarm and a
telephone dial. The [guide](docs/guide.md) shows more of them.

## Boards

| Board                       | Program in  | How it runs                                                                                  |
| --------------------------- | ----------- | -------------------------------------------------------------------------------------------- |
| Arduino Uno, Nano and Mega  | Arduino C++ | Emulated with [avr8js](https://github.com/wokwi/avr8js)                                      |
| Adafruit Metro Mini         | Arduino C++ | The same as an Uno                                                                           |
| Raspberry Pi Pico           | Arduino C++ | Emulated with [rp2040js](https://github.com/wokwi/rp2040js)                                  |
| Arduino Nano RP2040 Connect | Arduino C++ | Emulated with rp2040js, without its Wi-Fi and built-in sensors                               |
| Adafruit Feather RP2040     | Arduino C++ | Emulated with rp2040js, without its colour LED                                               |
| ESP32                       | Arduino C++ | Emulated with [esp32sim](https://github.com/mikroverk/esp32sim), without Wi-Fi and Bluetooth |
| Adafruit Feather ESP32 V2   | Arduino C++ | The same, without its colour LED and with 4 MB of memory                                     |
| Raspberry Pi 4 and Zero     | Python      | Python runs in the browser on virtual pins, without Linux                                    |

## Parts

| Kind     | Parts                                                                                                                                                                                                                                                        |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Lights   | LEDs in five colours, RGB LED, 7-segment digit, LED bar, and WS2812 colour lights: single, strip, ring and matrix                                                                                                                                            |
| Controls | Buttons, slide switch, DIP switch, rotary knob, keypad, infrared remote, telephone dial, potentiometers, joystick                                                                                                                                            |
| Sensors  | Light, temperature (NTC and TMP36), soil moisture, magnet (reed switch), temperature and humidity (DHT22), gas, flame, presence, tilt, sound (two sizes), heartbeat, distance (HC-SR04), infrared receiver, weight (HX711), motion (MPU6050), clock (DS1307) |
| Outputs  | Servo, stepper motor, DC motor, motor driver (L293D), transistor (NPN), diode, relay, shift register (74HC595), buzzer, LCD 16×2 and 20×4, OLED display, colour screen (ILI9341), microSD card                                                               |
| Others   | Breadboard, resistors of any value                                                                                                                                                                                                                           |

## Limits

ProtoPad simulates logic levels, timing and simple voltages. Of current it knows only
how much an LED roughly gets. It warns when a DC motor hangs on a pin, but not when a servo or relay needs more
power than there is, and its warnings about wiring do not cover every mistake.

It has only been tried on Windows with Microsoft Edge.

## Setup

ProtoPad runs on your own computer. You need [Git](https://git-scm.com) and [Node.js](https://nodejs.org) 24:

```powershell
git clone https://github.com/Fikkkkkkkkkk/ProtoPad.git
cd ProtoPad
npm install
npm run dev
```

Open http://localhost:5173 in your browser. Python on the Raspberry Pis works now: choose the example
**Blink: Raspberry Pi 4** and click **Run**.

For the Arduino boards, install Arduino's command-line tools, which compile the sketches:

```powershell
winget install ArduinoSA.CLI
```

Then open a new terminal in the `ProtoPad` folder and install the compiler and libraries for the Uno, Nano, Mega and
Metro Mini. They take about 400 MB and go into the folder `.tools`:

```powershell
$env:ARDUINO_DIRECTORIES_USER = "$PWD\.tools"
$env:ARDUINO_DIRECTORIES_DATA = "$PWD\.tools\uno"
arduino-cli core install arduino:avr
arduino-cli lib install Servo LiquidCrystal "DHT sensor library" "Adafruit Unified Sensor"
arduino-cli lib install "Adafruit SSD1306" "Adafruit GFX Library" "Adafruit BusIO" "LiquidCrystal I2C"
arduino-cli lib install --no-deps "Adafruit NeoPixel" RTClib "Adafruit MPU6050"
arduino-cli lib install --no-deps IRremote "HX711 Arduino Library" "Adafruit ILI9341" SD
```

Close that terminal afterwards, as the first two lines change where `arduino-cli` keeps its files. Restart
`npm run dev`, choose the example **Blink: Arduino Uno** and click **Run**.

The Pico and ESP32 boards need larger downloads: see [Other boards](docs/setup.md).

## Development

| Command                                         | What it does                                                     |
| ----------------------------------------------- | ---------------------------------------------------------------- |
| `npm run typecheck`, `npm run lint`, `npm test` | Quick checks                                                     |
| `npm run test:e2e`                              | Tests in Microsoft Edge, which need the compilers                |
| `npm run build:demo`                            | A version for a website: [how](docs/setup.md#demo-for-a-website) |
| `npm run screenshots`                           | Takes the pictures above again                                   |

[design.md](design.md) explains how ProtoPad works and why.

## Credits

The drawings of the parts come from [Fritzing](https://github.com/fritzing/fritzing-parts),
[Adafruit](https://github.com/adafruit/Fritzing-Library),
[Wokwi](https://github.com/wokwi/wokwi-elements) and Raspberry Pi. [CREDITS.md](CREDITS.md) lists everything that
ProtoPad uses, with its licences. ProtoPad is not affiliated with Arduino, Adafruit, Raspberry Pi or Espressif.

ProtoPad's own code has no licence yet, so its rights are reserved. The drawings, emulators and libraries keep the
licences in [CREDITS.md](CREDITS.md).
