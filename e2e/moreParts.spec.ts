import { expect, type Page, test } from '@playwright/test';

/** The first program for a Feather takes minutes, as it builds the board's own code too. */
const COMPILE = { timeout: 200_000 };
const lastLine = async (page: Page) =>
  (await page.getByRole('region', { name: 'Serial monitor' }).locator('pre').innerText())
    .trim()
    .split('\n')
    .at(-1) ?? '';

const wire = (pair: string) => {
  const [from, to] = pair.split(' ').map((ref) => {
    const [partId, pin] = ref.split(':');
    return { partId, pin };
  });
  return { id: pair, from, to, points: [], color: 'green' };
};

/** Two shift registers in a row, with an LED on each, and a reed switch. */
const PARTS = [
  { id: 'first', type: 'shiftRegister', x: 60, y: 60 },
  { id: 'second', type: 'shiftRegister', x: 260, y: 60 },
  { id: 'led1', type: 'led', x: 60, y: 160 },
  { id: 'led2', type: 'led', x: 260, y: 160 },
  { id: 'reed', type: 'reedSwitch', x: 420, y: 60 },
  { id: 'heat', type: 'tmp36', x: 420, y: 120 },
  { id: 'soil', type: 'soilSensor', x: 520, y: 60 },
];

interface Setup {
  type: string;
  plus: string;
  data: string;
  clock: string;
  latch: string;
  reed: string;
  heat?: string;
  soil?: string;
  sketch?: string;
  python?: string;
}

async function open(page: Page, { type, sketch = '', python = '', ...pins }: Setup) {
  const { plus, data, clock, latch, reed, heat, soil } = pins;
  const chip = (id: string) => [
    `${id}:VCC board:${plus}`,
    `${id}:MR board:${plus}`,
    `${id}:GND board:GND`,
    `${id}:OE board:GND`,
    `${id}:SHCP board:${clock}`,
    `${id}:STCP board:${latch}`,
  ];
  const sensor = (id: string, pin: string, to?: string) =>
    to ? [`${id}:VCC board:${plus}`, `${id}:GND board:GND`, `${id}:${pin} board:${to}`] : [];
  // Boards with several GND pins name them GND.1 and so on.
  const ground = { metroMini: 'GND.1', raspberryPiZero: 'GND.1' }[type] ?? 'GND';
  const wires = [
    ...chip('first'),
    ...chip('second'),
    `first:DS board:${data}`,
    'first:Q7S second:DS',
    'first:Q0 led1:A',
    'led1:C board:GND',
    'second:Q1 led2:A',
    'led2:C board:GND',
    `reed:1 board:${reed}`,
    'reed:2 board:GND',
    ...sensor('heat', 'VOUT', heat),
    ...sensor('soil', 'SIG', soil),
  ].map((pair) => wire(pair.replace('board:GND', `board:${ground}`)));
  const parts = [{ id: 'board', type, x: 100, y: 300 }, ...PARTS];
  await page.addInitScript(
    (saved) => localStorage.setItem('protopad.circuit', saved),
    JSON.stringify({ version: 4, parts, wires, sketch, python }),
  );
  await page.goto('/');
  await page.getByRole('button', { name: 'Run', exact: true }).click();
}

const lit = (page: Page) => () =>
  Promise.all(
    ['led1', 'led2'].map((id) =>
      page
        .getByTestId(id)
        .locator('protopad-led-5mm')
        .evaluate((el) => Reflect.get(el, 'value')),
    ),
  );

async function set(page: Page, part: string, slider: string, value: string) {
  await page.getByTestId(part).click();
  await page.getByRole('slider', { name: slider, exact: true }).fill(value);
}

