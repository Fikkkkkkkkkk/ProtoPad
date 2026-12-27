# Credits

ProtoPad uses the following work of others.

## Component drawings in `components/`

Except for the Pico below, these are changed versions of drawings from the
[Fritzing parts library](https://github.com/fritzing/fritzing-parts), at commit
`27535f2fd02097be9bed229b75aa8e9be282a4a0`. This image was created with Fritzing.

They are licensed under
[Creative Commons Attribution-ShareAlike 3.0 Unported](https://creativecommons.org/licenses/by-sa/3.0/),
and so are our changed versions, the `visual.svg` files in the table. Whoever shares them must credit Fritzing and keep
this licence. It covers the drawings, not the rest of ProtoPad's code.
The pictures in `docs/images/` show these drawings, so they are under the same licence.

| Component                        | Original in `svg/core/breadboard/` | Part, by                                                | Changes beyond scale and clean-up                                                                                                     |
| -------------------------------- | ---------------------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `components/arduino-uno/`        | `arduino_Uno_Rev3_breadboard.svg`  | Arduino Uno (Rev3), by althaus                          | The header with SCL to pin 8, and its labels, moved 1 mm to the left to be on the grid. Labels in JetBrains Mono. Lamps can light up. |
| `components/half-breadboard/`    | `Half_breadboard56a.svg`           | Half breadboard, by the Fritzing parts library          | The holes of the rails moved 1 mm to the left to be on the grid. Labels in JetBrains Mono.                                            |
| `components/led-5mm/`            | `LED-5mm-red-leg.svg`              | Red LED - 5mm, by Brendan Howell                        | Legs cut to length. Colour and brightness can change.                                                                                 |
| `components/raspberry-pi-4b/`    | `raspberry-pi-4B_1_breadboard.svg` | Raspberry Pi 4B, by Anudit Nagar, vanepp and arnab.blue | Labels in JetBrains Mono.                                                                                                             |
| `components/tactile-pushbutton/` | `basic_pbutton.svg`                | Pushbutton, by the Fritzing parts library               | Turned by 90 degrees. The cap can be pressed.                                                                                         |

### Raspberry Pi Pico

`components/raspberry-pi-pico/` is made from Raspberry Pi's
[own Fritzing part](https://datasheets.raspberrypi.com/pico/Pico-R3-Fritzing.fzpz), by Alasdair Allan and Jack Wills,
modified by vanepp. The file has no licence in it. Alasdair Allan, of Raspberry Pi's documentation, released it in
[Fritzing's forum](https://forum.fritzing.org/t/looking-for-raspberry-pi-pico-part/11915/10) "with permission to use,
copy, modify, and/or distribute for any purpose with or without fee", and vanepp agreed to the same. We changed the
font of its labels, and its LED can light up. `original.svg` is the unchanged original.

### Trademarks

Arduino and its logo are trademarks of Arduino SA, and Raspberry Pi and its logo of Raspberry Pi Ltd. ProtoPad is
not affiliated with them or with Fritzing.

## Other drawings

- [`@wokwi/elements`](https://github.com/wokwi/wokwi-elements), MIT License: every other part.

## Font

- [JetBrains Mono](https://github.com/JetBrains/JetBrainsMono), SIL Open Font License 1.1: see
  `src/fonts/OFL.txt`.

## Python for the Raspberry Pi

- [Pyodide](https://pyodide.org), Mozilla Public License 2.0.
- [gpiozero](https://github.com/gpiozero/gpiozero) and [colorzero](https://github.com/waveform80/colorzero), BSD
  3-Clause License. The files in `src/sim/pi/` include their licences.
