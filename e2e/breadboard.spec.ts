import { expect, type Locator, type Page, test } from '@playwright/test';

async function middleOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error('Element is not visible');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

const pin = (page: Page, ref: string) => page.locator(`[data-pin="${ref}"]`);

/** Drags a part so that one of its pins ends up a few pixels off a hole. */
async function plug(page: Page, part: Locator, leg: string, hole: string) {
  const from = await middleOf(part);
  const [legAt, holeAt] = [await middleOf(pin(page, leg)), await middleOf(pin(page, hole))];
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + holeAt.x - legAt.x + 3, from.y + holeAt.y - legAt.y - 2, {
    steps: 6,
  });
  await page.mouse.up();
}

const distance = async (page: Page, a: string, b: string) => {
  const [p, q] = [await middleOf(pin(page, a)), await middleOf(pin(page, b))];
  return Math.hypot(p.x - q.x, p.y - q.y);
};

let board = '';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page
    .getByRole('button', { name: 'Add Breadboard' })
    .dragTo(page.getByRole('main'), { targetPosition: { x: 330, y: 540 } });
  const part = page.locator('.part', { has: page.locator('protopad-breadboard') });
  board = (await part.getAttribute('data-testid')) ?? '';
});

test('an LED plugged into a breadboard lights through its strips', async ({ page }) => {
  test.setTimeout(60_000);
  await plug(page, page.getByTestId('led-1'), 'led-1:A', `${board}:10t.b`);
  expect(await distance(page, 'led-1:A', `${board}:10t.b`)).toBeLessThan(1);
  expect(await distance(page, 'led-1:C', `${board}:9t.b`)).toBeLessThan(1);

  for (const ref of ['uno-1:13', `${board}:10t.e`, `${board}:9t.e`, 'uno-1:GND.1']) {
    await pin(page, ref).click();
  }
  await expect(page.getByTestId('wire')).toHaveCount(2);
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  const led = page.locator('main protopad-led-5mm');
  const isLit = () => led.evaluate((el) => (el as HTMLElement & { value: boolean }).value);
  await expect.poll(isLit, { timeout: 45_000 }).toBe(true);

  // Pulled out, it goes dark. The other half of the blink is dark too, so watch a whole period.
  // Beside its middle, which the wires cross.
  const middle = await middleOf(page.getByTestId('led-1'));
  const at = { x: middle.x + 11, y: middle.y - 20 };
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x, at.y - 330, { steps: 4 });
  await page.mouse.up();
  await expect.poll(isLit).toBe(false);
  const everLit = await led.evaluate(async (el) => {
    const until = performance.now() + 2500;
    while (performance.now() < until) {
      if ((el as HTMLElement & { value: boolean }).value) return true;
      await new Promise(requestAnimationFrame);
    }
    return false;
  });
  expect(everLit).toBe(false);
});

test('a turned button fits across the gutter and can still be pressed', async ({ page }) => {
  const button = page.getByTestId('button-1');
  await button.click({ position: { x: 25, y: 8 } });
  const before = await middleOf(button);
  await page.keyboard.press('r');
  const after = await middleOf(button);
  // It turns around its middle, and then goes to the nearest point of the grid.
  expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeLessThan(8);

  await plug(page, button, 'button-1:1.l', `${board}:15t.e`);
  for (const [leg, hole] of [
    ['1.l', '15t.e'],
    ['1.r', '15b.f'],
    ['2.l', '13t.e'],
    ['2.r', '13b.f'],
  ]) {
    expect(await distance(page, `button-1:${leg}`, `${board}:${hole}`)).toBeLessThan(1.5);
  }

  const at = await middleOf(button);
  const pressed = () =>
    page
      .locator('main protopad-tactile-pushbutton')
      .evaluate((el) => (el as HTMLElement & { pressed: boolean }).pressed);
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  expect(await pressed()).toBe(true);
  await page.mouse.up();
  expect(await pressed()).toBe(false);

  await page.reload();
  expect(await distance(page, 'button-1:1.r', `${board}:15b.f`)).toBeLessThan(1.5);
});

test('moving a breadboard takes its parts along, as one undo step', async ({ page }) => {
  await plug(page, page.getByTestId('led-1'), 'led-1:A', `${board}:10t.b`);
  const led = await middleOf(page.getByTestId('led-1'));
  const uno = await middleOf(page.getByTestId('uno-1'));
  const edge = await page.getByTestId(board).boundingBox();
  if (!edge) throw new Error('Breadboard is not visible');
  await page.mouse.move(edge.x + 3, edge.y + 90);
  await page.mouse.down();
  await page.mouse.move(edge.x + 53, edge.y + 70, { steps: 5 });
  await page.mouse.up();
  const moved = await middleOf(page.getByTestId('led-1'));
  expect(moved.x - led.x).toBeCloseTo(50, 0);
  expect(moved.y - led.y).toBeCloseTo(-20, 0);
  expect(await middleOf(page.getByTestId('uno-1'))).toEqual(uno);
  expect(await distance(page, 'led-1:A', `${board}:10t.b`)).toBeLessThan(1);
  await page.keyboard.press('Control+z');
  expect(await middleOf(page.getByTestId('led-1'))).toEqual(led);
});

test('a circuit from before the 2.54 mm grid keeps its parts plugged in', async ({ page }) => {
  await page.locator('main protopad-breadboard').evaluate((el) => {
    const pins: { name: string; x: number; y: number }[] = Reflect.get(el, 'pinInfo');
    const hole = pins.find((p) => p.name === '10t.b');
    if (!hole) throw new Error('No such hole');
    // The anode of the LED was drawn at (25, 42) then.
    const led = { id: 'led', type: 'led', x: 100 + hole.x - 25, y: 100 + hole.y - 42 };
    const parts = [{ id: 'board', type: 'breadboard', x: 100, y: 100 }, led];
    localStorage.setItem('protopad.circuit', JSON.stringify({ version: 1, parts, wires: [] }));
  });
  await page.reload();
  expect(await distance(page, 'led:A', 'board:10t.b')).toBeLessThan(2);
  expect(await distance(page, 'led:C', 'board:9t.b')).toBeLessThan(2);
});
