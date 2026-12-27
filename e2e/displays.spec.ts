import { expect, type Page, test } from '@playwright/test';

/** Finds both displays, fills the top left corner of the OLED and writes on the LCD. */
const SKETCH = `
#include <Wire.h>
void send(byte address, const byte* bytes, int count) {
  Wire.beginTransmission(address);
  Wire.write(bytes, count);
  Wire.endTransmission();
}
void half(byte value) {
  const byte bytes[] = {byte(value | 0x08), byte(value | 0x0C), byte(value | 0x08)};
  send(0x27, bytes, 3);
}
void lcd(byte value, byte rs) {
  half((value & 0xF0) | rs);
  half((value << 4) | rs);
}
void setup() {
  Serial.begin(9600);
  Wire.begin();
  for (int address = 1; address < 127; address++) {
    Wire.beginTransmission(address);
    if (Wire.endTransmission() == 0) Serial.println(address, HEX);
  }
  const byte start[] = {0x00, 0x20, 0x00, 0xA1, 0xC8, 0x8D, 0x14, 0xAF};
  send(0x3C, start, sizeof(start));
  const byte pixels[] = {0x40, 0xFF, 0xFF};
  send(0x3C, pixels, sizeof(pixels));
  const byte halves[] = {0x30, 0x30, 0x30, 0x20};
  for (byte value : halves) half(value);
  const byte commands[] = {0x28, 0x0C, 0x01, 0x06};
  for (byte value : commands) lcd(value, 0);
  delay(2);
  for (const char* text = "I2C"; *text; text++) lcd(*text, 1);
}
void loop() {}
`;

const PROGRAM = `
from time import sleep
from smbus2 import SMBus
bus = SMBus(1)
bus.write_i2c_block_data(0x3C, 0x00, [0x20, 0x00, 0xA1, 0xC8, 0x8D, 0x14, 0xAF])
bus.write_i2c_block_data(0x3C, 0x40, [0xFF, 0xFF])
try:
    bus.write_byte(0x28, 0)
except OSError as error:
    print(error)
while True:
    sleep(1)
`;

const open = async (page: Page, board: string, pins: Record<string, string>, programs: object) => {
  const parts = [
    { id: 'board-1', type: board, x: 100, y: 300 },
    { id: 'oled-1', type: 'oled', x: 100, y: 100 },
    { id: 'lcd-1', type: 'lcdI2c', x: 300, y: 100 },
  ];
  const wires = Object.entries(pins).map(([part, pin], index) => {
    const [partId = '', partPin = ''] = part.split(':');
    const from = { partId: 'board-1', pin };
    const to = { partId, pin: partPin };
    return { id: `wire-${index}`, from, to, points: [], color: 'green' };
  });
  const saved = JSON.stringify({ version: 4, parts, wires, sketch: '', python: '', ...programs });
  await page.addInitScript((json) => localStorage.setItem('protopad.circuit', json), saved);
  await page.goto('/');
  await page.getByRole('button', { name: 'Run', exact: true }).click();
};

/** How many pixels are lit in the first columns of the OLED, and in all of it. */
const litPixels = (page: Page) => () =>
  page.locator('main wokwi-ssd1306').evaluate((element) => {
    const canvas = element.shadowRoot?.querySelector('canvas');
    const count = (width: number) => {
      const pixels = canvas?.getContext('2d')?.getImageData(0, 0, width, 64).data ?? [];
      return pixels.filter((value, i) => i % 4 === 3 && value > 0).length;
    };
    return [count(2), count(128)];
  });

test('a sketch reaches two displays over the same wires', async ({ page }) => {
  test.slow();
  const pins = {
    'oled-1:VIN': '5V',
    'oled-1:GND': 'GND.1',
    'oled-1:DATA': 'A4',
    'oled-1:CLK': 'A5',
    'lcd-1:VCC': '5V',
    'lcd-1:GND': 'GND.2',
    'lcd-1:SDA': 'A4.2',
    'lcd-1:SCL': 'A5.2',
  };
  await open(page, 'uno', pins, { sketch: SKETCH });
  const text = () =>
    page.locator('main wokwi-lcd1602').evaluate((element) => Reflect.get(element, 'text'));
  await expect.poll(text, { timeout: 60_000 }).toBe('I2C'.padEnd(32));
  await expect(page.getByRole('region', { name: 'Serial monitor' })).toContainText(/27\s+3C/);
  await expect.poll(litPixels(page)).toEqual([16, 16]);

  await page.getByRole('button', { name: 'Stop' }).click();
  await expect.poll(litPixels(page)).toEqual([0, 0]);
});

test('Python draws on a display, and learns that an address has no part', async ({ page }) => {
  test.slow();
  const pins = {
    'oled-1:VIN': '3V3.1',
    'oled-1:GND': 'GND.1',
    'oled-1:DATA': 'GPIO2',
    'oled-1:CLK': 'GPIO3',
  };
  await open(page, 'raspberryPi', pins, { python: PROGRAM });
  await expect(page.getByRole('region', { name: 'Serial monitor' })).toContainText(
    'Remote I/O error',
    { timeout: 40_000 },
  );
  await expect.poll(litPixels(page)).toEqual([16, 16]);
});

test("Adafruit's library shows what a sensor measures", async ({ page }) => {
  test.slow();
  await page.goto('/');
  await page
    .getByRole('combobox', { name: 'Examples' })
    .selectOption('Thermometer with a display: Arduino Uno');
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  /** Lit pixels of the bar at the bottom, which is as long as the humidity. */
  const bar = () =>
    page.locator('main wokwi-ssd1306').evaluate((element) => {
      const canvas = element.shadowRoot?.querySelector('canvas');
      const pixels = canvas?.getContext('2d')?.getImageData(2, 58, 124, 1).data ?? [];
      return pixels.filter((value, i) => i % 4 === 3 && value > 0).length;
    });
  await expect.poll(bar, { timeout: 60_000 }).toBe(62);
  await page.getByTestId('sensor').click();
  await page.getByRole('slider', { name: 'Humidity', exact: true }).fill('100');
  await expect.poll(bar, { timeout: 10_000 }).toBe(124);
});
