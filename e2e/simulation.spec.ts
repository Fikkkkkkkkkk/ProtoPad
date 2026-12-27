import { expect, type Page, test } from '@playwright/test';
import { BLINK_HEX } from '../src/sim/blink.fixture';

const ledIsOn = (page: Page) =>
  page
    .locator('main protopad-led-5mm')
    .evaluate((el) => (el as HTMLElement & { value: boolean }).value);

async function connect(page: Page, from: string, to: string) {
  await page.locator(`[data-pin="${from}"]`).click();
  await page.locator(`[data-pin="${to}"]`).click();
}

test.beforeEach(async ({ page }) => {
  await page.route('/api/compile', (route) =>
    route.fulfill({ json: { ok: true, program: BLINK_HEX } }),
  );
  await page.goto('/');
});

test('a wired LED blinks once a second until stopped', async ({ page }) => {
  await connect(page, 'uno-1:13', 'led-1:A');
  await connect(page, 'led-1:C', 'uno-1:GND.1');
  expect(await ledIsOn(page)).toBe(false);

  const canvasBefore = await page.getByRole('main').boundingBox();
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect.poll(() => ledIsOn(page)).toBe(true);
  // Skip the first change, which includes the worker's start-up time.
  const interval = await page.locator('main protopad-led-5mm').evaluate(async (el) => {
    const led = el as HTMLElement & { value: boolean };
    const nextChange = async () => {
      const before = led.value;
      while (led.value === before) await new Promise(requestAnimationFrame);
      return performance.now();
    };
    const first = await nextChange();
    return (await nextChange()) - first;
  });
  expect(interval).toBeGreaterThan(850);
  expect(interval).toBeLessThan(1150);
  await expect(page.getByText(/Running at \d+% speed/)).toBeVisible();
  expect(await page.getByRole('main').boundingBox()).toEqual(canvasBefore);

  await expect.poll(() => ledIsOn(page)).toBe(true);
  await page.getByRole('button', { name: 'Stop' }).click();
  expect(await ledIsOn(page)).toBe(false);
});

test('rewiring takes effect while running', async ({ page }) => {
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await connect(page, 'uno-1:5V', 'led-1:A');
  expect(await ledIsOn(page)).toBe(false);
  await connect(page, 'led-1:C', 'uno-1:GND.1');
  expect(await ledIsOn(page)).toBe(true);
  await page.keyboard.press('Control+z');
  expect(await ledIsOn(page)).toBe(false);
});

test('running needs exactly one board, and removing it stops the simulation', async ({ page }) => {
  const run = page.getByRole('button', { name: 'Run', exact: true });
  await page.getByRole('button', { name: 'Add Arduino Uno', exact: true }).click();
  await expect(run).toBeDisabled();
  await page.keyboard.press('Control+z');
  await run.click();
  await page.getByTestId('uno-1').click({ position: { x: 150, y: 100 } });
  await page.keyboard.press('Delete');
  await expect(page.getByText('Add a board to run, such as an Arduino Uno')).toBeVisible();
});
