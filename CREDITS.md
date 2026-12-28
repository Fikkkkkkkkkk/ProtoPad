# Credits

ProtoPad uses the following work of others.

## Component drawings in `components/`

Except for the boards below, these are changed versions of drawings from the
[Fritzing parts library](https://github.com/fritzing/fritzing-parts), at commit
`27535f2fd02097be9bed229b75aa8e9be282a4a0`. This image was created with Fritzing.

They are licensed under
[Creative Commons Attribution-ShareAlike 3.0 Unported](https://creativecommons.org/licenses/by-sa/3.0/),
and so are our changed versions, the `visual.svg` files in the table. Whoever shares them must credit Fritzing and keep
this licence. It covers the drawings, not the rest of ProtoPad's code.
The pictures in `docs/images/` show these drawings, so they are under the same licence.

| Component                            | Original in `svg/core/breadboard/`             | Part, by                                                           | Changes beyond scale and clean-up                                                                                                     |
| ------------------------------------ | ---------------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| `components/arduino-uno/`            | `arduino_Uno_Rev3_breadboard.svg`              | Arduino Uno (Rev3), by althaus                                     | The header with SCL to pin 8, and its labels, moved 1 mm to the left to be on the grid. Labels in JetBrains Mono. Lamps can light up. |
| `components/half-breadboard/`        | `Half_breadboard56a.svg`                       | Half breadboard, by the Fritzing parts library                     | The holes of the rails moved 1 mm to the left to be on the grid. Labels in JetBrains Mono.                                            |
| `components/led-5mm/`                | `LED-5mm-red-leg.svg`                          | Red LED - 5mm, by Brendan Howell                                   | Legs cut to length. Colour and brightness can change.                                                                                 |
| `components/dc-motor/`               | `dc_motor_leg.svg`                             | DC Motor, by Brendan Howell, Dirk van Osterbosch and Lionel Michel | Wires made longer, to end on the grid. Its axle can shine.                                                                            |
| `components/motor-driver-l293d/`     | `L293D_breadboard.svg`                         | L293D, by Revolution Education Ltd                                 | Label in JetBrains Mono.                                                                                                              |
| `components/npn-transistor/`         | `transistor_npn.svg`                           | NPN-Transistor, by Fabian Althaus                                  | Legs cut to length.                                                                                                                   |
| `components/raspberry-pi-4b/`        | `raspberry-pi-4B_1_breadboard.svg`             | Raspberry Pi 4B, by Anudit Nagar, vanepp and arnab.blue            | Labels in JetBrains Mono.                                                                                                             |
| `components/raspberry-pi-zero/`      | `raspberrypi_zero_1_breadboard.svg`            | Raspberry Pi Zero, by Anudit Nagar, modified by Peter Van Epp      | Labels in JetBrains Mono.                                                                                                             |
| `components/rectifier-diode/`        | `diode.svg`                                    | Rectifier Diode, by Brendan Howell                                 | Legs made longer, to end on the grid.                                                                                                 |
| `components/reed-switch/`            | `reed_switch_leg.svg`                          | Reed switch, by Lionel Michel                                      | Legs made longer, to end on the grid.                                                                                                 |
| `components/shift-register-74hc595/` | `74HC595.svg`                                  | 74HC595, by Jonas Jaeger                                           | Label in JetBrains Mono.                                                                                                              |
| `components/soil-moisture-sensor/`   | `SparkFun_Soil_Moisture_Sensor_breadboard.svg` | Soil Moisture Sensor, by f.althaus                                 | Labels in JetBrains Mono.                                                                                                             |
| `components/tmp36/`                  | `tmp36.svg`                                    | TMP36 Temperature Sensor, by Jonathan Cohen                        | Legs cut to length. Label in JetBrains Mono.                                                                                          |
| `components/tactile-pushbutton/`     | `basic_pbutton.svg`                            | Pushbutton, by the Fritzing parts library                          | Turned by 90 degrees. The cap can be pressed.                                                                                         |

### Adafruit's boards

These are changed versions of drawings from [Adafruit's Fritzing library](https://github.com/adafruit/Fritzing-Library),
at commit `177b43989c4e827ac2f1cb4581ed4ea3efc07ac6`. They are licensed under
[Creative Commons Attribution-ShareAlike 3.0](https://creativecommons.org/licenses/by-sa/3.0/), and so are our changed
versions. Each `original.svg` is the unchanged original.

| Component                               | Part, by                              | Changes beyond scale and clean-up               |
| --------------------------------------- | ------------------------------------- | ----------------------------------------------- |
| `components/adafruit-metro-mini/`       | Adafruit Metro Mini 328 V2, by Liz    | Labels in JetBrains Mono. Lamps can light up.   |
| `components/adafruit-feather-rp2040/`   | Adafruit Feather RP2040, by kattni    | Its LED can light up.                           |
| `components/adafruit-feather-esp32-v2/` | Adafruit ESP32 Feather V2, by ladyada | Labels in JetBrains Mono. Its LED can light up. |

### Raspberry Pi Pico

`components/raspberry-pi-pico/` is made from Raspberry Pi's
[own Fritzing part](https://datasheets.raspberrypi.com/pico/Pico-R3-Fritzing.fzpz), by Alasdair Allan and Jack Wills,
modified by vanepp. The file has no licence in it. Alasdair Allan, of Raspberry Pi's documentation, released it in
[Fritzing's forum](https://forum.fritzing.org/t/looking-for-raspberry-pi-pico-part/11915/10) "with permission to use,
copy, modify, and/or distribute for any purpose with or without fee", and vanepp agreed to the same. We changed the
font of its labels, and its LED can light up. `original.svg` is the unchanged original.

### Trademarks

Arduino and its logo are trademarks of Arduino SA, Raspberry Pi and its logo of Raspberry Pi Ltd, and Adafruit
and its logo of Adafruit Industries. ProtoPad is
not affiliated with them or with Fritzing.

## Other drawings

- [`@wokwi/elements`](https://github.com/wokwi/wokwi-elements), MIT License: every other part.

## Font

- [JetBrains Mono](https://github.com/JetBrains/JetBrainsMono), SIL Open Font License 1.1: see
  `src/fonts/OFL.txt`.

## Emulators

- [avr8js](https://github.com/wokwi/avr8js) and [rp2040js](https://github.com/wokwi/rp2040js), MIT License.
- [esp32sim](https://github.com/mikroverk/esp32sim), MIT License, and the ESP32's ROM by Espressif, Apache License 2.0.
  Both licences are in `src/sim/esp32/`.

## Programs in the online demo

The demo comes with the examples as compiled programs. Their sketches are ours, and show in its editor. The rest is
from these projects, which have the source code and the full licences:

- [Arduino's core for AVR](https://github.com/arduino/ArduinoCore-avr) and
  [Servo](https://github.com/arduino-libraries/Servo), LGPL 2.1
- [SD](https://github.com/arduino-libraries/SD), GPL 3.0, only in the data logger
- [arduino-pico](https://github.com/earlephilhower/arduino-pico) and
  [arduino-esp32](https://github.com/espressif/arduino-esp32), LGPL 2.1, with the
  [Pico SDK](https://github.com/raspberrypi/pico-sdk), BSD 3-Clause License, and
  [ESP-IDF](https://github.com/espressif/esp-idf), Apache License 2.0
- [Adafruit NeoPixel](https://github.com/adafruit/Adafruit_NeoPixel), LGPL 3.0
- [Adafruit GFX](https://github.com/adafruit/Adafruit-GFX-Library),
  [SSD1306](https://github.com/adafruit/Adafruit_SSD1306) and
  [ILI9341](https://github.com/adafruit/Adafruit_ILI9341), BSD License
- [Adafruit BusIO](https://github.com/adafruit/Adafruit_BusIO),
  [DHT](https://github.com/adafruit/DHT-sensor-library) and [HX711](https://github.com/bogde/HX711), MIT License
- [Adafruit Unified Sensor](https://github.com/adafruit/Adafruit_Sensor), Apache License 2.0

The licences of the JavaScript libraries are in `licenses.md` beside the demo.

## Python for the Raspberry Pi

- [Pyodide](https://pyodide.org), Mozilla Public License 2.0.
- [gpiozero](https://github.com/gpiozero/gpiozero) and [colorzero](https://github.com/waveform80/colorzero), BSD
  3-Clause License. The files in `src/sim/pi/` include their licences.
