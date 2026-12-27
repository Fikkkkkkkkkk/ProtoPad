# Credits

ProtoPad uses the following work of others.

## Component drawings in `components/`

These are changed versions of drawings from the
[Fritzing parts library](https://github.com/fritzing/fritzing-parts), at commit
`27535f2fd02097be9bed229b75aa8e9be282a4a0`. This image was created with Fritzing.

They are licensed under
[Creative Commons Attribution-ShareAlike 3.0 Unported](https://creativecommons.org/licenses/by-sa/3.0/),
and so are our changed versions, the `visual.svg` files. Whoever shares them must credit Fritzing and keep
this licence. It covers the drawings, not the rest of ProtoPad's code.

| Component                        | Original in `svg/core/breadboard/` | Part, by                                  | Changes beyond scale and clean-up                                                                                                     |
| -------------------------------- | ---------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `components/arduino-uno/`        | `arduino_Uno_Rev3_breadboard.svg`  | Arduino Uno (Rev3), by althaus            | The header with SCL to pin 8, and its labels, moved 1 mm to the left to be on the grid. Labels in JetBrains Mono. Lamps can light up. |
| `components/led-5mm/`            | `LED-5mm-red-leg.svg`              | Red LED - 5mm, by Brendan Howell          | Legs cut to length. Colour and brightness can change.                                                                                 |
| `components/tactile-pushbutton/` | `basic_pbutton.svg`                | Pushbutton, by the Fritzing parts library | Turned by 90 degrees. The cap can be pressed.                                                                                         |

Arduino and its logo are trademarks of Arduino SA. ProtoPad is not affiliated with Arduino or Fritzing.

## Other drawings

- [`@wokwi/elements`](https://github.com/wokwi/wokwi-elements), MIT License: every other part, except those below.
- `src/parts/breadboard.ts`, `src/parts/pico.ts` and `src/parts/raspberryPi.ts` are our own. They are to be
  replaced by Fritzing's.

## Font

- [JetBrains Mono](https://github.com/JetBrains/JetBrainsMono), SIL Open Font License 1.1: see
  `src/fonts/OFL.txt`.

## Python for the Raspberry Pi

- [Pyodide](https://pyodide.org), Mozilla Public License 2.0.
- [gpiozero](https://github.com/gpiozero/gpiozero) and [colorzero](https://github.com/waveform80/colorzero), BSD
  3-Clause License. The files in `src/sim/pi/` include their licences.
