import { expect, type Page, test } from '@playwright/test';

const pin = (page: Page, ref: string) => page.locator(`[data-pin="${ref}"]`);
const wires = (page: Page) => page.getByTestId('wire');
const linePoints = (page: Page) => wires(page).locator('.wire-line').first().getAttribute('points');

async function connect(page: Page, from: string, to: string) {
  await pin(page, from).click();
  await pin(page, to).click();
}

/** Clicks an empty point of the grid, where a bend stays exactly under the pointer. */
async function clickCanvas(page: Page) {
  const area = await page.getByRole('main').boundingBox();
  if (!area) throw new Error('Canvas is not visible');
  await page.mouse.click(area.x + 560, area.y + 540);
}

test.beforeEach(({ page }) => page.goto('/'));

test('an Uno, LED and resistor circuit survives a reload', async ({ page }) => {
  await page.getByRole('button', { name: 'Add 220 Ω resistor' }).click();
  const id = await page
    .getByTestId(/.+/)
    .filter({ has: page.locator('wokwi-resistor') })
    .getAttribute('data-testid');
  await connect(page, 'uno-1:13', `${id}:1`);
  await connect(page, `${id}:2`, 'led-1:A');
  await connect(page, 'led-1:C', 'uno-1:GND.1');
  await expect(wires(page)).toHaveCount(3);
  const before = await page.locator('.world').innerHTML();

  await page.reload();
  await expect(wires(page)).toHaveCount(3);
  await expect(page.locator('main wokwi-resistor')).toBeVisible();
  expect(await wires(page).count()).toBe(3);
  const lines = (html: string) => html.match(/points="[^"]+"/g);
  expect(lines(await page.locator('.world').innerHTML())).toEqual(lines(before));
});

test('a wire keeps its bends and follows a moved part, as one undo step', async ({ page }) => {
  await pin(page, 'led-1:A').click();
  await clickCanvas(page);
  await pin(page, 'uno-1:13').click();
  const before = (await linePoints(page))?.split(' ') ?? [];
  expect(before).toHaveLength(3);

  const box = await page.getByTestId('led-1').boundingBox();
  if (!box) throw new Error('LED is not visible');
  await page.mouse.move(box.x + 20, box.y + 15);
  await page.mouse.down();
  await page.mouse.move(box.x + 60, box.y + 25, { steps: 5 });
  await page.mouse.up();
  const after = (await linePoints(page))?.split(' ') ?? [];
  expect(after[0]).not.toBe(before[0]);
  expect(after.slice(1)).toEqual(before.slice(1));

  await page.keyboard.press('Control+z');
  expect((await linePoints(page))?.split(' ')).toEqual(before);
});

test('Escape cancels a wire that is being drawn', async ({ page }) => {
  await pin(page, 'led-1:A').click();
  await expect(page.locator('.draft')).toBeAttached();
  await page.keyboard.press('Escape');
  await expect(page.locator('.draft')).not.toBeAttached();
  await pin(page, 'uno-1:13').click();
  await expect(wires(page)).toHaveCount(0);
});

test('deletes a selected wire, then a part with its wires, and undoes both', async ({ page }) => {
  await pin(page, 'led-1:A').click();
  await clickCanvas(page);
  await pin(page, 'uno-1:13').click();
  await connect(page, 'led-1:C', 'uno-1:GND.1');

  await clickCanvas(page);
  await page.keyboard.press('Delete');
  await expect(wires(page)).toHaveCount(1);

  await page.getByTestId('led-1').click({ position: { x: 20, y: 15 } });
  await page.getByRole('button', { name: 'Delete selected' }).click();
  await expect(page.getByTestId('led-1')).toHaveCount(0);
  await expect(wires(page)).toHaveCount(0);

  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(wires(page)).toHaveCount(1);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(wires(page)).toHaveCount(2);
  await page.keyboard.press('Control+Shift+z');
  await expect(wires(page)).toHaveCount(1);
});

