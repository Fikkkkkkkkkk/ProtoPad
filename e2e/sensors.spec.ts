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
