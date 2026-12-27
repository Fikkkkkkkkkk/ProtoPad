import { expect, type Locator, test } from '@playwright/test';

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error('Element is not visible');
  return box;
}

test.beforeEach(({ page }) => page.goto('/'));

test('dragging a part follows the pointer, also when zoomed', async ({ page }) => {
  const led = page.getByTestId('led-1');
  const start = await boxOf(led);
  // Zoom around the LED itself so that it stays on screen.
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await page.mouse.wheel(0, -300);
  await expect.poll(async () => (await boxOf(led)).width).toBeGreaterThan(start.width);

  const before = await boxOf(led);
  const x = before.x + before.width / 2;
  const y = before.y + before.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 90, y + 40, { steps: 4 });
  await page.mouse.up();
  await page.mouse.move(x + 200, y + 200);

  const after = await boxOf(led);
  // It moves in steps of the grid, which are about 16 pixels at this zoom.
  expect(Math.abs(after.x - before.x - 90)).toBeLessThan(9);
  expect(Math.abs(after.y - before.y - 40)).toBeLessThan(9);
});

test('dragging the background pans every part', async ({ page }) => {
  const uno = page.getByTestId('uno-1');
  const before = await boxOf(uno);
  await page.mouse.move(900, 600);
  await page.mouse.down();
  await page.mouse.move(850, 570, { steps: 4 });
  await page.mouse.up();
  const after = await boxOf(uno);
  expect(after.x - before.x).toBeCloseTo(-50, 0);
  expect(after.y - before.y).toBeCloseTo(-30, 0);
});

test('clicking a part in the tray adds it', async ({ page }) => {
  await expect(page.locator('main wokwi-resistor')).toHaveCount(0);
  await page.getByRole('button', { name: 'Add 220 Ω resistor' }).click();
  await expect(page.locator('main wokwi-resistor')).toBeVisible();
});

test('a pushbutton releases after it is pressed', async ({ page }) => {
  const pressed = () =>
    page
      .locator('main protopad-tactile-pushbutton')
      .evaluate((el) => (el as HTMLElement & { pressed: boolean }).pressed);
  const box = await boxOf(page.getByTestId('button-1'));
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  expect(await pressed()).toBe(true);
  await page.mouse.up();
  await expect.poll(pressed).toBe(false);
});
