# Guide

How to use the parts of ProtoPad that need more than a click. Resting the pointer on a part in the tray also tells what
it does and how to wire it.

![A card that explains the temperature and humidity sensor](images/card.png)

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

![A multimeter that shows 2.01 V across an LED on an Arduino Uno](images/multimeter.png)

## The serial graph

**Graph** in the serial monitor draws the last 300 lines that contain numbers. Print a name and a colon before each
number to name its line, as in `light:512,heat:20`. Rest the pointer on the graph to read older values, and click a
name to hide its line. It shows up to six lines, which share one scale.

## Resistors

Click a resistor to set any value from 1 Ω to 10 MΩ. The larger it is, the dimmer the LED:

![Three LEDs with resistors of 220 Ω, 2.2 kΩ and 47 kΩ, each dimmer than the one before](images/resistors.png)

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

![A memory card and a sensor on an Arduino Uno, with the measurements in the card's file](images/logger.png)

## The shift register

A 74HC595 gives you eight outputs for three pins. Connect `DS` to the data pin, `SHCP` to the clock and `STCP` to the
latch, `MR` to VCC and `OE` to GND. `shiftOut` and `SPI.transfer` both work. For more outputs, lead `Q7S` to the `DS`
of the next one and give both the same clock and latch.

Its outputs follow the screen, about 60 times a second. That is enough for LEDs and relays, but not for a display, a
servo or digits that take turns.

![Eight LEDs on a 74HC595 shift register and an Adafruit Metro Mini](images/shift.png)

## Motors

A real motor needs more current than a pin can give, so something has to switch it. The numbers under the motor show its
speed and direction.

- **Transistor**, for one direction: the motor goes between 5V and `C`, `E` to GND, and `B` to a pin through 1 kΩ. A diode
  across the motor protects a real transistor, with its stripe (`C`) at 5V. The wrong way round, it is a short circuit.
- **L293D**, for both directions: the motor goes between `OUT1` and `OUT2`. `IN1` and `IN2` set the direction, and
  `analogWrite` at `EN1` the speed. Connect `VCC`, `VMOT` and a GND. It also drives a stepper motor.

A transistor here only works with `E` at GND. Buzzers, servos and other parts that need exact signals do not work
behind one, but LEDs, relays and motors do. Voltage that real drivers lose, about 1.5 V, is not taken off.

## Telephone dial

Click a number to dial it. It sends as many pulses as the number, and ten for 0.

![A telephone dial on an Arduino Uno](images/telephone.png)

## Remote and weight sensor

The remote needs no wires: every infrared receiver on the canvas gets its signals. With `IRremote`, power is `0x45` and
0 is `0x16`, as with the real remote.

Reading the weight sensor stops a sketch from receiving for a moment, also on real boards. If a sketch uses both,
only read the weight while `IrReceiver.isIdle()`, as the example does.