test('wires get a colour that can be changed, undone and saved', async ({ page }) => {
  const colorOf = (index: number) =>
    wires(page)
      .nth(index)
      .locator('.wire-line')
      .evaluate((el) => getComputedStyle(el).stroke);
  await pin(page, 'led-1:A').click();
  await clickCanvas(page);
  await pin(page, 'uno-1:13').click();
  await connect(page, 'led-1:C', 'uno-1:GND.1');
  const [signal, ground] = [await colorOf(0), await colorOf(1)];
  expect(signal).not.toBe(ground);

  const picker = page.getByRole('group', { name: 'Wire colour' });
  await expect(picker).toHaveCount(0);
  await clickCanvas(page);
  await expect(picker.getByRole('button', { name: 'green' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await picker.getByRole('button', { name: 'black' }).click();
  await expect(picker.getByRole('button', { name: 'black' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(await colorOf(0)).toBe(ground);
  await page.keyboard.press('Control+z');
  expect(await colorOf(0)).toBe(signal);

  await picker.getByRole('button', { name: 'pink' }).click();
  const pink = await colorOf(0);
  await page.reload();
  await expect(wires(page)).toHaveCount(2);
  expect(await colorOf(0)).toBe(pink);
  expect(await colorOf(1)).toBe(ground);
});

test('bends can be added, moved, removed and undone', async ({ page }) => {
  await connect(page, 'led-1:A', 'button-1:2.r');
  const points = async () =>
    ((await linePoints(page)) ?? '').split(' ').map((p) => p.split(',').map(Number));
  const straight = await points();
  expect(straight).toHaveLength(2);
  const drag = async (from: { x: number; y: number }, dx: number, dy: number) => {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + dx, from.y + dy, { steps: 5 });
    await page.mouse.up();
  };
  const middleOf = async (testId: string) => {
    const box = await page.getByTestId(testId).first().boundingBox();
    if (!box) throw new Error('Handle is not visible');
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };

  // Handles only appear on a selected wire.
  await expect(page.getByTestId('new-bend')).toHaveCount(0);
  await wires(page).locator('.wire-hit').dispatchEvent('pointerdown', { button: 0 });
  await drag(await middleOf('new-bend'), 10, 60);
  const [start, bend, end] = await points();
  expect([start, end]).toEqual(straight);
  const middle = [0, 1].map((axis) => ((start?.[axis] ?? 0) + (end?.[axis] ?? 0)) / 2);
  // It goes to the nearest point of the grid.
  expect(Math.abs((bend?.[0] ?? 0) - (middle[0] ?? 0) - 10)).toBeLessThan(6);
  expect(Math.abs((bend?.[1] ?? 0) - (middle[1] ?? 0) - 60)).toBeLessThan(6);
  expect(bend?.map((n) => n % 10)).toEqual([0, 0]);

  await drag(await middleOf('bend'), -30, 20);
  expect((await points())[1]?.[0]).toBeCloseTo((bend?.[0] ?? 0) - 30, 0);
  await page.keyboard.press('Control+z');
  expect((await points())[1]).toEqual(bend);

  const at = await middleOf('bend');
  await page.mouse.dblclick(at.x, at.y);
  expect(await points()).toEqual(straight);
});

test('an unreadable save falls back to the starter circuit and is kept', async ({ page }) => {
  await page.evaluate(() => localStorage.setItem('protopad.circuit', 'broken'));
  await page.reload();
  await expect(page.getByTestId('led-1')).toBeVisible();
  const kept = await page.evaluate(() => localStorage.getItem('protopad.circuit.unreadable'));
  expect(kept).toBe('broken');
});

test('every part is drawn at its origin, so that pins line up', async ({ page }) => {
  const tray = page.getByRole('complementary', { name: 'Parts' });
  const items = await tray.getByRole('button', { name: /^Add / }).all();
  for (const item of items) await item.click();
  const offsets = await page.locator('.part').evaluateAll((parts) =>
    parts.map((part) => {
      const svg = part.firstElementChild?.shadowRoot?.querySelector('.buzzer-container, svg');
      if (!svg) throw new Error('Part has no drawing');
      const a = part.getBoundingClientRect();
      const b = svg.getBoundingClientRect();
      return [Math.round(b.left - a.left), Math.round(b.top - a.top)];
    }),
  );
  expect(offsets).toHaveLength(3 + items.length);
  for (const offset of offsets) expect(offset).toEqual([0, 0]);
});
