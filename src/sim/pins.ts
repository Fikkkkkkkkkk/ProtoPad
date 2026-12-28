/** Uno pins that a program can control, by port, starting at bit 0. */
export const UNO_PORTS = {
  D: ['0', '1', '2', '3', '4', '5', '6', '7'],
  B: ['8', '9', '10', '11', '12', '13'],
  C: ['A0', 'A1', 'A2', 'A3', 'A4', 'A5'],
};

export const UNO_PINS = Object.values(UNO_PORTS).flat();

/** The Nano has two more, which can only be read with `analogRead`. */
export const NANO_PINS = [...UNO_PINS, 'A6', 'A7'];

const numbered = (...pins: number[]) => pins.map(String);
const analog = (...pins: number[]) => pins.map((pin) => `A${pin}`);

/** Pins of the Mega by port, starting at bit 0. Empty ones are not connected. */
export const MEGA_PORTS = {
  A: numbered(22, 23, 24, 25, 26, 27, 28, 29),
  B: numbered(53, 52, 51, 50, 10, 11, 12, 13),
  C: numbered(37, 36, 35, 34, 33, 32, 31, 30),
  D: ['21', '20', '19', '18', '', '', '', '38'],
  E: ['0', '1', '', '5', '2', '3', '', ''],
  F: analog(0, 1, 2, 3, 4, 5, 6, 7),
  G: ['41', '40', '39', '', '', '4'],
  H: ['17', '16', '', '6', '7', '8', '9', ''],
  J: ['15', '14'],
  K: analog(8, 9, 10, 11, 12, 13, 14, 15),
  L: numbered(49, 48, 47, 46, 45, 44, 43, 42),
};
export const MEGA_PINS = Object.values(MEGA_PORTS)
  .flat()
  .filter((pin) => pin !== '');

/** Pico pins that a program can control, by GPIO number. GPIO 25 is only connected to the LED on the board. */
export const PICO_GPIOS = [...Array.from({ length: 23 }, (_, i) => i), 25, 26, 27, 28];

export const picoPin = (gpio: number) => `GP${gpio}`;
export const PICO_PINS = PICO_GPIOS.map(picoPin);

/** Pins of the Nano RP2040 Connect that belong to the RP2040, by GPIO number. A6 and A7 are on its radio chip. */
export const NANO_RP2040_GPIOS: Record<string, number> = {
  TX: 0,
  RX: 1,
  D2: 25,
  D3: 15,
  D4: 16,
  D5: 17,
  D6: 18,
  D7: 19,
  D8: 20,
  D9: 21,
  D10: 5,
  D11: 7,
  D12: 4,
  D13: 6,
  A0: 26,
  A1: 27,
  A2: 28,
  A3: 29,
  A4: 12,
  A5: 13,
};
export const NANO_RP2040_PINS = Object.keys(NANO_RP2040_GPIOS);

/** Pins of Adafruit's Feather RP2040, by GPIO number. */
export const FEATHER_RP2040_GPIOS: Record<string, number> = {
  TX: 0,
  RX: 1,
  SDA: 2,
  SCL: 3,
  D4: 6,
  D5: 7,
  D6: 8,
  D9: 9,
  D10: 10,
  D11: 11,
  D12: 12,
  D13: 13,
  SCK: 18,
  MOSI: 19,
  MISO: 20,
  D24: 24,
  D25: 25,
  A0: 26,
  A1: 27,
  A2: 28,
  A3: 29,
};
export const FEATHER_RP2040_PINS = Object.keys(FEATHER_RP2040_GPIOS);

/** Pins of the ESP32 DevKit V1 that a program can use: their names on the board and GPIO numbers. */
export const ESP32_GPIOS: Record<string, number> = {
  ...Object.fromEntries(
    [2, 4, 5, 12, 13, 14, 15, 18, 19, 21, 22, 23, 25, 26, 27, 32, 33, 34, 35].map((gpio) => [
      `D${gpio}`,
      gpio,
    ]),
  ),
  TX0: 1,
  RX0: 3,
  RX2: 16,
  TX2: 17,
  VP: 36,
  VN: 39,
};
export const ESP32_PINS = Object.keys(ESP32_GPIOS);

/** Pins of Adafruit's Feather ESP32 V2, by GPIO number. */
export const FEATHER_ESP32_GPIOS: Record<string, number> = {
  A5: 4,
  SCK: 5,
  RX: 7,
  TX: 8,
  D12: 12,
  D13: 13,
  D14: 14,
  D15: 15,
  MOSI: 19,
  SCL: 20,
  MISO: 21,
  SDA: 22,
  A1: 25,
  A0: 26,
  D27: 27,
  D32: 32,
  D33: 33,
  A2: 34,
  A4: 36,
  D37: 37,
  A3: 39,
};
export const FEATHER_ESP32_PINS = Object.keys(FEATHER_ESP32_GPIOS);

/** Raspberry Pi pins that a program can control, by GPIO number. */
export const PI_GPIOS = Array.from({ length: 28 }, (_, i) => i);
export const piPin = (gpio: number) => `GPIO${gpio}`;
export const PI_PINS = PI_GPIOS.map(piPin);
