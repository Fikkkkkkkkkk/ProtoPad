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

test('a clap switches the light, and the slider goes back to its value', async ({ page }) => {
  await run(page, 'Clap switch: Arduino Uno');
  await page.getByText(/Running at/).waitFor(COMPILE);
  await page.getByTestId('sensor').click({ position: { x: 100, y: 25 } });
  const loudness = page.getByRole('slider', { name: 'Loudness' });
  await loudness.fill('20');
  const clap = page.getByRole('button', { name: 'Clap' });
  await clap.click({ delay: 150 });
  await expect(serial(page)).toHaveText('On');
  await expect.poll(() => isLit(page, 'led')).toBe(true);
  await expect(loudness).toHaveValue('20');
  await page.waitForTimeout(400);
  await clap.click({ delay: 150 });
  await expect(serial(page)).toHaveText(/On\s+Off/);
});

test('the heart monitor counts the beats that the user sets', async ({ page }) => {
  await run(page, 'Heart monitor with a display: Arduino Uno');
  const rate = async () => Number((await serial(page).innerText()).trim().split('\n').at(-1));
  await expect(serial(page)).toContainText(/\d+\n\d+/, COMPILE);
  expect(Math.abs((await rate()) - 75)).toBeLessThan(6);
  await page.getByTestId('sensor').click({ position: { x: 20, y: 30 } });
  await page.getByRole('slider', { name: 'Heart rate' }).fill('120');
  await expect
    .poll(async () => Math.abs((await rate()) - 120), { timeout: 15_000 })
    .toBeLessThan(6);
});

test('the telephone dial gives the numbers that are clicked', async ({ page }) => {
  await run(page, 'Telephone dial: Arduino Uno');
  await expect(serial(page)).toContainText('Dial a number', COMPILE);
  const dial = page.locator('main wokwi-rotary-dialer');
  for (const [digit, number] of [
    ['2', '2'],
    ['0', '20'],
  ] as const) {
    await dial.getByText(digit, { exact: true }).click();
    await expect(serial(page)).toContainText(new RegExp(`^${number}$`, 'm'), { timeout: 15_000 });
    await page.waitForTimeout(300);
  }
  await expect(serial(page)).toContainText('Calling 20', { timeout: 15_000 });
});
