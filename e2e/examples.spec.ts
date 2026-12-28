import { expect, type Page, test } from '@playwright/test';

const COMPILE = { timeout: 60_000 };
const serial = (page: Page) => page.getByRole('region', { name: 'Serial monitor' }).locator('pre');

const run = async (page: Page, example: string) => {
  test.slow();
  await page.goto('/');
  await page.getByRole('combobox', { name: 'Examples' }).selectOption(example);
  await page.getByRole('button', { name: 'Run', exact: true }).click();
};
const isLit = (page: Page, part: string) =>
  page
    .getByTestId(part)
    .locator(':scope > *')
    .evaluate((el) => Reflect.get(el, 'value'));
const servoAngle = (page: Page) =>
  page.locator('main wokwi-servo').evaluate((el) => Reflect.get(el, 'angle'));

test('the servo follows the knob', async ({ page }) => {
  await run(page, 'Servo with a knob: Arduino Uno');
  await expect(serial(page)).toContainText('0 degrees', COMPILE);
  await page.locator('main wokwi-potentiometer').evaluate((el) => {
    Reflect.set(el, 'value', 512);
    el.dispatchEvent(new InputEvent('input'));
  });
  await expect(serial(page)).toContainText('90 degrees');
  await expect.poll(() => servoAngle(page)).toBeGreaterThan(87);
  expect(await servoAngle(page)).toBeLessThan(93);
});

test('the keypad lock opens for the right code only', async ({ page }) => {
  await run(page, 'Keypad lock: Arduino Uno');
  await expect(serial(page)).toContainText('Locked', COMPILE);
  await expect.poll(() => isLit(page, 'red')).toBe(true);
  const type = async (keys: string) => {
    for (const key of keys) {
      const button = page.locator('main wokwi-membrane-keypad').getByText(key, { exact: true });
      const box = await button.boundingBox();
      if (!box) throw new Error(`There is no key ${key}`);
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(120);
      await page.mouse.up();
      await page.waitForTimeout(120);
    }
  };
  await type('1235');
  await expect(serial(page)).toContainText('Wrong code');
  await type('1234');
  await expect(serial(page)).toContainText('Open');
  await expect.poll(() => isLit(page, 'green')).toBe(true);
  expect(await isLit(page, 'red')).toBe(false);
  await expect.poll(() => servoAngle(page)).toBeGreaterThan(87);
  await type('#');
  await expect.poll(() => isLit(page, 'red')).toBe(true);
  await expect.poll(() => servoAngle(page)).toBeLessThan(3);
});

test('the reaction game measures a press, and notices one that is too early', async ({ page }) => {
  await run(page, 'Reaction game: Arduino Uno');
  await expect(serial(page)).toContainText('Press the button to start', COMPILE);
  const press = async () => {
    await page.locator('main protopad-tactile-pushbutton').hover();
    await page.mouse.down();
    await page.waitForTimeout(100);
    await page.mouse.up();
  };
  await press();
  await expect(serial(page)).toContainText('Wait for the light...');
  await press();
  await expect(serial(page)).toContainText('Too early!');
  await page.waitForTimeout(200);
  await press();
  await expect.poll(() => isLit(page, 'led'), { timeout: 15_000 }).toBe(true);
  await press();
  await expect(serial(page)).toContainText(/\d+ ms, best \d+ ms/);
});
