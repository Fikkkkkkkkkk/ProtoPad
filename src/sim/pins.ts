/** Uno pins that a program can control, by port, starting at bit 0. */
export const UNO_PORTS = {
  D: ['0', '1', '2', '3', '4', '5', '6', '7'],
  B: ['8', '9', '10', '11', '12', '13'],
  C: ['A0', 'A1', 'A2', 'A3', 'A4', 'A5'],
};

export const UNO_PINS = Object.values(UNO_PORTS).flat();

/** Pico pins that a program can control, by GPIO number. GPIO 25 is only connected to the LED on the board. */
export const PICO_GPIOS = [...Array.from({ length: 23 }, (_, i) => i), 25, 26, 27, 28];

export const picoPin = (gpio: number) => `GP${gpio}`;
export const PICO_PINS = PICO_GPIOS.map(picoPin);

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

/** Raspberry Pi pins that a program can control, by GPIO number. */
export const PI_GPIOS = Array.from({ length: 28 }, (_, i) => i);
export const piPin = (gpio: number) => `GPIO${gpio}`;
export const PI_PINS = PI_GPIOS.map(piPin);
