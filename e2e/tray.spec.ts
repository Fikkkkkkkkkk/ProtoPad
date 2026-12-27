import { expect, type Locator, test } from '@playwright/test';

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error('Element is not visible');
  return box;
}

const add = (name: string) => ({ name: `Add ${name}`, exact: true });

test.beforeEach(({ page }) => page.goto('/'));

test('a part dragged from the tray lands under the pointer, also when zoomed', async ({ page }) => {
  const canvas = page.getByRole('main');
  await canvas.hover();
  await page.mouse.wheel(0, -300);
  const area = await boxOf(canvas);
  await page
    .getByRole('button', add('Green LED'))
    .dragTo(canvas, { targetPosition: { x: 500, y: 80 } });
  const led = await boxOf(page.locator('main protopad-led-5mm').last());
  expect(Math.abs(led.x + led.width / 2 - area.x - 500)).toBeLessThan(9);
  expect(Math.abs(led.y + led.height / 2 - area.y - 80)).toBeLessThan(9);
  const color = page.locator('main protopad-led-5mm').last();
  expect(await color.evaluate((el) => (el as HTMLElement & { color: string }).color)).toBe('green');
});

test('a clicked part appears in view, without covering others', async ({ page }) => {
  const canvas = await boxOf(page.getByRole('main'));
  // Pan far away first: the part must still appear where the user is looking.
  await page.mouse.move(1000, 600);
  await page.mouse.down();
  await page.mouse.move(900, 100, { steps: 3 });
  await page.mouse.up();
  await page.getByRole('button', add('Button')).click();
  await page.getByRole('button', add('Tactile pushbutton')).click();
  const big = await boxOf(page.locator('main wokwi-pushbutton').last());
  const small = await boxOf(page.locator('main protopad-tactile-pushbutton').last());
  for (const box of [big, small]) {
    expect(box.x).toBeGreaterThan(canvas.x);
    expect(box.x + box.width).toBeLessThan(canvas.x + canvas.width);
    expect(box.y).toBeGreaterThan(canvas.y);
    expect(box.y + box.height).toBeLessThan(canvas.y + canvas.height);
  }
  const apart =
    big.x + big.width <= small.x ||
    small.x + small.width <= big.x ||
    big.y + big.height <= small.y ||
    small.y + small.height <= big.y;
  expect(apart).toBe(true);
});

test('every preview fits its tile', async ({ page }) => {
  const previews = await page.locator('.preview').all();
  expect(previews.length).toBeGreaterThan(10);
  for (const preview of previews) {
    const frame = await boxOf(preview);
    const art = await boxOf(preview.locator('.preview-art'));
    expect(art.width).toBeGreaterThan(5);
    expect(art.x).toBeGreaterThan(frame.x - 1);
    expect(art.y).toBeGreaterThan(frame.y - 1);
    expect(art.x + art.width).toBeLessThan(frame.x + frame.width + 1);
    expect(art.y + art.height).toBeLessThan(frame.y + frame.height + 1);
  }
});

test('the tray can be hidden to make room', async ({ page }) => {
  const before = await boxOf(page.getByRole('main'));
  await page.getByRole('button', { name: 'Hide parts' }).click();
  await expect(page.getByRole('button', add('Button'))).not.toBeVisible();
  expect((await boxOf(page.getByRole('main'))).width).toBeGreaterThan(before.width + 100);
  await page.getByRole('button', { name: 'Parts', exact: true }).click();
  await expect(page.getByRole('button', add('Button'))).toBeVisible();
});

test('moving a switch does not flip it, but clicking it does', async ({ page }) => {
  await page.getByRole('button', add('Slide switch')).click();
  const slide = page.locator('main wokwi-slide-switch');
  const value = () => slide.evaluate((el) => (el as HTMLElement & { value: number }).value);
  const start = await boxOf(slide);
  const middle = { x: start.x + start.width / 2, y: start.y + start.height / 2 };
  await page.mouse.move(middle.x, middle.y);
  await page.mouse.down();
  await page.mouse.move(middle.x + 40, middle.y + 30, { steps: 4 });
  await page.mouse.up();
  expect((await boxOf(slide)).x - start.x).toBeCloseTo(40, 0);
  expect(await value()).toBe(0);
  await page.mouse.click(middle.x + 40, middle.y + 30);
  expect(await value()).toBe(1);
});

test('a joystick springs back when it is released outside itself', async ({ page }) => {
  await page.getByRole('button', add('Joystick')).click();
  const joystick = page.locator('main wokwi-analog-joystick');
  const state = () =>
    joystick.evaluate((el) => {
      const { xValue, yValue } = el as HTMLElement & { xValue: number; yValue: number };
      return [xValue, yValue];
    });
  const start = await boxOf(joystick);
  const up = await boxOf(joystick.locator('.region').first());
  const pushed = [];
  for (let i = 0; i < 4; i++) {
    const region = await boxOf(joystick.locator('.region').nth(i));
    await page.mouse.move(region.x + region.width / 2, region.y + region.height / 2);
    await page.mouse.down();
    pushed.push(await state());
    await page.mouse.move(up.x + 400, up.y + 200);
    await page.mouse.up();
    await expect.poll(state).toEqual([0, 0]);
  }
  expect(new Set(pushed.map(String))).toEqual(new Set(['0,1', '0,-1', '1,0', '-1,0']));
  expect(await boxOf(joystick)).toEqual(start);
});

test('the slider of a slide potentiometer slides', async ({ page }) => {
  await page.getByRole('button', add('Slide potentiometer')).click();
  const slider = page.locator('main wokwi-slide-potentiometer');
  const value = () => slider.evaluate((el) => (el as HTMLElement & { value: number }).value);
  const start = await boxOf(slider);
  const tip = await boxOf(slider.locator('#tip'));
  await page.mouse.move(tip.x + tip.width / 2, tip.y + tip.height / 2);
  await page.mouse.down();
  await page.mouse.move(tip.x + tip.width / 2 + 60, tip.y + tip.height / 2, { steps: 4 });
  await page.mouse.up();
  const slid = await value();
  expect(slid).toBeGreaterThan(300);
  expect(slid).toBeLessThan(800);
  expect(await boxOf(slider)).toEqual(start);
});
