import { expect, type Page, test } from '@playwright/test';

const COMPILE = { timeout: 60_000 };
const slider = (page: Page, name: string) => page.getByRole('slider', { name, exact: true });
const lastLine = async (page: Page) =>
  (await page.getByRole('region', { name: 'Serial monitor' }).locator('pre').innerText())
    .trim()
    .split('\n')
    .at(-1) ?? '';

const open = async (page: Page, example: string) => {
  await page.goto('/');
  await page.getByRole('combobox', { name: 'Examples' }).selectOption(example);
  await page.getByRole('button', { name: 'Run', exact: true }).click();
};

test('a light sensor is set with a slider, and turns on an LED in the dark', async ({ page }) => {
  test.slow();
  await open(page, 'Night light: Arduino Uno');
  const led = page.locator('main protopad-led-5mm');
  const isLit = () => led.evaluate((el) => Reflect.get(el, 'value'));
  await expect.poll(() => lastLine(page), COMPILE).toMatch(/^30[67]$/);
  expect(await isLit()).toBe(false);

  await page.getByTestId('sensor').click();
  await expect(slider(page, 'Light')).toHaveValue('70');
  await slider(page, 'Light').fill('10');
  await expect.poll(isLit).toBe(true);
  // The keys that work on the canvas must not delete the sensor.
  await page.keyboard.press('Delete');
  await expect(page.getByTestId('sensor')).toBeVisible();
});

test('a distance sensor follows its slider', async ({ page }) => {
  test.slow();
  await open(page, 'Parking alarm: Arduino Uno');
  await expect.poll(() => lastLine(page), COMPILE).toMatch(/^(49|50) cm$/);
  await page.getByTestId('sensor').click();
  await slider(page, 'Distance').fill('150');
  await expect.poll(() => lastLine(page)).toMatch(/^(149|150) cm$/);
});

test("Adafruit's library reads the temperature and humidity", async ({ page }) => {
  test.slow();
  await open(page, 'Temperature: Arduino Uno');
  await expect.poll(() => lastLine(page), COMPILE).toBe('24.0 C, 50.0 %');
  await page.getByTestId('sensor').click();
  await slider(page, 'Temperature').fill('-12.5');
  await slider(page, 'Humidity').fill('91');
  await expect.poll(() => lastLine(page), { timeout: 10_000 }).toBe('-12.5 C, 91.0 %');
});

test('a motion sensor tilts with its slider', async ({ page }) => {
  test.slow();
  const pins = { VCC: '3V3.1', GND: 'GND.1', SDA: 'GPIO2', SCL: 'GPIO3' };
  const saved = {
    version: 4,
    parts: [
      { id: 'board', type: 'raspberryPi', x: 100, y: 300 },
      { id: 'sensor', type: 'motionSensor', x: 100, y: 150 },
    ],
    wires: Object.entries(pins).map(([sensorPin, pin]) => ({
      id: sensorPin,
      from: { partId: 'sensor', pin: sensorPin },
      to: { partId: 'board', pin },
      points: [],
      color: 'green',
    })),
    sketch: '',
    python: `
from time import sleep
from smbus2 import SMBus
bus = SMBus(1)
bus.write_byte_data(0x68, 0x6B, 0)
while True:
    print(bus.read_word_data(0x68, 0x3D))
    sleep(0.2)
`,
  };
  await page.addInitScript(
    (json) => localStorage.setItem('protopad.circuit', json),
    JSON.stringify(saved),
  );
  await page.goto('/');
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect.poll(() => lastLine(page), { timeout: 40_000 }).toBe('0');
  await page.getByTestId('sensor').click();
  await slider(page, 'Roll').fill('90');
  // 0x4000 is 1 g. The chip sends the high byte first, and this function expects it last.
  await expect.poll(() => lastLine(page), { timeout: 10_000 }).toBe('64');
});