/** Sends 2 to the second chip and 1 to the first, or nothing with a magnet nearby. */
const sketch = (
  send: string,
  pins: { reed: string; latch: string; heat: string; soil: string },
) => `
#include <SPI.h>
void send(byte data) { ${send} }
void setup() {
  Serial.begin(115200);
  pinMode(${pins.reed}, INPUT_PULLUP);
  pinMode(${pins.latch}, OUTPUT);
  pinMode(4, OUTPUT);
  pinMode(5, OUTPUT);
  SPI.begin();
  // The RP2040's library sends the lowest bit first otherwise.
  SPI.beginTransaction(SPISettings(1000000, MSBFIRST, SPI_MODE0));
}
void loop() {
  bool magnet = digitalRead(${pins.reed}) == LOW;
  digitalWrite(${pins.latch}, LOW);
  send(magnet ? 0 : 2);
  send(magnet ? 0 : 1);
  digitalWrite(${pins.latch}, HIGH);
  Serial.println(String(analogRead(${pins.heat})) + " " + analogRead(${pins.soil}));
  delay(100);
}`;

const SPI = { data: 'MOSI', clock: 'SCK', heat: 'A2', soil: 'A3' };

const BOARDS = [
  {
    ...{ name: 'Metro Mini', type: 'metroMini', plus: '5V', volts: 5, max: 1023 },
    ...{ data: '4', clock: '5', latch: '6', reed: '2', heat: 'A0', soil: 'A1' },
    // Bit by bit, without the SPI hardware.
    send: 'shiftOut(4, 5, MSBFIRST, data);',
  },
  {
    ...{ name: 'Feather RP2040', type: 'featherRp2040', plus: '3V3.1', volts: 3.3, max: 1023 },
    ...{ ...SPI, latch: 'D9', reed: 'D6' },
    send: 'SPI.transfer(data);',
  },
  {
    ...{ name: 'Feather ESP32', type: 'featherEsp32', plus: '3V3', volts: 3.3, max: 4095 },
    ...{ ...SPI, latch: 'D27', reed: 'D33' },
    send: 'SPI.transfer(data);',
  },
];

for (const { name, send, volts, max, ...board } of BOARDS) {
  test(`the ${name} works with shift registers, a reed switch and analog sensors`, async ({
    page,
  }) => {
    test.setTimeout(240_000);
    // On the ESP32, pins with only a number on the board have a D in front here.
    const inSketch = (pin: string) => (board.type === 'featherEsp32' ? pin.replace('D', '') : pin);
    const pins = { ...board, latch: inSketch(board.latch), reed: inSketch(board.reed) };
    await open(page, { ...board, sketch: sketch(send, pins) });
    await expect.poll(lit(page), COMPILE).toEqual([true, true]);
    await set(page, 'reed', 'Magnet nearby', '1');
    await expect.poll(lit(page)).toEqual([false, false]);

    /** A TMP36 gives 1 V at 50 degrees, whatever its supply. */
    await set(page, 'heat', 'Temperature', '50');
    await set(page, 'soil', 'Moisture', '100');
    const read = async () => (await lastLine(page)).split(' ').map((n) => Number(n) / max);
    await expect.poll(async () => (await read())[0]).toBeCloseTo(1 / volts, 1);
    await expect.poll(async () => (await read())[1]).toBeCloseTo(0.86, 1);
  });
}

test('the Raspberry Pi Zero works with shift registers and a reed switch', async ({ page }) => {
  test.slow();
  await open(page, {
    ...{ type: 'raspberryPiZero', plus: '3V3.1' },
    ...{ data: 'GPIO10', clock: 'GPIO11', latch: 'GPIO8', reed: 'GPIO17' },
    python: `
from time import sleep
from gpiozero import Button, LED
data, clock, latch, reed = LED(10), LED(11), LED(8), Button(17)
while True:
    latch.off()
    value = 0 if reed.is_pressed else 0b1000000001
    for bit in range(15, -1, -1):
        data.value = value >> bit & 1
        clock.on()
        clock.off()
    latch.on()
    sleep(0.1)`,
  });
  await expect.poll(lit(page), { timeout: 30_000 }).toEqual([true, true]);
  await set(page, 'reed', 'Magnet nearby', '1');
  await expect.poll(lit(page)).toEqual([false, false]);
});
